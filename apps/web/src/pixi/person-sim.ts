import {
  CELL_PX,
  cabsForChain,
  computeTechModifiers,
  ELEVATOR_CAB_CAPACITY,
  emptyTechModifiers,
  FLOOR_PX,
  ROOM_SPECS,
  type GameState,
  type PlacedRoom,
  type Person,
  type RoomKind,
  type TechModifiers,
} from "@vibescraper/shared";
import { Graphics } from "pixi.js";
import {
  ACTIVITY_ROOMS,
  activityFromProfile,
  dayMoodForPerson,
  isOffTowerWorkingHour,
  profileForPerson,
  type Activity,
  type DayMood,
  type RoutineProfile,
} from "./tenant-routines.js";

/**
 * Person simulation — every named tenant in `state.persons` becomes a runtime
 * entity with a real (worldX, floor) position and a state machine that walks
 * them between rooms via real elevators with queues, doors and capacity.
 *
 * Architecture:
 *  - One PersonRuntime per Person.id (added/removed reactively from syncRooms).
 *  - One ElevatorCab per contiguous vertical run of `elevator-shaft` rooms at
 *    the same x column. Cabs schedule stops via the SCAN algorithm (keep going
 *    in current direction until no more requests, then reverse).
 *  - Persons request a stop when waiting; cabs board them when doors are open
 *    on their floor; persons inside request their destination floor as a stop.
 *  - Off-tower employees (homeRoomId === null) are "absent" outside work hours
 *    and only spawn at the lobby when commuting in for work.
 *
 * Movement is driven by `deltaMs` (real time) so it stays smooth across speed
 * changes, but routine decisions key off `simTick` so they pause when paused.
 */

// --- Speeds (real-time ms) ---
const WALK_SPEED_PX_MS = 0.05;       // ~640ms per cell (32px)
/** Base cab travel speed. Multiplied by tech-derived `cabSpeedMul` per
 *  frame — 1.20 ⇒ ~545ms/floor, 1.32 (Smart-Lift + Express-Bündel) ⇒ ~495ms.
 *  Bumped 0.045 → 0.055 in 2026-04-29 alongside the base-capacity buff so
 *  the morning-rush queue at the lobby drains fast enough that small
 *  towers (2-3 single-shaft floors of offices) don't immediately trip
 *  the congestion alert. */
const BASE_CAB_SPEED_PX_MS = 0.055;  // ~655ms per floor at speedMul=1
const DOOR_OPEN_MS = 320;            // door open animation
const DOOR_HOLD_MS = 900;            // doors held open at a stop
const WANDER_TARGET_MS = 2200;       // re-pick a wander target every ~2.2s
const ARRIVE_FADE_MS = 450;
const SPAWN_FADE_MS = 600;
const STAIRS_TIME_PER_FLOOR_MS = 1500;
const STAIRS_PREFER_THRESHOLD = 3;

// --- Visual palettes ---
const SKIN_PALETTE = [0xf6dec0, 0xf3d4a8, 0xe8c08a, 0xd9a472, 0xc88860, 0xa46742, 0x885633];
const PET_PALETTE = [0xa07252, 0x6a4a36, 0xd0a878, 0x4a3424, 0xe8d4a8];
const HAIR_PALETTE = [0x2a1810, 0x6a4028, 0xa07252, 0xd0a878, 0x8a8a8a, 0xb84a30];

// --- Capacity ---
/** Base cab capacity. Tech `cab-capacity-bonus` effects add on top via
 *  `effectiveCabCapacity()`; without research the per-cab limit stays at
 *  this number. */
const BASE_CAB_CAPACITY = ELEVATOR_CAB_CAPACITY;

// --- Anti-deadlock tuning ---
/** How long after a door-close the just-closed floor is excluded from
 *  re-stopping. Picked > one full door cycle (1540ms) so a person who
 *  failed to board has time to actually walk away or board next round. */
const JUST_CLOSED_COOLDOWN_MS = 1800;
/** How far the cab must move from `justClosedFloor` to be re-eligible early. */
const JUST_CLOSED_DISTANCE = 0.6;
/** Watchdog: real-time ms of "has work, no progress" before forced recovery. */
const WATCHDOG_MS = 6000;
/** Cycle-watchdog: max consecutive door open/close cycles where neither
 *  boarding nor alighting happened before we force-recover the cab.
 *  Catches the "phantom waiter" deadlock that the time watchdog misses
 *  (door cycle counts as "progress" in the time-based check, even though
 *  nothing useful is happening). 3 ≈ 10s of looping at the cooldown
 *  cadence — slow enough to absorb a legitimate capacity-full cycle,
 *  fast enough that the player only sees one or two phantom opens. */
const GHOST_CYCLES_LIMIT = 3;

type PState =
  | "absent"          // not currently in tower (off-tower employee outside work hours)
  | "spawning"        // fading in at home/lobby
  | "idle"            // wandering inside current room
  | "walking_exit"    // walking to the elevator shaft on current floor
  | "waiting"         // queued at shaft, doors closed
  | "boarding"        // doors open, walking into cab
  | "riding"          // inside cab
  | "alighting"       // doors open at dest floor, walking out of cab
  | "walking_to_stairs" // walking to a staircase column on current floor
  | "climbing_stairs"   // ascending/descending stairs (y lerps over time)
  | "walking_in"      // walking to destination room interior
  | "leaving";        // walking off-screen (off-tower commute home)

interface PersonRuntime {
  id: string;
  // Data ref (re-bound on each syncPersons; never null while runtime exists)
  data: Person;
  // World position (pixels, world-space). y is floor-derived during ground
  // states, but float during cab transit.
  x: number;
  y: number;
  floor: number;
  /** While riding, points at the cab; otherwise null. */
  cabId: string | null;
  state: PState;
  /** Where the person currently "is" (room id) — null while in transit/waiting. */
  currentRoomId: string | null;
  /** Activity the person is currently aiming at (sleep/work/eat/...). */
  activity: Activity;
  activityStartTick: number;
  /** Resolved destination room (set when a movement begins). */
  destRoomId: string | null;
  destFloor: number | null;
  /** Target world-x inside dest room (set when boarding/alighting). */
  destX: number | null;
  /** Shaft x (cell index) currently being used; null = none. */
  shaftX: number | null;
  /**
   * Cab id selected by `beginTrip` — the specific cab we summoned for this
   * trip. The `waiting` state re-summons only this cab (instead of every
   * cab in the column), so two stacked chains in the same column don't both
   * stop for a person whose intended cab can't actually reach their dest.
   * Cleared when boarding (replaced by `cabId`) or when the trip ends.
   */
  summonedCabId: string | null;
  /** Wander target inside current room. */
  wanderTargetX: number;
  wanderUntilMs: number;
  /** Cosmetic. */
  bobPhase: number;
  spawnFadeUntil: number;
  arriveFadeUntil: number;
  /** Last sim-tick we re-evaluated activity. */
  lastDecisionTick: number;
  /** Cached visual properties (deterministic per person.id). */
  color: number;
  skin: number;
  hair: number;
  hasPet: boolean;
  petColor: number;
  /** Pet world position — lerped toward target so it trails the owner softly
   *  rather than appearing rigidly glued at a fixed offset. Lazy-initialised
   *  on first render. */
  petX: number;
  petY: number;
  petInitialized: boolean;
  /** Independent oscillation phase for the pet — keeps it bobbing/sniffing
   *  on its own rhythm instead of locked to the owner's stride. */
  petPhase: number;
  /** Stable per-person routine traits (wake/lunch/bed/morning-style/...). */
  profile: RoutineProfile;
  /** Y at the start of a stairs climb. */
  climbStartY: number;
  /** Y at the destination floor of a stairs climb. */
  climbTargetY: number;
  /** Real-time ms when the climb began. */
  climbStartMs: number;
  /** Total real-time duration of the current climb. */
  climbDurationMs: number;
}

/** Contiguous vertical run of `stairs` rooms at one x column. */
interface StairsChain {
  id: string;
  shaftX: number;
  lowFloor: number;
  highFloor: number;
}

interface ElevatorCab {
  id: string;
  shaftX: number;            // cell index
  lowFloor: number;
  highFloor: number;
  /** 0..(slotsTotal-1). Renders side-by-side inside the same shaft cell.
   *  Slot 0 is the original "single cab"; subsequent slots come from the
   *  Doppelschacht / Drei-Cab-Bündel / Express-Bündel tech nodes. */
  slot: number;
  /** How many cabs share this chain right now. Drives the renderer's
   *  cab-width split (`(CELL_PX - 8) / slotsTotal`). */
  slotsTotal: number;
  /** Float floor — animates between integer floors during travel. */
  floor: number;
  direction: 1 | -1 | 0;
  /** Floors at which someone is waiting OR an in-cab rider wants to alight. */
  stops: Set<number>;
  /** Person ids currently inside. */
  riders: string[];
  /** Door open factor 0..1 (0 closed, 1 open). */
  door: number;
  /** Time held at current floor (ms) — drives the open/hold/close sequence. */
  stoppedMs: number;
  /** True while at a stop with doors transitioning/open. */
  isStopped: boolean;
  /**
   * Floor we most recently closed doors at. Excluded from the next direction +
   * target search either until the cab has moved >0.6 floors away or the
   * real-time cooldown expires (`elapsedMs - justClosedAt > COOLDOWN_MS`),
   * whichever comes first. Without this the cab loops: a waiter who couldn't
   * board (capacity full / destFloor outside cab range) re-adds their floor
   * to `stops` every frame from the `waiting` state, the just-deleted stop
   * comes right back, and `nextTargetFloorInDir` picks the current integer
   * floor again — the cab snaps back, doors open, doors close, repeat. The
   * time-based clear is essential when the cab has no other stops: it would
   * otherwise sit at the just-closed floor forever, the distance check never
   * trips, and a fresh summons stays ignored.
   */
  justClosedFloor: number | null;
  /** Real-time `elapsedMs` at which justClosedFloor was set. */
  justClosedAt: number;
  /**
   * Watchdog accumulator (real-time ms). Counts up when the cab has work
   * pending (stops or riders) but isn't making progress (no floor change,
   * no door-cycle advance, not in justClosedFloor cooldown). Past
   * WATCHDOG_MS we force-recover the cab: eject riders to walk to their
   * destination on foot, clear stops, snap c.floor to integer, direction=0.
   * Belt-and-suspenders for any remaining deadlock the door-cycle fix
   * doesn't catch — the player should never have to add/remove a shaft
   * cell to "kick" a frozen cab loose.
   */
  unprogressedMs: number;
  /** Snapshot of `c.floor` from the previous frame — used by the watchdog. */
  prevFloor: number;
  /** Snapshot of `c.stoppedMs` from the previous frame — used by the watchdog. */
  prevStoppedMs: number;
  /**
   * Consecutive door-open/close cycles where neither boarding nor alighting
   * happened. The "ghost cycle" detector — a phantom waiter (a person whose
   * destFloor was cleared mid-trip but who is still in `waiting`) re-adds
   * their floor to `stops` every frame; the cab opens and closes doors
   * forever without anyone moving in or out. `stoppedMs` cycles past zero
   * each pass, so the time-based watchdog thinks the cab is "progressing"
   * — it is, but uselessly. After GHOST_CYCLES_LIMIT empty cycles we kick
   * any phantoms at this floor back to idle and force-recover the cab so
   * it can resume real work.
   */
  emptyCycles: number;
  /** Set true by `processBoardingAlighting` whenever a rider alights or a
   *  waiter boards during the current door-open window. Read + reset when
   *  the doors finish closing. */
  movedThisStop: boolean;
}

export interface PersonSimOptions {
  state: GameState;
  /** Graphics for the person avatars. */
  avatarsGfx: Graphics;
  /** Graphics for the elevator cabs + shaft lines. */
  cabsGfx: Graphics;
  getClockTick: () => number;
  /**
   * True while the simulation clock is paused (speed === 0). When paused,
   * the person sim freezes movement + cab cycles but keeps rendering, so the
   * world holds its current pose without sims walking around. Without this
   * hook the sims would keep walking in real-time even with the clock at 0×,
   * because movement is `deltaMs`-driven, not `simTick`-driven.
   */
  getIsPaused?: () => boolean;
  getBurningRoomIds?: () => Set<string>;
  /**
   * Optional view-frustum hint in world coordinates. If supplied, avatars
   * outside these bounds (with a small margin) are skipped during render.
   * Big-tower performance win — at 300+ rooms with 600+ persons, culling
   * roughly halves per-frame avatar draw cost when zoomed in.
   */
  getViewportWorldBounds?: () => {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  } | null;
  /**
   * Optional current camera zoom. Below ~0.7 we render avatars as 2-3px
   * role-colored dots ("zoom-out wuseln"), restoring the readable city-of-
   * dots feel of the original SimTower. Smooth crossfade across [0.65, 0.75].
   */
  getCameraZoom?: () => number;
  /**
   * Called when the watchdog force-recovers a deadlocked cab. The host can
   * use this to surface a one-line toast ("Aufzug entstaut") so the player
   * understands what happened — the original "Kabine in Wartung" news was
   * pure flavor text, never wired to an actual recovery.
   */
  onCabRecovered?: (info: { shaftX: number; atFloor: number }) => void;
  /**
   * Returns the currently-researched tech's elevator-relevant modifiers.
   * The returned object is read every frame; on reference change of the
   * underlying `unlockedNodes` array (i.e. after research completes), the
   * cab map is recomputed so newly-unlocked extra cabs appear in long
   * shafts immediately. If unset, defaults are used (8-rider capacity,
   * 1× speed, 1 cab per chain).
   */
  getElevatorMods?: () => TechModifiers;
}

/** A snapshot of a single elevator-shaft chain's queue pressure. */
export interface ShaftPressure {
  /** Stable id (`cab.id`) of the shaft chain — same as the runtime cab id. */
  id: string;
  /** Grid x-cell of the shaft column. */
  shaftX: number;
  /** Lowest and highest floor the shaft reaches. */
  lowFloor: number;
  highFloor: number;
  /** Total `waiting` persons across all floors of this chain right now. */
  waiting: number;
  /** Per-floor wait counts (sparse map; only floors with waiters appear). */
  byFloor: Map<number, number>;
  /** Number of cabs serving this chain (1 base, ≤ 4 with research).
   *  Used by the congestion-alert threshold so a Doppelschacht doesn't
   *  fire warnings at the same waiter count a single-cab shaft would. */
  cabCount: number;
}

export interface PersonSimLayer {
  /** Reconcile elevator chains + ensure persons aren't stranded after a placement. */
  syncRooms: () => void;
  /** Reconcile runtime entries with state.persons (called after syncPersons in store). */
  syncPersons: () => void;
  /** Per-frame: advance state machines + animate cabs + render. */
  tick: (deltaMs: number, elapsedMs: number, simTick: number) => void;
  /** Snapshot of current queue pressure per shaft — used by the stress-aura overlay. */
  getShaftPressure: () => ShaftPressure[];
  /**
   * Snapshot of how many named persons are currently *located in* each room
   * (idle/spawning/walking-in/walking-out — anyone with a non-null
   * currentRoomId who isn't in transit through an elevator/staircase). This
   * is what the player actually sees on screen, and is the honest answer to
   * "Belegung" in RoomDetail. The map is keyed by room.id; missing rooms = 0.
   */
  getRoomPopulation: () => Map<string, number>;
  /**
   * Total named persons currently in the tower — anyone whose state is not
   * `absent`. Includes people in transit (in cabs, queued at shafts, on
   * stairs). Used by the PulseBar's "Köpfe / Plätze" chip so that number
   * reflects real population instead of `persons.length + diurnal-wave`.
   */
  getTowerHeadcount: () => number;
}

// --- Helpers ---

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seed: number): () => number {
  let s = seed | 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1_000_000) / 1_000_000;
  };
}

function floorY(floor: number): number {
  // Avatar feet stand on the floor surface (just above the slab line).
  return -floor * FLOOR_PX - 5;
}

function roomCenterX(r: PlacedRoom): number {
  const spec = ROOM_SPECS[r.kind];
  return r.x * CELL_PX + (spec.width * CELL_PX) / 2;
}

function roomBounds(r: PlacedRoom) {
  const spec = ROOM_SPECS[r.kind];
  return {
    minX: r.x * CELL_PX,
    maxX: (r.x + spec.width) * CELL_PX,
    width: spec.width * CELL_PX,
  };
}

/** Per-RoomKind avatar tint. */
const PROFESSION_COLOR: Record<RoomKind, number> = {
  lobby: 0xffd79a,
  office: 0x7fb6f0,
  condo: 0xe89aa4,
  hotel: 0xf0c478,
  restaurant: 0xff9d6a,
  shop: 0xf0d480,
  housekeeping: 0x9ee0d4,
  security: 0x7d88c8,
  cinema: 0xe88adc,
  "party-hall": 0xff9ad6,
  metro: 0x7ad3ff,
  cathedral: 0xfff0c4,
  stairs: 0xc8c8c8,
  "elevator-shaft": 0xc8c8c8,
  "rooftop-garden": 0x9de6a8,
  coworking: 0xc4a8ff,
  "data-center": 0x7aa6ff,
  "ev-charger": 0xb6e8a4,
  warehouse: 0xc4b078,
  gym: 0x6ad8c4,
  cafe: 0xffb878,
  library: 0xc8a878,
  clinic: 0xb8e0d4,
  "rooftop-bar": 0xff8a8a,
  "yoga-studio": 0xc4e0a8,
  "podcast-studio": 0xa8a0e8,
  "art-gallery": 0xffe0a8,
  // Untergrund — warme Bernstein-/Kupfer-Töne
  parking: 0xc8a878,
  storage: 0xb89868,
  "boiler-room": 0xff8c50,
  workshop: 0xd8a868,
  laundry: 0xa8c8e0,
  speakeasy: 0xff7878,
  "wine-cellar": 0xc88060,
};

/** Activities → preferred destination room kinds (preference-rough order). */
function activityKinds(activity: Activity): RoomKind[] {
  return ACTIVITY_ROOMS[activity];
}

function isWeekend(simTick: number): boolean {
  const day = Math.floor(simTick / (24 * 60));
  return (((day % 7) + 7) % 7) >= 5;
}

function dayIndexOf(simTick: number): number {
  return Math.floor(simTick / (24 * 60));
}

function activityForPerson(
  p: Person,
  profile: RoutineProfile,
  mood: DayMood,
  hour: number,
  weekend: boolean,
): { activity: Activity; absent: boolean } {
  // Off-tower employees: present only during their shift. The shift pattern
  // (early / day / evening / night) decides whether they're a barista who
  // arrives at 5 AM or a security guard who arrives at 22:00.
  if (p.role === "employee" && p.homeRoomId === null) {
    if (isOffTowerWorkingHour(profile, mood, hour, weekend)) {
      return { activity: "work", absent: false };
    }
    return { activity: "idle", absent: true };
  }
  // Hotel guests: a hotel-style day — sleep, breakfast, sightseeing, dinner.
  // Their wake/bed offsets stagger the breakfast & dinner rush.
  if (p.role === "guest") {
    const guestWake = 8 + profile.wakeOffset;
    const guestBed = 23 + profile.bedOffset;
    if (hour < guestWake || hour >= guestBed) return { activity: "sleep", absent: false };
    if (hour < guestWake + 1) return { activity: "eat", absent: false }; // breakfast
    if (hour >= profile.lunchHour && hour < profile.lunchHour + 1) {
      return { activity: "eat", absent: false };
    }
    if (hour >= 13 && hour < 17) return { activity: "leisure", absent: false };
    if (hour >= 17 && hour < 19) return { activity: profile.eveningStyle, absent: false };
    if (hour >= 19 && hour < 20) return { activity: "eat", absent: false };
    if (hour >= 20 && hour < 22) return { activity: "leisure", absent: false };
    return { activity: "idle", absent: false };
  }
  // Resident or in-tower employee: profile-driven routine, no lobby detour —
  // they take the elevator straight from condo to office (or wherever).
  const activity = activityFromProfile({
    profile,
    mood,
    hour,
    weekend,
    hasWorkInTower: !!p.workRoomId,
  });
  return { activity, absent: false };
}

/**
 * Build the person simulation layer. Owns its own runtime maps and writes
 * into the supplied `Graphics` instances each frame.
 */
export function createPersonSim(opts: PersonSimOptions): PersonSimLayer {
  const runtimes = new Map<string, PersonRuntime>();
  const cabs = new Map<string, ElevatorCab>();
  const stairsChains = new Map<string, StairsChain>();
  const roomById = new Map<string, PlacedRoom>();
  let liveRooms: PlacedRoom[] = [];
  // Tracks the rooms / persons array references so we can detect when the
  // game store replaces them wholesale (e.g. after `loadState`) — the
  // existing length-based reconciliation misses load events where the new
  // save happens to have the same room or person count, leaving the cab
  // map stale (cabs unbuilt or pointing at floors that no longer host the
  // chain). Re-syncing on reference change keeps post-load reliable.
  let lastRoomsRef: PlacedRoom[] | null = null;
  let lastPersonsRef: Person[] | null = null;
  /**
   * Cache of the most recent tech-modifier projection so we don't recompute
   * `computeTechModifiers` every frame. Refreshed when the tech mods getter
   * returns a different reference (i.e. the player just researched a node).
   */
  let cachedTechMods: TechModifiers = emptyTechModifiers();
  let lastTechModsRef: TechModifiers | null = null;
  /** Fingerprint of the elevator-relevant slice of tech mods. When this
   *  changes, `recomputeCabs` is re-run so newly-unlocked extra cabs
   *  appear immediately (and removed-cabs are GC'd cleanly). */
  let lastElevatorFingerprint = "";

  function refreshTechMods(): boolean {
    const next = opts.getElevatorMods?.();
    if (next === undefined) {
      // No getter → use empty (defaults: 0 capacity bonus, 1× speed, no extras).
      if (lastTechModsRef !== null) {
        cachedTechMods = emptyTechModifiers();
        lastTechModsRef = null;
        const fp = "0:1:";
        const changed = fp !== lastElevatorFingerprint;
        lastElevatorFingerprint = fp;
        return changed;
      }
      return false;
    }
    if (next === lastTechModsRef) return false;
    cachedTechMods = next;
    lastTechModsRef = next;
    const fp = `${next.cabCapacityBonus}:${next.cabSpeedMul}:${[...next.cabExtras].sort((a, b) => a - b).join(",")}`;
    const changed = fp !== lastElevatorFingerprint;
    lastElevatorFingerprint = fp;
    return changed;
  }

  function effectiveCabCapacity(): number {
    return BASE_CAB_CAPACITY + cachedTechMods.cabCapacityBonus;
  }

  function effectiveCabSpeed(): number {
    return BASE_CAB_SPEED_PX_MS * cachedTechMods.cabSpeedMul;
  }

  function rebuildRoomIndex(): void {
    roomById.clear();
    liveRooms = [];
    for (const r of opts.state.rooms) {
      roomById.set(r.id, r);
      if (r.kind !== "elevator-shaft" && r.kind !== "stairs") liveRooms.push(r);
    }
  }

  /**
   * Group elevator-shaft rooms by their x column into contiguous vertical
   * "chains". Each chain becomes one or more cabs depending on chain
   * length and researched `cab-extra` tech effects (Doppelschacht / Drei-
   * Cab-Bündel / Express-Bündel). Cabs share the chain's vertical span;
   * the renderer side-by-sides them inside the 32-pixel shaft cell.
   */
  function recomputeCabs(): void {
    rebuildRoomIndex();
    const chainsByKey = new Set<string>();
    const byColumn = new Map<number, number[]>();
    for (const r of opts.state.rooms) {
      if (r.kind !== "elevator-shaft") continue;
      const arr = byColumn.get(r.x) ?? [];
      arr.push(r.floor);
      byColumn.set(r.x, arr);
    }
    const installRun = (x: number, rs: number, re: number) => {
      const chainLen = re - rs + 1;
      const numCabs = cabsForChain(chainLen, cachedTechMods);
      for (let slot = 0; slot < numCabs; slot++) {
        installCab(x, rs, re, slot, numCabs);
        chainsByKey.add(`${x}:${rs}:${re}:${slot}`);
      }
    };
    for (const [x, floors] of byColumn) {
      floors.sort((a, b) => a - b);
      let runStart = floors[0]!;
      let runEnd = floors[0]!;
      for (let i = 1; i < floors.length; i++) {
        const f = floors[i]!;
        if (f === runEnd + 1) {
          runEnd = f;
        } else {
          installRun(x, runStart, runEnd);
          runStart = f;
          runEnd = f;
        }
      }
      installRun(x, runStart, runEnd);
    }
    // Drop cabs whose chain (or slot) disappeared.
    for (const id of [...cabs.keys()]) {
      if (!chainsByKey.has(id)) {
        const c = cabs.get(id)!;
        // Eject any riders of dropped cab back to current floor.
        for (const rid of c.riders) {
          const rt = runtimes.get(rid);
          if (rt) {
            rt.cabId = null;
            rt.state = "walking_in";
            rt.shaftX = null;
            rt.floor = Math.round(c.floor);
            rt.y = floorY(rt.floor);
          }
        }
        cabs.delete(id);
      }
    }
  }

  function installCab(x: number, lowFloor: number, highFloor: number, slot: number, slotsTotal: number): void {
    const id = `${x}:${lowFloor}:${highFloor}:${slot}`;
    if (cabs.has(id)) {
      // Update span / slot count if they changed; preserve floor/direction state.
      const c = cabs.get(id)!;
      c.lowFloor = lowFloor;
      c.highFloor = highFloor;
      c.slotsTotal = slotsTotal;
      return;
    }
    // Stagger initial floor across slots so a brand-new pair of cabs starts
    // at opposite ends of the shaft instead of stacked at the bottom — when
    // the morning rush hits, both are immediately responsive.
    const span = Math.max(0, highFloor - lowFloor);
    const initialFloor = slotsTotal <= 1
      ? lowFloor
      : Math.round(lowFloor + (span * slot) / Math.max(1, slotsTotal - 1));
    cabs.set(id, {
      id,
      shaftX: x,
      lowFloor,
      highFloor,
      slot,
      slotsTotal,
      floor: initialFloor,
      direction: 0,
      stops: new Set(),
      riders: [],
      door: 0,
      stoppedMs: 0,
      isStopped: false,
      justClosedFloor: null,
      justClosedAt: 0,
      unprogressedMs: 0,
      prevFloor: initialFloor,
      prevStoppedMs: 0,
      emptyCycles: 0,
      movedThisStop: false,
    });
  }

  /**
   * Find the best cab for a trip. With multi-cab shafts and/or multiple
   * shaft columns, several cabs may cover the same range — we score
   * each by:
   *   - distance from the cab's current floor to the rider's pickup floor
   *   - how loaded it is (each existing rider adds 0.6 floor-equivalents
   *     of "expected wait")
   *   - a small extra cost when the cab is moving in the *opposite*
   *     direction of the trip (SCAN means it'll have to finish the
   *     current run first)
   *   - horizontal walk cost: when `fromX` is supplied (it always is from
   *     beginTrip), each cell of horizontal walk to the shaft adds 0.5
   *     "floor equivalents" of cost. Without this a person 8 cells away
   *     from shaft A could pick A even when shaft B sits 1 cell away —
   *     bottlenecking one shaft while the other idles.
   * Lowest score wins. If no cab covers the trip, returns null.
   */
  function findCabForTrip(fromFloor: number, toFloor: number, fromX?: number): ElevatorCab | null {
    let best: ElevatorCab | null = null;
    let bestDist = Infinity;
    const tripDir = Math.sign(toFloor - fromFloor);
    for (const c of cabs.values()) {
      if (fromFloor < c.lowFloor || fromFloor > c.highFloor) continue;
      if (toFloor < c.lowFloor || toFloor > c.highFloor) continue;
      let dist = Math.abs(c.floor - fromFloor) + c.riders.length * 0.6;
      if (c.direction !== 0 && tripDir !== 0 && c.direction !== tripDir) {
        const span = c.highFloor - c.lowFloor;
        dist += Math.max(2, span * 0.3);
      }
      if (fromX !== undefined) {
        const cabX = c.shaftX * CELL_PX + CELL_PX / 2;
        const walkCells = Math.abs(fromX - cabX) / CELL_PX;
        dist += walkCells * 0.5;
      }
      if (dist < bestDist) {
        bestDist = dist;
        best = c;
      }
    }
    return best;
  }

  /**
   * Sweep stale stops out of every cab.
   *
   * A "stale" stop is one with no current claimant: no rider whose
   * `destFloor` is that floor, and no `waiting`/`walking_exit` person
   * who summoned this specific cab and stands on that floor. Stale
   * stops accumulate when a person mid-trip gets re-decided by
   * `decideActivity` (hour boundary), or when a rider was force-ejected
   * by a watchdog or chain-change recompute. Without this prune, the
   * cab keeps stopping at floors with nobody to board/alight — every
   * such visit is an "empty cycle" that the player sees as a stuck
   * elevator opening doors at random floors and eventually triggering
   * "Aufzug zurückgesetzt".
   *
   * Run once per frame before `stepCabs`. O(R + N) where R = total
   * riders across all cabs, N = total runtimes — cheap.
   *
   * Note: `justClosedFloor` is independent — its cooldown is enforced
   * downstream in `countEligibleStops` / `pickNextDirection` /
   * `nextTargetFloorInDir`, so we don't need to special-case it here.
   */
  function pruneStaleStopsAllCabs(): void {
    if (cabs.size === 0) return;
    const validByCab = new Map<string, Set<number>>();
    for (const c of cabs.values()) validByCab.set(c.id, new Set());
    // Riders' destinations.
    for (const c of cabs.values()) {
      const valid = validByCab.get(c.id)!;
      for (const rid of c.riders) {
        const rt = runtimes.get(rid);
        if (rt && rt.destFloor !== null) valid.add(rt.destFloor);
      }
    }
    // Waiters' / walkers' pickup floors — only credit the cab they
    // actually summoned (multi-cab shafts have several cabs per column;
    // we don't want to drag every cab to a floor that one specific cab
    // is responsible for).
    for (const rt of runtimes.values()) {
      if (rt.state !== "waiting" && rt.state !== "walking_exit") continue;
      if (rt.summonedCabId === null) continue;
      const valid = validByCab.get(rt.summonedCabId);
      if (!valid) continue;
      const c = cabs.get(rt.summonedCabId);
      if (!c) continue;
      if (rt.floor < c.lowFloor || rt.floor > c.highFloor) continue;
      valid.add(rt.floor);
    }
    // Drop anything not in valid.
    for (const c of cabs.values()) {
      const valid = validByCab.get(c.id)!;
      if (c.stops.size === 0) continue;
      for (const f of [...c.stops]) {
        if (!valid.has(f)) c.stops.delete(f);
      }
    }
  }

  /**
   * Group `stairs` rooms by x column into contiguous vertical chains. Cheap
   * to rebuild from scratch — no rider/door state to preserve.
   */
  function recomputeStairsChains(): void {
    stairsChains.clear();
    const byColumn = new Map<number, number[]>();
    for (const r of opts.state.rooms) {
      if (r.kind !== "stairs") continue;
      const arr = byColumn.get(r.x) ?? [];
      arr.push(r.floor);
      byColumn.set(r.x, arr);
    }
    for (const [x, floors] of byColumn) {
      floors.sort((a, b) => a - b);
      let runStart = floors[0]!;
      let runEnd = floors[0]!;
      const installRun = () => {
        const id = `stairs:${x}:${runStart}:${runEnd}`;
        stairsChains.set(id, { id, shaftX: x, lowFloor: runStart, highFloor: runEnd });
      };
      for (let i = 1; i < floors.length; i++) {
        const f = floors[i]!;
        if (f === runEnd + 1) {
          runEnd = f;
        } else {
          installRun();
          runStart = f;
          runEnd = f;
        }
      }
      installRun();
    }
    // If a person is mid-climb on a chain that just disappeared, teleport to
    // their destination as a fail-safe (same as the cab-eject pattern above).
    for (const rt of runtimes.values()) {
      if (rt.state !== "walking_to_stairs" && rt.state !== "climbing_stairs") continue;
      if (rt.shaftX === null || rt.destFloor === null) continue;
      const stillThere = [...stairsChains.values()].some(
        (c) => c.shaftX === rt.shaftX
          && rt.floor >= c.lowFloor && rt.floor <= c.highFloor
          && rt.destFloor! >= c.lowFloor && rt.destFloor! <= c.highFloor,
      );
      if (!stillThere) {
        rt.floor = rt.destFloor;
        rt.y = floorY(rt.floor);
        rt.state = "walking_in";
        rt.shaftX = null;
      }
    }
  }

  /** Closest stairs chain (by world-x distance) covering both floors. */
  function findStairsForTripFromX(personX: number, fromFloor: number, toFloor: number): StairsChain | null {
    let best: StairsChain | null = null;
    let bestDist = Infinity;
    for (const c of stairsChains.values()) {
      if (fromFloor < c.lowFloor || fromFloor > c.highFloor) continue;
      if (toFloor < c.lowFloor || toFloor > c.highFloor) continue;
      const stairsX = c.shaftX * CELL_PX + CELL_PX / 2;
      const dist = Math.abs(stairsX - personX);
      if (dist < bestDist) {
        bestDist = dist;
        best = c;
      }
    }
    return best;
  }

  type Route =
    | { kind: "elevator"; cab: ElevatorCab }
    | { kind: "stairs"; chain: StairsChain };

  /**
   * Decide stairs vs elevator. Stairs win for short trips (≤
   * STAIRS_PREFER_THRESHOLD floors) or as fallback when no elevator covers
   * the trip. Returns null when neither covers it (person stays put).
   */
  function pickRoute(rt: PersonRuntime, toFloor: number): Route | null {
    const cab = findCabForTrip(rt.floor, toFloor, rt.x);
    const stairs = findStairsForTripFromX(rt.x, rt.floor, toFloor);
    const distance = Math.abs(toFloor - rt.floor);
    if (stairs && (distance <= STAIRS_PREFER_THRESHOLD || !cab)) {
      return { kind: "stairs", chain: stairs };
    }
    if (cab) return { kind: "elevator", cab };
    if (stairs) return { kind: "stairs", chain: stairs };
    return null;
  }

  // --- Person runtime lifecycle ---

  function ensureRuntime(p: Person): PersonRuntime {
    let rt = runtimes.get(p.id);
    if (rt) {
      rt.data = p;
      return rt;
    }
    const seed = hashStr(p.id);
    const r = rng(seed);
    const skin = SKIN_PALETTE[Math.floor(r() * SKIN_PALETTE.length)] ?? 0xf3d4a8;
    const hair = HAIR_PALETTE[Math.floor(r() * HAIR_PALETTE.length)] ?? 0x2a1810;
    const petColor = PET_PALETTE[Math.floor(r() * PET_PALETTE.length)] ?? 0xa07252;
    // Initial position: at home if exists, else lobby (or first room).
    const home = p.homeRoomId ? roomById.get(p.homeRoomId) : null;
    const anchor = home ?? findLobby() ?? liveRooms[0] ?? null;
    const startX = anchor ? roomCenterX(anchor) + (r() - 0.5) * (ROOM_SPECS[anchor.kind].width * CELL_PX - 10) : 0;
    const startFloor = anchor ? anchor.floor : 0;
    rt = {
      id: p.id,
      data: p,
      x: startX,
      y: floorY(startFloor),
      floor: startFloor,
      cabId: null,
      summonedCabId: null,
      state: anchor ? "spawning" : "absent",
      currentRoomId: anchor?.id ?? null,
      activity: "idle",
      activityStartTick: opts.getClockTick(),
      destRoomId: null,
      destFloor: null,
      destX: null,
      shaftX: null,
      wanderTargetX: startX,
      wanderUntilMs: 0,
      bobPhase: r() * Math.PI * 2,
      spawnFadeUntil: performance.now() + SPAWN_FADE_MS,
      arriveFadeUntil: 0,
      lastDecisionTick: -1,
      color: anchor ? (PROFESSION_COLOR[anchor.kind] ?? p.color) : p.color,
      skin,
      hair,
      hasPet: p.hasPet,
      petColor,
      petX: startX,
      petY: floorY(startFloor),
      petInitialized: false,
      petPhase: r() * Math.PI * 2,
      profile: profileForPerson(p),
      climbStartY: 0,
      climbTargetY: 0,
      climbStartMs: 0,
      climbDurationMs: 0,
    };
    runtimes.set(p.id, rt);
    return rt;
  }

  function findLobby(): PlacedRoom | null {
    return opts.state.rooms.find((r) => r.kind === "lobby" && r.floor === 0) ??
           opts.state.rooms.find((r) => r.kind === "lobby") ??
           null;
  }

  function syncPersons(): void {
    rebuildRoomIndex();
    const persons = opts.state.persons ?? [];
    const seen = new Set<string>();
    for (const p of persons) {
      seen.add(p.id);
      ensureRuntime(p);
    }
    for (const id of [...runtimes.keys()]) {
      if (!seen.has(id)) {
        // Person retired/moved out — eject from cab if needed and drop runtime.
        const rt = runtimes.get(id)!;
        if (rt.cabId) {
          const c = cabs.get(rt.cabId);
          if (c) c.riders = c.riders.filter((r) => r !== id);
        }
        runtimes.delete(id);
      }
    }
    // Repair stranded runtimes (their currentRoom was demolished).
    for (const rt of runtimes.values()) {
      if (rt.currentRoomId && !roomById.has(rt.currentRoomId)) {
        // Reset to home (or lobby) on the next decision pass.
        rt.currentRoomId = null;
        rt.state = "idle";
        rt.destRoomId = null;
        rt.lastDecisionTick = -1;
        const anchor = rt.data.homeRoomId ? roomById.get(rt.data.homeRoomId) : findLobby();
        if (anchor) {
          rt.floor = anchor.floor;
          rt.x = roomCenterX(anchor);
          rt.y = floorY(rt.floor);
          rt.currentRoomId = anchor.id;
          rt.color = PROFESSION_COLOR[anchor.kind] ?? rt.color;
        }
      }
    }
  }

  function syncRooms(): void {
    recomputeCabs();
    recomputeStairsChains();
    syncPersons();
  }

  // --- Routine: pick destination for a person's preferred activity ---

  function pickDestinationRoom(p: Person, activity: Activity): PlacedRoom | null {
    if (activity === "sleep") {
      if (p.homeRoomId) {
        const home = roomById.get(p.homeRoomId);
        if (home) return home;
      }
      // Off-tower employee with no home → no sleep destination in tower.
      return null;
    }
    if (activity === "work") {
      if (p.workRoomId) {
        const work = roomById.get(p.workRoomId);
        if (work) return work;
      }
      return null;
    }
    if (activity === "commute") {
      // Pick the lobby (closest to home is good enough) — they pass through it.
      return findLobby();
    }
    if (activity === "idle") return null;
    // Friends-sync at meals: if this person has a best-friend who is also
    // currently eating (or already at a restaurant/café for an `eat` slot),
    // prefer to join them. Creates the small emergent ritual where Mara and
    // Yuki are always seen at the same table for lunch — without any
    // explicit player action. Only kicks in for `eat` so we don't over-
    // synchronise other activities (leisure variety stays diverse).
    if (activity === "eat" && p.bestFriendId) {
      const buddyRt = runtimes.get(p.bestFriendId);
      if (buddyRt && buddyRt.activity === "eat") {
        // Buddy already heading somewhere — match it.
        if (buddyRt.destRoomId) {
          const dest = roomById.get(buddyRt.destRoomId);
          if (dest && activityKinds("eat").includes(dest.kind)) return dest;
        }
        // Buddy already arrived and is hanging out at a restaurant/café.
        if (buddyRt.currentRoomId) {
          const here = roomById.get(buddyRt.currentRoomId);
          if (here && activityKinds("eat").includes(here.kind)) return here;
        }
      }
    }
    // eat / shop / leisure: pick nearest room of an eligible kind.
    const kinds = activityKinds(activity);
    let best: PlacedRoom | null = null;
    let bestDist = Infinity;
    const homeRoom = p.homeRoomId ? roomById.get(p.homeRoomId) : null;
    const anchorFloor = homeRoom?.floor ?? 0;
    const anchorX = homeRoom ? roomCenterX(homeRoom) : 0;
    for (const r of liveRooms) {
      if (!kinds.includes(r.kind)) continue;
      const dist = Math.abs(r.floor - anchorFloor) * 4 +
                   Math.abs(roomCenterX(r) - anchorX) * 0.05;
      if (dist < bestDist) {
        bestDist = dist;
        best = r;
      }
    }
    return best;
  }

  /**
   * Reconsider what this person should be doing right now. Called once per
   * sim-hour boundary (or on big transitions). Sets `destRoomId/destFloor`
   * and kicks the state machine into `walking_exit` / `walking_in` / `absent`.
   */
  function decideActivity(rt: PersonRuntime, simTick: number): void {
    const hour = Math.floor((simTick % (24 * 60)) / 60);
    const weekend = isWeekend(simTick);
    const mood = dayMoodForPerson(rt.data.id, dayIndexOf(simTick));
    const decision = activityForPerson(rt.data, rt.profile, mood, hour, weekend);
    rt.lastDecisionTick = simTick;

    // Off-tower employee outside work hours → leave the tower.
    if (decision.absent) {
      if (rt.state === "absent") return;
      // If they're not at the lobby, route them to lobby first; lobby triggers
      // "leaving" → fade out → state=absent.
      const lobby = findLobby();
      if (!lobby) {
        rt.state = "absent";
        return;
      }
      rt.activity = "commute";
      rt.destRoomId = lobby.id;
      rt.destFloor = lobby.floor;
      beginTrip(rt, lobby);
      // Mark intent to vanish after arriving.
      rt.activityStartTick = simTick;
      return;
    }

    // Spawn from absent: appear at lobby for off-tower employee, at home otherwise.
    if (rt.state === "absent") {
      const spawnRoom = rt.data.homeRoomId
        ? (roomById.get(rt.data.homeRoomId) ?? findLobby())
        : findLobby();
      if (!spawnRoom) return;
      rt.floor = spawnRoom.floor;
      rt.x = roomCenterX(spawnRoom);
      rt.y = floorY(rt.floor);
      rt.currentRoomId = spawnRoom.id;
      rt.color = PROFESSION_COLOR[spawnRoom.kind] ?? rt.color;
      rt.state = "spawning";
      rt.spawnFadeUntil = performance.now() + SPAWN_FADE_MS;
    }

    rt.activity = decision.activity;
    const dest = pickDestinationRoom(rt.data, decision.activity);
    // Already heading there — don't restart the trip. Restarting used to
    // call `beginTrip` again every sim-hour, which `cancelTransit`-ed the
    // current rider out of the cab and leaked their `destFloor` stop
    // (the cab kept visiting their old destination floor with nobody to
    // alight). Over a busy hour with 30 commuters this leaked dozens of
    // empty stops and eventually triggered the watchdog "Aufzug
    // zurückgesetzt" toast. Short-circuit when the trip is still valid.
    if (
      dest &&
      rt.destRoomId !== null &&
      dest.id === rt.destRoomId &&
      (rt.state === "walking_exit" || rt.state === "waiting" ||
        rt.state === "riding" || rt.state === "walking_in" ||
        rt.state === "walking_to_stairs" || rt.state === "climbing_stairs")
    ) {
      return;
    }
    if (!dest || dest.id === rt.currentRoomId) {
      rt.destRoomId = null;
      rt.destFloor = null;
      rt.destX = null;
      // Stay where you are — switch to idle/wander.
      if (rt.state === "spawning" || rt.state === "idle") return;
      // If we got here while mid-transit (walking_exit / waiting / riding /
      // walking_in / stairs), the trip we were on is now invalid because
      // destFloor was just nulled out. Letting it "finish" used to mean
      // the person stayed in `waiting` forever, re-summoning the cab on
      // every frame even though they had nowhere to go — the cab then
      // stopped at their floor, opened doors, found nobody to board (the
      // boarding filter excludes destFloor=null), closed, cooldown'd,
      // 1.8s later opened again, on and on. This was the primary cause
      // of "Aufzug öffnet/schliesst Türen ohne sich zu bewegen". Detach
      // the person from any in-progress trip and put them in a real room
      // so the next activity decision has a clean baseline.
      if (rt.state !== "leaving") {
        cancelTransit(rt);
        const home = rt.data.homeRoomId ? roomById.get(rt.data.homeRoomId) : null;
        const anchor = (rt.currentRoomId ? roomById.get(rt.currentRoomId) : null)
          ?? home ?? findLobby();
        if (anchor) {
          rt.floor = anchor.floor;
          rt.x = roomCenterX(anchor);
          rt.y = floorY(rt.floor);
          rt.currentRoomId = anchor.id;
          rt.color = PROFESSION_COLOR[anchor.kind] ?? rt.color;
        }
        rt.state = "idle";
        rt.wanderUntilMs = 0;
      }
      return;
    }
    beginTrip(rt, dest);
    rt.activityStartTick = simTick;
  }

  /**
   * Detach a person from any in-progress trip: remove them from a cab's
   * rider list, clear `cabId/summonedCabId/shaftX`, and snap their world
   * position to a solid floor when they were riding mid-flight (otherwise
   * they would inherit a non-integer `c.floor` and stand mid-air).
   *
   * Called whenever we want to abandon the prior trip cleanly: at the top
   * of `beginTrip` (so the new trip doesn't leak phantoms into the old
   * cab) and from the `decideActivity` no-destination path / mid-transit
   * recovery branches in the state machine.
   *
   * Without this, a person whose trip is replaced (fire override, hour-
   * boundary re-decide, room-demolish) keeps appearing in the original
   * cab's `riders` list forever — the cab keeps "delivering" them on every
   * cycle and (worse) keeps visiting their old destFloor as a real stop.
   */
  function cancelTransit(rt: PersonRuntime): void {
    if (rt.cabId) {
      const c = cabs.get(rt.cabId);
      if (c) {
        c.riders = c.riders.filter((r) => r !== rt.id);
        if (rt.state === "riding") {
          // Snap to the cab's current rounded floor so the person stands on
          // a real slab once we hand them off to walking_exit / walking_in.
          rt.floor = Math.round(c.floor);
          rt.x = c.shaftX * CELL_PX + CELL_PX / 2;
          rt.y = floorY(rt.floor);
        }
      }
      rt.cabId = null;
    }
    rt.summonedCabId = null;
    rt.shaftX = null;
  }

  function beginTrip(rt: PersonRuntime, dest: PlacedRoom): void {
    // Defensive: a person could be calling beginTrip while logically still
    // inside a previous trip (riding the cab, queued at a shaft). Without
    // cleanup we leak phantom riders / waiters that the cab keeps
    // pretending to deliver — the door-cycle "stuck between floors" bug.
    cancelTransit(rt);
    rt.destRoomId = dest.id;
    rt.destFloor = dest.floor;
    const b = roomBounds(dest);
    rt.destX = b.minX + 4 + ((hashStr(rt.id) * 7) % Math.max(1, b.width - 8));
    if (rt.floor === dest.floor) {
      // Same floor → just walk to it.
      rt.state = "walking_in";
      return;
    }
    const route = pickRoute(rt, dest.floor);
    if (!route) {
      // Neither stairs nor elevator covers this trip → stay put. Visual
      // signal that the player needs a vertical-transport path between
      // these floors.
      rt.state = "idle";
      rt.destRoomId = null;
      rt.destFloor = null;
      rt.destX = null;
      rt.shaftX = null;
      rt.summonedCabId = null;
      return;
    }
    if (route.kind === "stairs") {
      rt.shaftX = route.chain.shaftX;
      rt.summonedCabId = null;
      rt.state = "walking_to_stairs";
      return;
    }
    rt.shaftX = route.cab.shaftX;
    rt.summonedCabId = route.cab.id;
    rt.state = "walking_exit";
    // Request a stop on this floor (honoured when cab arrives + doors open).
    route.cab.stops.add(rt.floor);
  }

  // --- State-machine step (per frame) ---

  function stepPerson(rt: PersonRuntime, deltaMs: number, elapsedMs: number, simTick: number): void {
    // Once per sim-hour, re-decide. Also on first ever tick.
    const hourBucket = Math.floor(simTick / 60);
    const lastBucket = Math.floor(rt.lastDecisionTick / 60);
    if (rt.lastDecisionTick < 0 || hourBucket !== lastBucket) {
      decideActivity(rt, simTick);
    }

    // Fire override: if currentRoom is burning, route to lobby.
    const burning = opts.getBurningRoomIds?.();
    if (burning && rt.currentRoomId && burning.has(rt.currentRoomId)) {
      const lobby = findLobby();
      if (lobby && rt.destRoomId !== lobby.id) {
        rt.activity = "commute";
        beginTrip(rt, lobby);
      }
    }

    switch (rt.state) {
      case "absent":
        return; // not in tower; nothing to step.
      case "spawning": {
        if (elapsedMs >= rt.spawnFadeUntil) {
          rt.state = "idle";
          rt.wanderUntilMs = 0;
        }
        return;
      }
      case "idle": {
        // Wander inside current room.
        const room = rt.currentRoomId ? roomById.get(rt.currentRoomId) : null;
        if (!room) return;
        if (elapsedMs >= rt.wanderUntilMs) {
          const b = roomBounds(room);
          const seed = (hashStr(rt.id) ^ Math.floor(elapsedMs / WANDER_TARGET_MS)) >>> 0;
          const r = rng(seed);
          rt.wanderTargetX = b.minX + 4 + r() * (b.width - 8);
          rt.wanderUntilMs = elapsedMs + WANDER_TARGET_MS * (0.7 + r() * 0.6);
        }
        stepTowardX(rt, rt.wanderTargetX, deltaMs);
        return;
      }
      case "walking_exit": {
        if (rt.shaftX === null || rt.destFloor === null) {
          rt.state = "idle";
          return;
        }
        // Stand at the shaft entrance on the side they came from instead of
        // the dead center — keeps them visible next to the shaft column and
        // looks like a real elevator queue. The cab door is in the cell mid.
        const cellLeft = rt.shaftX * CELL_PX;
        const cellMid = cellLeft + CELL_PX / 2;
        const fromLeft = rt.x < cellMid;
        const targetX = fromLeft ? cellLeft + 4 : cellLeft + CELL_PX - 4;
        // Note: we no longer re-request a stop every frame while walking. The
        // initial request happens once in beginTrip; once the person reaches
        // the shaft and becomes `waiting`, that state re-summons if needed.
        // Re-summoning during walking_exit caused an infinite door cycle
        // (cab clears stop on close, walker re-adds it next frame, cab
        // re-stops at the same floor — never letting the walker catch up).
        if (stepTowardX(rt, targetX, deltaMs)) rt.state = "waiting";
        return;
      }
      case "waiting": {
        // Recover from invalid state: destFloor was cleared while we were
        // queued (decideActivity hour-boundary, room demolish, etc.). Used
        // to re-summon the cab forever — the doors-open/close-without-
        // moving bug. Drop back to idle in the nearest real room and let
        // the next activity decision restart the trip cleanly.
        if (rt.destFloor === null) {
          cancelTransit(rt);
          const home = rt.data.homeRoomId ? roomById.get(rt.data.homeRoomId) : null;
          const anchor = (rt.currentRoomId ? roomById.get(rt.currentRoomId) : null)
            ?? home ?? findLobby();
          if (anchor) {
            rt.floor = anchor.floor;
            rt.x = roomCenterX(anchor);
            rt.y = floorY(rt.floor);
            rt.currentRoomId = anchor.id;
          }
          rt.state = "idle";
          rt.lastDecisionTick = -1;
          return;
        }
        // Re-summon the *specific* cab we picked at beginTrip — not every cab
        // in the column. Two stacked chains in one column would otherwise both
        // honour the request and the wrong cab might stop, leaving the rider
        // unable to board because the destFloor is outside its range.
        // If the chosen cab vanished (chain change), fall back to a fresh
        // pick so the person isn't stranded in `waiting` forever.
        if (rt.summonedCabId !== null) {
          const c = cabs.get(rt.summonedCabId);
          if (c && rt.floor >= c.lowFloor && rt.floor <= c.highFloor &&
              rt.destFloor >= c.lowFloor && rt.destFloor <= c.highFloor) {
            c.stops.add(rt.floor);
            return;
          }
          rt.summonedCabId = null;
        }
        const cab = findCabForTrip(rt.floor, rt.destFloor, rt.x);
        if (cab) {
          rt.summonedCabId = cab.id;
          rt.shaftX = cab.shaftX;
          cab.stops.add(rt.floor);
        }
        return;
      }
      case "boarding":
      case "alighting": {
        // Person walks "into" or "out of" the cab — handled by stepInsideCab.
        return;
      }
      case "riding": {
        // Recover from invalid state: destFloor was cleared while we were
        // inside the cab. Without this, processBoardingAlighting's alight
        // check (`rt.destFloor === here`) never matches, and the rider is
        // trapped forever.
        if (rt.destFloor === null) {
          cancelTransit(rt);  // also snaps rt to cab's current floor
          rt.state = "idle";
          rt.lastDecisionTick = -1;
        }
        // Position glued to cab in renderer; nothing else to step here.
        return;
      }
      case "walking_to_stairs": {
        // Walk along the current floor toward the stairs column, then
        // begin the climb. If the chain disappeared mid-walk, recomputeStairsChains
        // already nulled our shaftX (or teleported us to dest); guard
        // anyway so we never spin in this state.
        if (rt.shaftX === null || rt.destFloor === null) {
          rt.state = "idle";
          return;
        }
        const targetX = rt.shaftX * CELL_PX + CELL_PX / 2;
        if (stepTowardX(rt, targetX, deltaMs)) {
          const floors = Math.abs(rt.destFloor - rt.floor);
          rt.climbStartY = floorY(rt.floor);
          rt.climbTargetY = floorY(rt.destFloor);
          rt.climbStartMs = elapsedMs;
          rt.climbDurationMs = Math.max(1, floors) * STAIRS_TIME_PER_FLOOR_MS;
          rt.state = "climbing_stairs";
        }
        return;
      }
      case "climbing_stairs": {
        if (rt.shaftX === null || rt.destFloor === null) {
          rt.state = "idle";
          return;
        }
        const t = rt.climbDurationMs > 0
          ? Math.min(1, (elapsedMs - rt.climbStartMs) / rt.climbDurationMs)
          : 1;
        rt.y = rt.climbStartY + (rt.climbTargetY - rt.climbStartY) * t;
        // Glue x to the stairs center column for the duration of the climb.
        rt.x = rt.shaftX * CELL_PX + CELL_PX / 2;
        if (t >= 1) {
          rt.floor = rt.destFloor;
          rt.y = floorY(rt.floor);
          rt.shaftX = null;
          rt.state = "walking_in";
        }
        return;
      }
      case "walking_in": {
        if (rt.destRoomId === null || rt.destX === null) {
          rt.state = "idle";
          return;
        }
        if (stepTowardX(rt, rt.destX, deltaMs)) {
          // Arrived inside destination room.
          rt.currentRoomId = rt.destRoomId;
          const dest = roomById.get(rt.destRoomId);
          if (dest) rt.color = PROFESSION_COLOR[dest.kind] ?? rt.color;
          rt.destRoomId = null;
          rt.destFloor = null;
          rt.destX = null;
          rt.shaftX = null;
          rt.arriveFadeUntil = elapsedMs + ARRIVE_FADE_MS;
          // If we were heading to lobby for an off-tower exit, become absent.
          const mood = dayMoodForPerson(rt.data.id, dayIndexOf(simTick));
          const decision = activityForPerson(
            rt.data,
            rt.profile,
            mood,
            Math.floor((simTick % (24 * 60)) / 60),
            isWeekend(simTick),
          );
          if (decision.absent && dest?.kind === "lobby") {
            rt.state = "leaving";
            rt.spawnFadeUntil = elapsedMs + SPAWN_FADE_MS;
          } else {
            rt.state = "idle";
            rt.wanderUntilMs = 0;
          }
        }
        return;
      }
      case "leaving": {
        if (elapsedMs >= rt.spawnFadeUntil) {
          rt.state = "absent";
          rt.currentRoomId = null;
        }
        return;
      }
    }
  }

  /** Walk horizontally toward `targetX`. Returns true on arrival. */
  function stepTowardX(rt: PersonRuntime, targetX: number, deltaMs: number): boolean {
    const dx = targetX - rt.x;
    const dist = Math.abs(dx);
    if (dist < 0.4) return true;
    const step = Math.min(dist, WALK_SPEED_PX_MS * deltaMs);
    rt.x += Math.sign(dx) * step;
    rt.bobPhase += deltaMs * 0.014;
    return false;
  }

  // --- Cab simulation step (SCAN scheduling + door cycle) ---

  /**
   * Force-recover a deadlocked cab. Called by the watchdog when a cab has
   * pending work but hasn't made progress for `WATCHDOG_MS` of real time.
   * Wipes all cab state, frees riders to walk to their destination on foot
   * (better than being trapped), unbinds queued waiters' summons so they
   * re-pick a cab, and notifies the host so a "Aufzug zurückgesetzt" toast
   * can flag what happened. The original "Kabine in Wartung" news was pure
   * flavor text — never wired to an actual recovery. This *is* one.
   */
  function recoverCab(c: ElevatorCab): void {
    const atFloor = Math.round(c.floor);
    for (const rid of c.riders) {
      const rt = runtimes.get(rid);
      if (!rt) continue;
      rt.cabId = null;
      rt.shaftX = null;
      rt.summonedCabId = null;
      if (rt.destX !== null && rt.destFloor !== null) {
        rt.floor = rt.destFloor;
        rt.x = c.shaftX * CELL_PX + CELL_PX / 2;
        rt.y = floorY(rt.destFloor);
        rt.state = "walking_in";
      } else {
        rt.floor = atFloor;
        rt.x = c.shaftX * CELL_PX + CELL_PX / 2;
        rt.y = floorY(atFloor);
        rt.state = "idle";
      }
    }
    c.riders = [];
    c.stops.clear();
    c.direction = 0;
    c.door = 0;
    c.isStopped = false;
    c.stoppedMs = 0;
    c.floor = atFloor;
    c.justClosedFloor = null;
    c.justClosedAt = 0;
    c.unprogressedMs = 0;
    c.prevFloor = atFloor;
    c.prevStoppedMs = 0;
    c.emptyCycles = 0;
    c.movedThisStop = false;
    for (const rt of runtimes.values()) {
      if (rt.summonedCabId === c.id) rt.summonedCabId = null;
    }
    opts.onCabRecovered?.({ shaftX: c.shaftX, atFloor });
  }

  /** Count stops the cab could act on right now (all except the cooldown
   *  floor). The watchdog uses this to skip "legitimately idle" cabs whose
   *  every pending stop is in cooldown. */
  function countEligibleStops(c: ElevatorCab): number {
    let n = 0;
    for (const f of c.stops) {
      if (f === c.justClosedFloor) continue;
      n++;
    }
    return n;
  }

  function stepCabs(deltaMs: number, elapsedMs: number): void {
    for (const c of cabs.values()) {
      const hereInt = Math.round(c.floor);
      const atIntegerFloor = Math.abs(c.floor - hereInt) < 0.02;

      // Clear the just-closed cooldown either by distance (cab drove away)
      // or by elapsed real time. Time-based clear is essential when the
      // cab has no other stops: it would otherwise sit at the just-closed
      // floor forever, the distance check never trips, and a fresh summons
      // stays ignored.
      if (c.justClosedFloor !== null) {
        const movedAway = Math.abs(c.floor - c.justClosedFloor) > JUST_CLOSED_DISTANCE;
        const expired = elapsedMs - c.justClosedAt > JUST_CLOSED_COOLDOWN_MS;
        if (movedAway || expired) c.justClosedFloor = null;
      }

      if (c.isStopped) {
        const wasOpening = c.stoppedMs < DOOR_OPEN_MS;
        // Tick door cycle: open → hold → close.
        c.stoppedMs += deltaMs;
        if (c.stoppedMs < DOOR_OPEN_MS) {
          c.door = c.stoppedMs / DOOR_OPEN_MS;
        } else if (c.stoppedMs < DOOR_OPEN_MS + DOOR_HOLD_MS) {
          c.door = 1;
          // Reset the move-detector exactly once when we transition into
          // the open-doors window. Boarding / alighting during the hold
          // sets `movedThisStop = true`; if it's still false at close, we
          // count this as a ghost cycle.
          if (wasOpening) c.movedThisStop = false;
          // While doors fully open: alight + board persons.
          processBoardingAlighting(c);
        } else if (c.stoppedMs < DOOR_OPEN_MS * 2 + DOOR_HOLD_MS) {
          c.door = 1 - (c.stoppedMs - DOOR_OPEN_MS - DOOR_HOLD_MS) / DOOR_OPEN_MS;
        } else {
          // Close complete; resume motion if any stops remain.
          c.door = 0;
          c.isStopped = false;
          c.stoppedMs = 0;
          c.stops.delete(hereInt);
          c.justClosedFloor = hereInt;
          c.justClosedAt = elapsedMs;
          // Ghost-cycle accounting: if nobody used this stop, increment.
          // After GHOST_CYCLES_LIMIT consecutive empty cycles, evict any
          // phantom waiters at this floor (their destFloor is already
          // null/unreachable, otherwise they'd have boarded) and force
          // a clean recovery. The cycle counter resets on any real
          // boarding/alighting.
          if (!c.movedThisStop) {
            c.emptyCycles++;
            // Only evict if there's no *real* customer anywhere along the
            // cab's range. Without this guard, three slow walkers heading
            // toward three different shaft floors would each cause one
            // empty cycle and trigger an unjust recovery before they even
            // reach the shaft. Phantoms (null destFloor / unreachable
            // destFloor) by definition fail the "real customer" test.
            if (c.emptyCycles >= GHOST_CYCLES_LIMIT && !cabHasRealCustomers(c)) {
              evictPhantomsAt(c, hereInt);
              recoverCab(c);
              continue;
            }
          } else {
            c.emptyCycles = 0;
          }
          // After closing, ensure any in-cab riders that haven't been delivered
          // contribute their destination to stops (idempotent).
          for (const rid of c.riders) {
            const rt = runtimes.get(rid);
            if (rt?.destFloor !== null && rt?.destFloor !== undefined) c.stops.add(rt.destFloor);
          }
          // Pick next direction.
          c.direction = pickNextDirection(c);
        }
        runWatchdog(c, deltaMs);
        continue;
      }

      // Moving: pick direction if undecided.
      if (c.direction === 0) c.direction = pickNextDirection(c);
      if (c.direction === 0) {
        // Truly idle. Snap `c.floor` to the *exact* integer slab — not
        // 4.99 left over from a mid-flight target that got cancelled, and
        // not 5.01 from a fp-rounded approach. The 0.02 `atIntegerFloor`
        // tolerance is too loose: with c.floor=4.99 the snap-into-doors
        // below would fire while the cab is visually still between
        // floors. Doors open in front of the slab, sims board/alight at
        // the rounded floor, doors close, distance-based cooldown never
        // trips (we never moved), 1.8s time-cooldown clears, doors
        // re-open at the same off-grid spot — the open/close-without-
        // moving loop the player keeps reporting. Always snapping when
        // idle eliminates the whole class of off-grid stop bugs.
        c.floor = hereInt;
        // Snap into the door cycle if a fresh summons names our floor.
        // The justClosedFloor guard prevents an immediate re-open for
        // someone who couldn't board last cycle.
        if (
          c.stops.has(hereInt) &&
          c.justClosedFloor !== hereInt
        ) {
          c.isStopped = true;
          c.stoppedMs = 0;
        }
        runWatchdog(c, deltaMs);
        continue;
      }

      const target = nextTargetFloorInDir(c);
      if (target === null) {
        c.direction = pickNextDirection(c);
        // If still idle after that and we're not on an integer floor,
        // snap to the nearest one next iteration via the idle branch.
        runWatchdog(c, deltaMs);
        continue;
      }

      const desiredFloor = target;
      const stepFloors = (effectiveCabSpeed() * deltaMs) / FLOOR_PX;
      if (Math.abs(c.floor - desiredFloor) <= stepFloors) {
        c.floor = desiredFloor;
        // Arrived — open doors.
        c.isStopped = true;
        c.stoppedMs = 0;
      } else {
        c.floor += Math.sign(desiredFloor - c.floor) * stepFloors;
      }
      runWatchdog(c, deltaMs);
    }
  }

  /**
   * Per-cab watchdog: if the cab has work pending (riders or eligible stops)
   * but neither the floor nor the door cycle has advanced this frame, count
   * up `unprogressedMs`. Past `WATCHDOG_MS` we force-recover the cab. This
   * is the safety net that ensures the player never has to add/remove a
   * shaft cell to "kick" a frozen cab loose.
   */
  function runWatchdog(c: ElevatorCab, deltaMs: number): void {
    const hasRiders = c.riders.length > 0;
    const eligibleStops = countEligibleStops(c);
    const hasWork = hasRiders || eligibleStops > 0;
    const floorMoved = Math.abs(c.floor - c.prevFloor) > 0.01;
    const doorAdvanced = c.stoppedMs !== c.prevStoppedMs;
    const madeProgress = floorMoved || doorAdvanced;
    if (hasWork && !madeProgress) {
      c.unprogressedMs += deltaMs;
      // Only force-recover when there are no real customers anywhere on
      // the chain. With a real waiter present the cab will service them
      // soon (or the SCAN scheduler is just resolving direction). The
      // "no progress for 6s" signal is a fall-back, not a strict timer
      // — without this guard we recover cabs that are mid-deliberation
      // during a busy morning rush, and the player sees a flurry of
      // "Aufzug zurückgesetzt" toasts in legit traffic.
      if (c.unprogressedMs > WATCHDOG_MS && !cabHasRealCustomers(c)) {
        recoverCab(c);
      }
    } else {
      c.unprogressedMs = 0;
    }
    c.prevFloor = c.floor;
    c.prevStoppedMs = c.stoppedMs;
  }

  function pickNextDirection(c: ElevatorCab): 1 | -1 | 0 {
    const here = Math.round(c.floor);
    let above = false;
    let below = false;
    for (const f of c.stops) {
      if (f === c.justClosedFloor) continue;
      if (f > here) above = true;
      if (f < here) below = true;
    }
    if (c.direction === 1 && above) return 1;
    if (c.direction === -1 && below) return -1;
    if (above && !below) return 1;
    if (below && !above) return -1;
    if (above && below) return c.direction === -1 ? -1 : 1;
    return 0;
  }

  function nextTargetFloorInDir(c: ElevatorCab): number | null {
    const here = c.floor;
    if (c.direction === 1) {
      let best: number | null = null;
      for (const f of c.stops) {
        if (f === c.justClosedFloor) continue;
        if (f >= here - 0.001 && (best === null || f < best)) best = f;
      }
      return best;
    } else if (c.direction === -1) {
      let best: number | null = null;
      for (const f of c.stops) {
        if (f === c.justClosedFloor) continue;
        if (f <= here + 0.001 && (best === null || f > best)) best = f;
      }
      return best;
    }
    return null;
  }

  function processBoardingAlighting(c: ElevatorCab): void {
    const here = Math.round(c.floor);
    // 1. Alight: any rider whose destFloor == here (or was orphaned with a
    //    null destFloor — rider state went stale mid-trip) exits here.
    const remainingRiders: string[] = [];
    for (const rid of c.riders) {
      const rt = runtimes.get(rid);
      if (!rt) continue;
      const orphaned = rt.destFloor === null || rt.destFloor === undefined;
      if (rt.destFloor === here || orphaned) {
        rt.cabId = null;
        rt.floor = here;
        // Step out next to the shaft, on the destination floor.
        rt.x = c.shaftX * CELL_PX + CELL_PX / 2;
        rt.y = floorY(here);
        rt.state = orphaned ? "idle" : "walking_in";
        if (orphaned) {
          rt.shaftX = null;
          rt.summonedCabId = null;
          rt.lastDecisionTick = -1;
        }
        c.movedThisStop = true;
      } else {
        remainingRiders.push(rid);
      }
    }
    c.riders = remainingRiders;
    // 2. Board: persons currently waiting on this floor whose destFloor is
    //    reachable by this cab and there's room. We board regardless of cab
    //    direction — the SCAN scheduler will reverse course if needed once
    //    the rider's destination is added to the stop list.
    //    Lenient: we also accept walking_exit persons who are within a cell
    //    of the shaft center on this floor — they "hop in" rather than miss
    //    the cab and have to wait another full round trip. This makes the
    //    "almost made it" case feel responsive without door-hold extension
    //    machinery.
    const cabCx = c.shaftX * CELL_PX + CELL_PX / 2;
    const HOP_IN_PX = CELL_PX * 0.75;
    for (const rt of runtimes.values()) {
      const eligibleState =
        rt.state === "waiting" ||
        (rt.state === "walking_exit" && Math.abs(rt.x - cabCx) <= HOP_IN_PX);
      if (!eligibleState) continue;
      if (rt.shaftX !== c.shaftX) continue;
      if (rt.floor !== here) continue;
      if (rt.destFloor === null) continue;
      if (rt.destFloor < c.lowFloor || rt.destFloor > c.highFloor) continue;
      if (c.riders.length >= effectiveCabCapacity()) break;
      c.riders.push(rt.id);
      c.stops.add(rt.destFloor);
      rt.cabId = c.id;
      rt.summonedCabId = null;
      rt.state = "riding";
      c.movedThisStop = true;
    }
  }

  /**
   * True when at least one person on the cab's range has a *valid* trip
   * still in flight on this shaft — they're either queued (`waiting`) or
   * still walking toward the shaft (`walking_exit`), their floor is in
   * the cab's span, and their destFloor is non-null and also in span.
   * Used by the ghost-cycle watchdog to skip recovery when slow walkers
   * are en route — they would otherwise be evicted for the crime of
   * being slow.
   */
  function cabHasRealCustomers(c: ElevatorCab): boolean {
    for (const rt of runtimes.values()) {
      if (rt.state !== "waiting" && rt.state !== "walking_exit") continue;
      if (rt.shaftX !== c.shaftX) continue;
      if (rt.floor < c.lowFloor || rt.floor > c.highFloor) continue;
      if (rt.destFloor === null) continue;
      if (rt.destFloor < c.lowFloor || rt.destFloor > c.highFloor) continue;
      return true;
    }
    return false;
  }

  /**
   * Kick anyone still queued at `floor` out of the `waiting` /
   * `walking_exit` states for this shaft. Called after the cycle watchdog
   * detected GHOST_CYCLES_LIMIT no-board/no-alight cycles in a row at
   * this floor: whoever is "waiting" here either has a null destFloor or
   * is targeting a floor outside the cab's range, so they would loop the
   * cab forever otherwise. Snap them back to a real room and let the
   * next decideActivity rebuild a clean trip.
   */
  function evictPhantomsAt(c: ElevatorCab, floor: number): void {
    for (const rt of runtimes.values()) {
      if (rt.shaftX !== c.shaftX) continue;
      if (rt.floor !== floor) continue;
      if (rt.state !== "waiting" && rt.state !== "walking_exit") continue;
      const home = rt.data.homeRoomId ? roomById.get(rt.data.homeRoomId) : null;
      const anchor = (rt.currentRoomId ? roomById.get(rt.currentRoomId) : null)
        ?? home ?? findLobby();
      rt.shaftX = null;
      rt.summonedCabId = null;
      rt.cabId = null;
      rt.destRoomId = null;
      rt.destFloor = null;
      rt.destX = null;
      if (anchor) {
        rt.floor = anchor.floor;
        rt.x = roomCenterX(anchor);
        rt.y = floorY(rt.floor);
        rt.currentRoomId = anchor.id;
      }
      rt.state = "idle";
      rt.wanderUntilMs = 0;
      rt.lastDecisionTick = -1;
    }
  }

  // --- Rendering ---

  function render(elapsedMs: number): void {
    const avatars = opts.avatarsGfx;
    const cabsG = opts.cabsGfx;
    avatars.clear();
    cabsG.clear();

    // 1. Elevator shafts (vertical lines) + cabs.
    // Per-shaft, per-floor wait counts so we can draw a small queue badge
    // on the floor where someone is currently queued.
    const waitsByShaftFloor = new Map<string, number>();
    for (const rt of runtimes.values()) {
      if (rt.state !== "waiting" && rt.state !== "walking_exit") continue;
      if (rt.shaftX === null) continue;
      const key = `${rt.shaftX}:${rt.floor}`;
      waitsByShaftFloor.set(key, (waitsByShaftFloor.get(key) ?? 0) + 1);
    }

    for (const c of cabs.values()) {
      const cx = c.shaftX * CELL_PX + CELL_PX / 2;
      const shaftTop = -(c.highFloor + 1) * FLOOR_PX;
      const shaftBottom = -c.lowFloor * FLOOR_PX;
      // Shaft trace + wait badges are *chain-level* visuals — drawing them
      // once per cab in a multi-cab chain would just overdraw at full
      // alpha. Restrict to slot 0 (the original cab) so they show up
      // exactly once regardless of how many cabs the chain owns.
      const isPrimarySlot = c.slot === 0;
      if (isPrimarySlot) {
        // Shaft trace — single thin line at low alpha. The room-renderer's
        // drawElevatorShaft already provides the strong shaft visual underneath
        // (back-wall + guide rails + cable); this overlay is just a hint that
        // the shaft chain is connected. Kept faint so it doesn't cover waiting
        // sims standing near the shaft.
        cabsG
          .rect(cx - 0.4, shaftTop, 0.8, shaftBottom - shaftTop)
          .fill({ color: 0x4a5070, alpha: 0.35 });
        // Wait-queue badges: one small dot per waiting person, stacked beside
        // the shaft on the appropriate floor. Capped at 6 so it stays readable.
        // Stacked downward from a point near the shaft entrance so they sit
        // in the floor band rather than floating above the next floor.
        for (let f = c.lowFloor; f <= c.highFloor; f++) {
          const wait = waitsByShaftFloor.get(`${c.shaftX}:${f}`) ?? 0;
          if (wait === 0) continue;
          const dots = Math.min(wait, 6);
          const dotY = -f * FLOOR_PX - 3;
          const sideX = cx - CELL_PX / 2 - 2; // left of shaft
          for (let i = 0; i < dots; i++) {
            cabsG
              .circle(sideX - i * 1.6, dotY, 0.7)
              .fill({ color: 0xf5c451, alpha: 0.85 });
          }
        }
      }
      // Cab geometry — split the shaft cell into `slotsTotal` side-by-side
      // cabs. With slotsTotal=1 we recover the original full-width cab; at
      // 4 each cab is ≈ 5px wide which is right at the edge of readability
      // (the `cabsForChain` cap is 4 for that reason).
      const slots = Math.max(1, c.slotsTotal);
      const totalW = CELL_PX - 8;
      const slotGap = slots > 1 ? 1 : 0;
      const cabW = (totalW - slotGap * (slots - 1)) / slots;
      const cabXLeft = cx - totalW / 2 + c.slot * (cabW + slotGap);
      const slotCx = cabXLeft + cabW / 2;
      const cabH = FLOOR_PX - 8;
      const cabY = -(c.floor + 1) * FLOOR_PX + 4;
      // Cab body
      cabsG
        .rect(cabXLeft, cabY, cabW, cabH)
        .fill({ color: 0x1a2238 })
        .stroke({ color: 0xf5c451, width: 1, alpha: 0.55 });
      // Warm interior glow (skip if cab is too narrow to look right)
      if (cabW > 6) {
        cabsG
          .rect(cabXLeft + 2, cabY + 2, cabW - 4, cabH - 4)
          .fill({ color: 0xffd079, alpha: 0.22 });
      } else {
        cabsG
          .rect(cabXLeft + 0.6, cabY + 1.6, cabW - 1.2, cabH - 3.2)
          .fill({ color: 0xffd079, alpha: 0.28 });
      }
      // Doors — two halves that slide outward into the cab walls as `c.door`
      // increases from 0 (fully closed, doors meet in the middle) to 1 (fully
      // open, doors retracted to the walls). The narrow-cab branch shrinks
      // the door-thickness margins so the doors stay visible at slot widths
      // ≤ 6px.
      const doorMargin = cabW > 6 ? 0.5 : 0.3;
      const halfDoorW = (1 - c.door) * (cabW / 2 - doorMargin);
      if (halfDoorW > 0.2) {
        cabsG
          .rect(cabXLeft + doorMargin, cabY + 3, halfDoorW, cabH - 6)
          .fill({ color: 0x0a0e18, alpha: 0.92 });
        cabsG
          .rect(cabXLeft + cabW - doorMargin - halfDoorW, cabY + 3, halfDoorW, cabH - 6)
          .fill({ color: 0x0a0e18, alpha: 0.92 });
        // Vertical seam highlight where the doors meet (gives a metallic look).
        if (c.door < 0.05) {
          cabsG
            .rect(slotCx - 0.4, cabY + 3, 0.8, cabH - 6)
            .fill({ color: 0xf5c451, alpha: 0.35 });
        }
      }
      // Direction indicator — tiny arrow on cab roof
      if (c.direction !== 0 && !c.isStopped) {
        const arrowY = cabY - 2.5;
        const dy = c.direction === 1 ? -2 : 2;
        const arrowHalfW = Math.min(2, cabW / 3);
        cabsG
          .moveTo(slotCx - arrowHalfW, arrowY - dy)
          .lineTo(slotCx, arrowY + dy)
          .lineTo(slotCx + arrowHalfW, arrowY - dy)
          .closePath()
          .fill({ color: 0xf5c451, alpha: 0.85 });
      }
      // Capacity indicator: tiny dots inside the cab when riders present.
      // Cap at 3 in narrow multi-cabs so they actually fit; the in-cab
      // rider sprites (drawn from the runtime loop below) carry the rest.
      const inside = c.riders.length;
      if (inside > 0) {
        const maxDots = cabW > 10 ? 4 : cabW > 6 ? 3 : 2;
        const dotsRow = Math.min(inside, maxDots);
        const dotSpacing = Math.min(2.4, (cabW - 4) / Math.max(1, maxDots));
        for (let i = 0; i < dotsRow; i++) {
          const dx = cabXLeft + 2 + i * dotSpacing;
          avatars
            .circle(dx, cabY + cabH - 4, 0.9)
            .fill({ color: 0xffe4a8, alpha: 0.85 });
        }
      }
    }

    // 2. Persons. Cull avatars outside the viewport (with margin) — this
    // alone saves 50-70% of per-frame draw cost on a 30+ floor tower.
    const view = opts.getViewportWorldBounds?.() ?? null;
    const cullMargin = 64; // world px buffer so avatars near edge don't pop.
    for (const rt of runtimes.values()) {
      if (rt.state === "absent") continue;
      // Cab-glued position when riding. With multi-cab shafts each cab
      // has its own slot in the cell, so we glue to the slot's center,
      // not the shaft's center — otherwise riders in slots 1+ would
      // float over the (empty) primary slot.
      if (rt.state === "riding" && rt.cabId) {
        const c = cabs.get(rt.cabId);
        if (c) {
          const cx = c.shaftX * CELL_PX + CELL_PX / 2;
          const slots = Math.max(1, c.slotsTotal);
          const totalW = CELL_PX - 8;
          const slotGap = slots > 1 ? 1 : 0;
          const slotW = (totalW - slotGap * (slots - 1)) / slots;
          const slotCx = cx - totalW / 2 + c.slot * (slotW + slotGap) + slotW / 2;
          // Distribute riders across the cab's own width.
          const idx = c.riders.indexOf(rt.id);
          const slotsAcross = slotW > 14 ? 3 : 2;
          const innerSlot = idx % slotsAcross;
          const offsetX = (innerSlot - (slotsAcross - 1) / 2) * (slotW / (slotsAcross + 1));
          rt.x = slotCx + offsetX;
          rt.floor = c.floor;
          rt.y = -(c.floor) * FLOOR_PX - 5;
        }
      }
      if (view) {
        if (
          rt.x < view.minX - cullMargin ||
          rt.x > view.maxX + cullMargin ||
          rt.y < view.minY - cullMargin ||
          rt.y > view.maxY + cullMargin
        ) {
          continue;
        }
      }
      drawAvatar(avatars, rt, elapsedMs);
    }
  }

  /**
   * Role-driven dot color (used in LOD-dot mode and as a soft fallback
   * accent in detail mode). Wedding guests light up pink so the cathedral
   * ceremony reads instantly during the win-condition moment.
   */
  function dotColorFor(rt: PersonRuntime): number {
    const role = rt.data.role;
    // The Person record doesn't yet expose a "wedding" sub-role explicitly,
    // so we fall back to role; the Cathedral pulse already calls attention
    // separately via the room-overlay halo.
    if (role === "guest") return 0xf5c451;
    if (role === "employee") return 0x6aa0d0;
    return 0xff9a6a; // resident
  }

  function drawAvatar(g: Graphics, rt: PersonRuntime, elapsedMs: number): void {
    const px = rt.x;
    const moving =
      rt.state === "walking_exit" ||
      rt.state === "walking_in" ||
      rt.state === "leaving" ||
      (rt.state === "idle" && Math.abs(rt.wanderTargetX - rt.x) > 0.6);
    const bob = moving ? Math.sin(rt.bobPhase) * 0.7 : 0;
    const py = rt.y + bob;

    let alpha = 1;
    if (rt.state === "spawning") {
      const left = rt.spawnFadeUntil - elapsedMs;
      alpha = Math.max(0, Math.min(1, 1 - left / SPAWN_FADE_MS));
    } else if (rt.state === "leaving") {
      const left = rt.spawnFadeUntil - elapsedMs;
      alpha = Math.max(0, Math.min(1, left / SPAWN_FADE_MS));
    } else if (rt.arriveFadeUntil > elapsedMs) {
      const left = rt.arriveFadeUntil - elapsedMs;
      alpha = Math.max(0.45, Math.min(1, 1 - left / ARRIVE_FADE_MS));
    } else if (rt.state === "waiting") {
      alpha = 0.95;
    }

    // LOD: at strong zoom-out, comic avatars become 2-3px role-colored dots.
    // The crossfade band [0.65, 0.75] makes the transition feel like fog
    // lifting rather than a pop. detailWeight=1 → pure detail; 0 → pure dot.
    const zoom = opts.getCameraZoom ? opts.getCameraZoom() : 1;
    const detailWeight = Math.max(0, Math.min(1, (zoom - 0.65) / 0.1));
    const dotWeight = 1 - detailWeight;

    // --- Pet: independent target with soft lerp so it trails / wanders
    // around the owner instead of appearing rigidly glued at a fixed offset.
    // Visible during idle + walking states; hidden while riding / absent.
    const petVisible = rt.hasPet && (
      rt.state === "idle" ||
      rt.state === "walking_in" ||
      rt.state === "walking_exit" ||
      rt.state === "spawning" ||
      rt.state === "leaving"
    );
    if (petVisible) {
      const side = (hashStr(rt.id) % 2 === 0) ? -1 : 1;
      // Pet-phase advances on its own rhythm, slower than person's stride.
      // Driven from elapsedMs so pause-state freezes it together with the sim.
      rt.petPhase = (elapsedMs * 0.0017 + hashStr(rt.id) * 0.0001) % (Math.PI * 2);
      const petBob = Math.sin(rt.petPhase) * 1.4;
      // Target: trail behind owner during movement, wander loosely beside
      // them during idle. Trail offset uses the wander-target direction so
      // the pet ends up *behind* the walker, not in front.
      let trailX = side * 3;
      if (moving) {
        const dir = Math.sign(rt.wanderTargetX - rt.x) || side;
        trailX = -dir * 4;
      }
      const targetX = px + trailX + petBob;
      const targetY = py + 0.8 + Math.sin(rt.petPhase * 1.4 + 1.0) * 0.35;
      if (!rt.petInitialized) {
        rt.petX = targetX;
        rt.petY = targetY;
        rt.petInitialized = true;
      } else {
        // Frame-rate-aware lerp toward target. Larger factor while moving so
        // the pet keeps up; smaller while idle so it ambles around lazily.
        const stiffness = moving ? 0.18 : 0.08;
        rt.petX += (targetX - rt.petX) * stiffness;
        rt.petY += (targetY - rt.petY) * stiffness;
      }
    }

    if (dotWeight > 0) {
      // Dot pass — tiny role-colored circle with a faint shadow underneath.
      // Drawn first so it sits behind the detail sprite during crossfade.
      const dotColor = dotColorFor(rt);
      const dotR = 1.4 + (rt.state === "waiting" ? 0.3 : 0);
      g.ellipse(px, py + 1.4, 1.6, 0.5).fill({ color: 0x000000, alpha: 0.28 * dotWeight * alpha });
      g.circle(px, py - 0.6, dotR).fill({ color: dotColor, alpha: dotWeight * alpha });
      // Pet dot — small companion next to the person; only above ~0.5 zoom.
      if (petVisible && zoom > 0.5) {
        g.circle(rt.petX, rt.petY - 0.2, 0.95).fill({ color: rt.petColor, alpha: dotWeight * alpha });
      }
    }

    if (detailWeight <= 0) return;

    // Detail pass — full comic avatar. Multiplied alpha so it crossfades
    // smoothly into the dot beneath.
    const a = detailWeight * alpha;
    g.ellipse(px, py + 1.6, 2.1, 0.6).fill({ color: 0x000000, alpha: 0.34 * a });
    if (petVisible) {
      const side = (hashStr(rt.id) % 2 === 0) ? -1 : 1;
      const petX = rt.petX;
      const petY = rt.petY;
      // Body crouches slightly while moving (trotting silhouette).
      const bodyH = moving ? 1.3 : 1.5;
      g.ellipse(petX, petY + 0.7, 1.4, 0.4).fill({ color: 0x000000, alpha: 0.22 * a });
      g.rect(petX - 1.2, petY - 0.6, 2.4, bodyH).fill({ color: rt.petColor, alpha: a });
      // Head — leads the body in the direction of movement.
      const headDir = moving ? Math.sign(px - petX) || side : side;
      g.circle(petX + headDir * 1.1, petY - 0.3, 0.85).fill({ color: rt.petColor, alpha: a });
      // Tail wags from its own phase, opposite end from the head.
      const tailWag = Math.sin(rt.petPhase * 2.4) * 0.6;
      g.rect(petX - headDir * 1.5, petY - 0.6 + tailWag, 0.7, 0.5).fill({ color: rt.petColor, alpha: a });
    }
    const stride = moving ? Math.sin(rt.bobPhase * 1.5) * 0.8 : 0;
    g.rect(px - 1.1 + stride, py + 0.4, 0.6, 1.6).fill({ color: 0x1a1a24, alpha: a });
    g.rect(px + 0.5 - stride, py + 0.4, 0.6, 1.6).fill({ color: 0x1a1a24, alpha: a });
    g.rect(px - 1.3, py - 2.6, 2.6, 3.1).fill({ color: rt.data.color, alpha: a });
    g.rect(px - 1.3, py - 2.6, 2.6, 0.5).fill({ color: 0x000000, alpha: 0.2 * a });
    g.circle(px, py - 3.7, 1.55).fill({ color: rt.skin, alpha: a });
    g.rect(px - 1.4, py - 4.9, 2.8, 0.9).fill({ color: rt.hair, alpha: a });
    if (rt.state === "walking_exit" || rt.state === "waiting" || rt.state === "boarding") {
      g.circle(px, py - 6.4, 1.05).fill({ color: activityBadgeColor(rt.activity), alpha: a * 0.9 });
    }
    if (rt.activity === "sleep" && rt.state === "idle") {
      const z = Math.sin(rt.bobPhase * 0.8) * 0.6;
      g.rect(px + 1.5, py - 6.5 + z, 1.4, 0.7).fill({ color: 0xc6d4ff, alpha: 0.7 * a });
    }
  }

  function activityBadgeColor(a: Activity): number {
    switch (a) {
      case "sleep": return 0x6a8aff;
      case "work": return 0xcfe4ff;
      case "eat": return 0xff9d6a;
      case "shop": return 0xf0d480;
      case "leisure": return 0xff9ad6;
      case "commute": return 0xffd079;
      case "idle": return 0xa8a8b4;
    }
  }

  // --- Public tick ---
  function tick(deltaMs: number, elapsedMs: number, simTick: number): void {
    // 0. Refresh tech mods (caches by reference; cheap when unchanged). If
    //    the elevator-relevant slice changed (player just researched a node
    //    like Doppelschacht), force a cab-map rebuild so the new cab(s)
    //    appear immediately in long shafts.
    const elevatorChanged = refreshTechMods();
    if (elevatorChanged && lastRoomsRef !== null) {
      recomputeCabs();
    }
    // 1. Detect a wholesale store-side replacement of the rooms array (load /
    //    new tower / migration) and rebuild the cab map. Without this, a load
    //    that keeps the same rooms.length leaves cabs from before-load (or
    //    no cabs at all if the scene was created with the default empty
    //    state) — visible to the player as elevators that never move.
    if (opts.state.rooms !== lastRoomsRef) {
      const isFirstSeen = lastRoomsRef === null;
      lastRoomsRef = opts.state.rooms;
      // On a wholesale replacement (load), per-cab runtime state from the
      // prior session is meaningless — old riders are gone, old stop
      // requests reference dead floors, and the door cycle may be frozen
      // mid-hold. Reset cabs whose chain key survives recompute so they
      // start clean on the new tower. Same logic for person runtimes:
      // their currentRoomId / destRoomId / state may reference rooms or
      // shafts from the prior save, so we drop them and let the next
      // syncPersons rebuild them anchored to the new home rooms.
      if (!isFirstSeen) {
        for (const c of cabs.values()) {
          c.stops.clear();
          c.riders = [];
          c.direction = 0;
          c.door = 0;
          c.isStopped = false;
          c.stoppedMs = 0;
          c.floor = c.lowFloor;
          c.justClosedFloor = null;
          c.justClosedAt = 0;
          c.unprogressedMs = 0;
          c.prevFloor = c.lowFloor;
          c.prevStoppedMs = 0;
          c.emptyCycles = 0;
          c.movedThisStop = false;
        }
        runtimes.clear();
      }
      syncRooms();
    }
    // 2. Same idea for state.persons. The store replaces the array on every
    //    runPersonSync, so we still also fall back to a length check below.
    const persons = opts.state.persons ?? [];
    if (persons !== lastPersonsRef) {
      lastPersonsRef = persons;
      syncPersons();
    } else if (persons.length !== runtimes.size) {
      syncPersons();
    }
    // While the sim is paused (clock.speed === 0) we freeze movement: cabs
    // hold their position + door state, persons hold their walk position.
    // Rendering still runs so newly-added rooms / removed rooms still reflect.
    const paused = opts.getIsPaused?.() === true;
    if (!paused) {
      // Cap deltaMs to avoid huge jumps when tab regains focus.
      const dt = Math.min(deltaMs, 200);
      // Sweep stale stops before the cab loop runs — eliminates the
      // "Aufzug zurückgesetzt" recoveries that fire after a busy hour
      // boundary, when riders got re-routed by decideActivity but their
      // old destFloor stops were still queued in the cab.
      pruneStaleStopsAllCabs();
      stepCabs(dt, elapsedMs);
      for (const rt of runtimes.values()) stepPerson(rt, dt, elapsedMs, simTick);
    }
    render(elapsedMs);
  }

  /**
   * Snapshot the current queue pressure per shaft. Cheap: iterates persons
   * once. Used by the stress-aura overlay drawn in game-scene.
   */
  function getShaftPressure(): ShaftPressure[] {
    const byCab = new Map<string, ShaftPressure>();
    for (const cab of cabs.values()) {
      byCab.set(cab.id, {
        id: cab.id,
        shaftX: cab.shaftX,
        lowFloor: cab.lowFloor,
        highFloor: cab.highFloor,
        waiting: 0,
        byFloor: new Map(),
        cabCount: cab.slotsTotal,
      });
    }
    for (const rt of runtimes.values()) {
      if (rt.state !== "waiting") continue;
      if (rt.shaftX === null) continue;
      // A waiting person doesn't carry the cab id (it picks one when boarding),
      // but its shaftX uniquely identifies the chain that contains its floor.
      // We always credit slot 0 of each chain so the per-shaft total is
      // counted once even with multi-cab shafts (later cabs always have
      // waiting=0 in the snapshot — slot 0 is the chain's "rep").
      for (const cab of cabs.values()) {
        if (cab.shaftX !== rt.shaftX) continue;
        if (cab.slot !== 0) continue;
        if (rt.floor < cab.lowFloor || rt.floor > cab.highFloor) continue;
        const sp = byCab.get(cab.id)!;
        sp.waiting++;
        sp.byFloor.set(rt.floor, (sp.byFloor.get(rt.floor) ?? 0) + 1);
        break;
      }
    }
    return [...byCab.values()];
  }

  /**
   * Count named persons currently located *inside* each room — what the
   * player visually sees in that room cell.
   *
   * - Regular rooms: persons in `idle/spawning/walking_in` whose
   *   `currentRoomId` matches.
   * - Elevator-shaft cells: cab riders when the cab is at this floor +
   *   anyone waiting/boarding/alighting at this floor on this column. The
   *   "Belegung" of a shaft cell is therefore the live cab+queue presence
   *   the player can see — not 0 just because nobody is technically
   *   "inside the room" in the state-machine sense.
   *
   * Persons in transit elsewhere
   * (`walking_exit/walking_to_stairs/climbing_stairs/leaving/absent`) are
   * excluded — they're between rooms or off-tower.
   */
  function getRoomPopulation(): Map<string, number> {
    const out = new Map<string, number>();
    for (const rt of runtimes.values()) {
      if (rt.state !== "idle" && rt.state !== "spawning" && rt.state !== "walking_in") continue;
      const id = rt.currentRoomId;
      if (!id) continue;
      out.set(id, (out.get(id) ?? 0) + 1);
    }
    // Elevator-shaft cells: surface live cab + queue presence on the shaft
    // cell at the cab's current floor. We attribute riders to the single
    // cell at `Math.round(cab.floor)` (so a 5-cell shaft doesn't show 5×
    // riders). Waiters/boarders/alighters get added to the cell on their
    // own floor.
    for (const cab of cabs.values()) {
      const cabFloor = Math.round(cab.floor);
      if (cabFloor < cab.lowFloor || cabFloor > cab.highFloor) continue;
      const cellId = shaftCellAt(cab.shaftX, cabFloor);
      if (cellId && cab.riders.length > 0) {
        out.set(cellId, (out.get(cellId) ?? 0) + cab.riders.length);
      }
    }
    for (const rt of runtimes.values()) {
      if (
        rt.state !== "waiting" &&
        rt.state !== "boarding" &&
        rt.state !== "alighting"
      ) continue;
      if (rt.shaftX === null) continue;
      const cellId = shaftCellAt(rt.shaftX, rt.floor);
      if (!cellId) continue;
      out.set(cellId, (out.get(cellId) ?? 0) + 1);
    }
    return out;
  }

  /** Look up the elevator-shaft room.id at column x and floor f, if any. */
  function shaftCellAt(x: number, f: number): string | null {
    for (const r of opts.state.rooms) {
      if (r.kind === "elevator-shaft" && r.x === x && r.floor === f) return r.id;
    }
    return null;
  }

  /**
   * How many named persons are physically inside the tower right now.
   * Anyone not `absent` is counted — covers people in rooms, in cabs, on
   * stairs, and queued at shafts. Off-tower employees outside their work
   * window are excluded.
   */
  function getTowerHeadcount(): number {
    let n = 0;
    for (const rt of runtimes.values()) if (rt.state !== "absent") n++;
    return n;
  }

  // Initial population.
  syncRooms();

  return {
    syncRooms,
    syncPersons,
    tick,
    getShaftPressure,
    getRoomPopulation,
    getTowerHeadcount,
  };
}
