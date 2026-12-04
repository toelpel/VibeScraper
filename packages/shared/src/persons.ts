import { VACATED_COOLDOWN_TICKS, type GameState, type PlacedRoom } from "./game-state.js";
import {
  computeHappiness,
  pickMoveOutReason,
  MOVE_OUT_PROBABILITY,
  UNHAPPY_GRACE_TICKS,
  UNHAPPY_THRESHOLD,
} from "./happiness.js";
import type { RoomKind } from "./rooms.js";
import { computeTechModifiers } from "./tech-tree.js";
import { generateWish, isWishSatisfied } from "./wishes.js";

/**
 * The Person model — every long-term inhabitant of the tower is a real entity
 * with a name, a home, a workplace and a relationship graph. This replaces
 * the older "anonymous occupancy fill" model where rooms just had a number
 * of dots in them.
 *
 * Visitors who pop in for a single restaurant meal stay anonymous and don't
 * become Person records — that would explode population without adding much.
 */

export type PersonRole =
  | "resident"   // owns/rents a Condo
  | "guest"      // checked into a Hotel for a few days
  | "employee";  // works in an office/shop/etc — may live elsewhere off-tower

export type LifeStage = "young" | "adult" | "senior";

export interface Person {
  id: string;
  /** Display name (e.g. "Mara K."). */
  name: string;
  /** Short label (e.g. "Architect", "Retiree"). Drives flavor + activity hint. */
  archetype: string;
  /** Where this person lives in this tower (or null if employee from outside). */
  homeRoomId: string | null;
  /** Where they work in this tower (null if retired / off-tower / hotel guest). */
  workRoomId: string | null;
  role: PersonRole;
  lifeStage: LifeStage;
  /** Tick when this person first appeared in the tower. */
  arrivedTick: number;
  /** For hotel guests: tick when they check out. */
  leavesTick: number | null;
  /** True if this person owns a pet that should accompany them visually. */
  hasPet: boolean;
  /** Color hint for the avatar's clothes (RGB hex). */
  color: number;
  /** Index into the tower's Person array for stable "buddy" relationships. */
  bestFriendId: string | null;
  /**
   * Cached happiness score in [0..100], recomputed on every `syncPersons`.
   * Optional so older saves migrate transparently.
   */
  happiness?: number;
  /**
   * Tick at which this person first dropped below `UNHAPPY_THRESHOLD`. Reset
   * to null whenever happiness recovers. Drives the move-out grace period.
   */
  unhappySinceTick?: number | null;
  /**
   * A single open wish this person carries — typically "I wish there was a
   * yoga-studio in this tower". Generated at spawn time from their archetype
   * and the current tower roster. Stays unsatisfied until the player actually
   * builds the missing room (or the wish becomes obsolete).
   *
   * Optional so older saves migrate transparently. New residents always get
   * a wish if there's an unbuilt amenity that would fit them.
   */
  wish?: Wish | null;
}

/**
 * A single open wish a Person carries. Today only "amenity" wishes exist
 * (= "I want this room kind built"); the type is open-ended so future kinds
 * (e.g. "shorter-commute", "pet-allowed") can be added without breaking the
 * shape.
 */
export interface Wish {
  kind: "amenity";
  /** RoomKind the person would love to see in the tower. */
  amenityKind: RoomKind;
  /** Sim-tick when the wish first surfaced. */
  createdTick: number;
  /** Sim-tick when the wish was satisfied (room of this kind exists), or null. */
  satisfiedTick: number | null;
}

const FIRST_NAMES = [
  "Mara", "Jonas", "Lina", "Theo", "Noa", "Elias", "Yara", "Finn",
  "Aiko", "Ravi", "Sofia", "Luca", "Zoe", "Amir", "Helene", "Oskar",
  "Nora", "Mateo", "Anouk", "Kai", "Leni", "Liam", "Mila", "Rafael",
  "Beatrice", "Vicente", "Ida", "Kenzo", "Chiara", "Bastian",
  "Ella", "Henri", "Suri", "Otto", "Marlene", "Felix", "Ines", "Hugo",
  "Romy", "Akira", "Paula", "Janne", "Lotte", "Tom", "Selma", "Alva",
  "Hanna", "Niko", "Esther", "Mio", "Fiona", "Aslan", "Greta", "Yuki",
];

const LAST_INITIALS = [
  "A", "B", "C", "E", "F", "G", "H", "K", "L", "M", "N", "P", "R", "S", "T", "V", "W", "Z",
];

const RESIDENT_ARCHETYPES = [
  { label: "Architekt:in", colors: [0x6fa8d6, 0x4a78a8] },
  { label: "Komponist:in", colors: [0xb877c8, 0x8a4ea0] },
  { label: "Foundler:in", colors: [0xf5c451, 0xb88e30] },
  { label: "Therapeut:in", colors: [0x9de6a8, 0x6ab880] },
  { label: "Künstler:in", colors: [0xff9d6a, 0xd06a40] },
  { label: "Forscher:in", colors: [0xa0c0ff, 0x6088c0] },
  { label: "Rentner:in", colors: [0xb89878, 0x8a6850] },
  { label: "DJ", colors: [0xff9ad6, 0xc060a0] },
  { label: "Schreiber:in", colors: [0xf0d480, 0xa88c40] },
  { label: "Aktivist:in", colors: [0x9de6a8, 0x60a070] },
];

const EMPLOYEE_ARCHETYPES = [
  { label: "Barista", colors: [0xff9d6a, 0xc06a40] },
  { label: "Kellner:in", colors: [0xffd097, 0xc09060] },
  { label: "Verkäufer:in", colors: [0xf0d480, 0xb09850] },
  { label: "Programmer:in", colors: [0x7fb6f0, 0x4878b0] },
  { label: "Designer:in", colors: [0xc4a8ff, 0x8c6ad0] },
  { label: "Manager:in", colors: [0x7d88c8, 0x4a5898] },
  { label: "Putzkraft", colors: [0x9ee0d4, 0x6aa898] },
  { label: "Wachpersonal", colors: [0xa0a8c0, 0x707898] },
  // Specialised roles for the newer room kinds — keeps a Cafe staffed by an
  // actual Barista instead of "any random off-tower employee".
  { label: "Bibliothekar:in", colors: [0xc8a878, 0x8a6850] },
  { label: "Kurator:in", colors: [0xa6c8e8, 0x6088b0] },
  { label: "Trainer:in", colors: [0x9ee0d4, 0x5aa0a8] },
];

/**
 * Archetype label → color palette. Built once at module load from the resident
 * + employee + wedding pools so we can spawn an off-tower employee with *any*
 * archetype label (resident or employee) and still pick a sensible tint.
 *
 * This is what makes "Künstler:in works in your art-gallery" possible — the
 * Künstler:in label comes from RESIDENT_ARCHETYPES, but if no resident is
 * around we still need to spawn one off-tower with the right colors.
 */
const ARCHETYPE_PALETTE: Record<string, { colors: number[] }> = (() => {
  const out: Record<string, { colors: number[] }> = {};
  for (const a of RESIDENT_ARCHETYPES) out[a.label] = { colors: a.colors };
  for (const a of EMPLOYEE_ARCHETYPES) out[a.label] = { colors: a.colors };
  return out;
})();

const GUEST_ARCHETYPES = [
  { label: "Tourist:in", colors: [0xffd097, 0xc09060] },
  { label: "Geschäftsreisender", colors: [0x7d88c8, 0x4a5898] },
  { label: "Konferenzgast", colors: [0xa0c0ff, 0x6088c0] },
];

/**
 * Special archetype pool used only for wedding ceremonies. Exposed via
 * `spawnWeddingGuests` so the game store can deterministically create
 * exactly N ceremonial guests when a wedding starts. They use the `guest`
 * role (so syncPersons auto-checks them out at `leavesTick`) but live in
 * the cathedral, not in a hotel.
 */
const WEDDING_GUEST_ARCHETYPES = [
  { label: "Brautpaar", colors: [0xfff0d4, 0xf5c451] },
  { label: "Trauzeuge", colors: [0xe8d4ff, 0x9d7ad6] },
  { label: "Trauzeugin", colors: [0xf5b6d4, 0xc878a8] },
  { label: "Hochzeitsgast", colors: [0xa0d8e8, 0xffd097] },
  { label: "Hochzeitsgast", colors: [0xffd097, 0xa0e8c8] },
];

/** RoomKinds where employees work. */
const WORKPLACE_KINDS: RoomKind[] = [
  "office",
  "coworking",
  "shop",
  "restaurant",
  "data-center",
  "housekeeping",
  "security",
  "cinema",
  "party-hall",
  "cafe",
  "clinic",
  "library",
  "gym",
  "rooftop-bar",
  "yoga-studio",
  "podcast-studio",
  "art-gallery",
  // Untergrund-Workplaces
  "storage",
  "workshop",
  "laundry",
  "speakeasy",
  "wine-cellar",
];

/**
 * Maps a workplace RoomKind → archetype labels that are qualified to work
 * there. Used both when matching unemployed residents to open positions and
 * when spawning off-tower employees for unfilled positions.
 *
 * The list mixes resident archetypes (Künstler:in, Therapeut:in, ...) and
 * employee archetypes (Barista, Kellner:in, ...) — anyone whose profession
 * realistically fits. A resident only takes a job that matches their
 * archetype: a Komponist:in won't quietly accept an office job; they wait
 * for a podcast-studio or stay creatively unemployed.
 *
 * Order is preference-rough: earlier entries are picked slightly more often
 * when multiple fit (the off-tower spawner uses uniform RNG, but a more
 * targeted picker could weight by index).
 */
const WORKPLACE_FITS: Partial<Record<RoomKind, string[]>> = {
  office: ["Programmer:in", "Designer:in", "Manager:in", "Architekt:in", "Schreiber:in", "Aktivist:in", "Foundler:in"],
  coworking: ["Programmer:in", "Designer:in", "Architekt:in", "Foundler:in", "Schreiber:in", "Aktivist:in", "Manager:in"],
  "data-center": ["Programmer:in", "Forscher:in"],
  shop: ["Verkäufer:in"],
  restaurant: ["Kellner:in", "Barista"],
  cafe: ["Barista", "Kellner:in"],
  "rooftop-bar": ["Kellner:in", "Barista"],
  housekeeping: ["Putzkraft"],
  security: ["Wachpersonal"],
  cinema: ["Manager:in", "Künstler:in"],
  "party-hall": ["DJ", "Manager:in", "Kellner:in"],
  "podcast-studio": ["Komponist:in", "Programmer:in", "Designer:in"],
  "art-gallery": ["Kurator:in", "Künstler:in"],
  "yoga-studio": ["Therapeut:in", "Trainer:in"],
  clinic: ["Therapeut:in", "Forscher:in"],
  library: ["Bibliothekar:in", "Schreiber:in"],
  gym: ["Trainer:in", "Therapeut:in"],
  // Untergrund-Workplaces
  storage: ["Verkäufer:in"],
  workshop: ["Programmer:in", "Wachpersonal"],
  laundry: ["Putzkraft"],
  speakeasy: ["Barista", "Kellner:in", "DJ"],
  "wine-cellar": ["Kellner:in", "Barista"],
};

/**
 * Static residents (long-term inhabitants) per residence room. Exposed as a
 * readonly map so the build menu and room-detail can show the exact same
 * numbers the spawner uses — no more "this office has 4, that one has 2"
 * surprises. Keys not present here = 0 residents.
 */
export const ROOM_RESIDENTS: Readonly<Partial<Record<RoomKind, number>>> = {
  condo: 2,
  hotel: 2,
};

/**
 * Static employee count per workplace room kind. Same rationale as
 * `ROOM_RESIDENTS` — a Büro always has 3 employees, a Café always 2, etc.
 * Keys not present here = 0 employees.
 */
export const ROOM_EMPLOYEES: Readonly<Partial<Record<RoomKind, number>>> = {
  office: 3,
  coworking: 4,
  shop: 2,
  restaurant: 3,
  "data-center": 2,
  housekeeping: 2,
  security: 2,
  cinema: 2,
  "party-hall": 2,
  cafe: 2,
  "rooftop-bar": 2,
  "podcast-studio": 2,
  "art-gallery": 2,
  "yoga-studio": 2,
  clinic: 2,
  library: 2,
  gym: 2,
  // Untergrund: kleine Belegschaften, Werkstatt + Lager + Speakeasy haben
  // 2-3 Mitarbeitende, andere eher unbemannt.
  storage: 2,
  workshop: 2,
  laundry: 2,
  speakeasy: 3,
  "wine-cellar": 1,
};

/** Share of new residents that bring a pet, before tech. */
export const BASE_PET_RATE = 0.22;

function residentsPerRoom(kind: RoomKind): number {
  return ROOM_RESIDENTS[kind] ?? 0;
}

function employeesPerRoom(kind: RoomKind): number {
  return ROOM_EMPLOYEES[kind] ?? 0;
}

function mulberry32(seed: number): () => number {
  let a = seed | 0 || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pickName(rng: () => number): string {
  const first = FIRST_NAMES[Math.floor(rng() * FIRST_NAMES.length)]!;
  const initial = LAST_INITIALS[Math.floor(rng() * LAST_INITIALS.length)]!;
  return `${first} ${initial}.`;
}

function pickLifeStage(rng: () => number, role: PersonRole): LifeStage {
  if (role === "guest") return "adult";
  const r = rng();
  if (role === "resident") {
    if (r < 0.18) return "young";
    if (r < 0.78) return "adult";
    return "senior";
  }
  // employee
  if (r < 0.12) return "young";
  if (r < 0.85) return "adult";
  return "senior";
}

function pickArchetype(rng: () => number, role: PersonRole): {
  label: string;
  color: number;
} {
  const pool =
    role === "resident" ? RESIDENT_ARCHETYPES :
    role === "guest" ? GUEST_ARCHETYPES :
    EMPLOYEE_ARCHETYPES;
  const a = pool[Math.floor(rng() * pool.length)]!;
  const c = a.colors[Math.floor(rng() * a.colors.length)]!;
  return { label: a.label, color: c };
}

/**
 * Sync the persons list with the current rooms: spawn residents for new
 * Condos/Hotels, employees for new workplaces, retire persons whose room was
 * demolished. Hotel guests check out after `guestStayDays * 1440` ticks.
 *
 * Returns: { persons, events } — events are short strings ready for the
 * news ticker (e.g. "Mara K. ist eingezogen").
 */
export interface SyncPersonsResult {
  persons: Person[];
  events: Array<{
    kind: "moveIn" | "moveOut" | "checkIn" | "checkOut" | "wishGranted";
    person: Person;
    /** Human-readable reason — populated for unhappiness-driven moveOuts. */
    reason?: string;
  }>;
}

const GUEST_STAY_DAYS_MIN = 1;
const GUEST_STAY_DAYS_MAX = 4;

/**
 * Probability per sync that an unfilled workplace slot actually attracts an
 * off-tower employee. Below 1 means workplaces can have *real* open positions
 * for one or two sim-hours before being filled — giving the player a window
 * to attract a fitting resident (who would take the job first), and making
 * the "Sucht Mitarbeiter:in" indicator on the room actually mean something.
 *
 * 0.6 → mean time-to-fill = 1/p ≈ 1.7 syncs (1.7 sim-hours). Long enough to
 * be visible, short enough that a brand-new tower isn't perpetually empty.
 */
const OFF_TOWER_SPAWN_RATE = 0.6;

/**
 * Occupancy per room for the rent model: residents/guests over the room's
 * resident target, or staff over its staffing target. Rooms that neither
 * house nor employ anyone are absent (= they always earn full rent).
 */
export function computeRoomFill(state: GameState): Map<string, number> {
  const homes = new Map<string, number>();
  const jobs = new Map<string, number>();
  for (const p of state.persons ?? []) {
    if (p.homeRoomId && (p.role === "resident" || p.role === "guest")) {
      homes.set(p.homeRoomId, (homes.get(p.homeRoomId) ?? 0) + 1);
    }
    if (p.workRoomId) jobs.set(p.workRoomId, (jobs.get(p.workRoomId) ?? 0) + 1);
  }
  const fill = new Map<string, number>();
  for (const room of state.rooms) {
    const res = residentsPerRoom(room.kind);
    if (res > 0) {
      fill.set(room.id, Math.min(1, (homes.get(room.id) ?? 0) / res));
      continue;
    }
    const emp = employeesPerRoom(room.kind);
    if (emp > 0) fill.set(room.id, Math.min(1, (jobs.get(room.id) ?? 0) / emp));
  }
  return fill;
}

export interface SyncPersonsOptions {
  /**
   * Roll the move-out dice for chronically unhappy residents. Only the
   * hourly sync should: placing or demolishing a room also triggers a sync,
   * and every extra roll was another hidden 50% chance to lose a tenant.
   */
  rollMoveOuts?: boolean;
}

export function syncPersons(
  state: GameState,
  tick: number,
  options: SyncPersonsOptions = {},
): SyncPersonsResult {
  const rollMoveOuts = options.rollMoveOuts ?? true;
  const petRate = Math.min(0.9, BASE_PET_RATE * computeTechModifiers(state.unlockedNodes ?? []).petRateMul);
  const existing = state.persons ?? [];
  const byHome = new Map<string, Person[]>();
  const byWork = new Map<string, Person[]>();
  for (const p of existing) {
    if (p.homeRoomId) {
      const a = byHome.get(p.homeRoomId) ?? [];
      a.push(p);
      byHome.set(p.homeRoomId, a);
    }
    if (p.workRoomId) {
      const a = byWork.get(p.workRoomId) ?? [];
      a.push(p);
      byWork.set(p.workRoomId, a);
    }
  }
  const liveRoomIds = new Set(state.rooms.map((r) => r.id));
  const events: SyncPersonsResult["events"] = [];

  // Drop persons whose home or workplace no longer exists. Pure home loss
  // turns an employee into "off-tower" if they still have a workplace, and
  // retires a resident outright.
  const survivors: Person[] = [];
  for (const p of existing) {
    const homeGone = p.homeRoomId !== null && !liveRoomIds.has(p.homeRoomId);
    const workGone = p.workRoomId !== null && !liveRoomIds.has(p.workRoomId);
    if (homeGone) {
      // Resident lost home → moves out. Employee lost home → off-tower (still works).
      if (p.role === "resident" || p.role === "guest") {
        events.push({ kind: p.role === "guest" ? "checkOut" : "moveOut", person: p });
        continue;
      }
      p.homeRoomId = null;
    }
    if (workGone) {
      p.workRoomId = null;
    }
    if (p.role === "guest" && p.leavesTick !== null && tick >= p.leavesTick) {
      events.push({ kind: "checkOut", person: p });
      continue;
    }
    survivors.push(p);
  }

  // Cooldown bookkeeping: expire entries past VACATED_COOLDOWN_TICKS, and
  // drop entries for rooms that no longer exist (player demolished it).
  // Mutates state.vacatedRoomCooldowns in place — the store treats it as
  // reactive Pinia state.
  const cooldowns = (state.vacatedRoomCooldowns ??= {});
  const liveRoomIdSet = new Set(state.rooms.map((r) => r.id));
  for (const roomId of Object.keys(cooldowns)) {
    const since = cooldowns[roomId]!;
    if (!liveRoomIdSet.has(roomId) || tick - since >= VACATED_COOLDOWN_TICKS) {
      delete cooldowns[roomId];
    }
  }

  // Spawn residents/guests for existing residence rooms that don't yet have
  // their full population — but skip any room whose cooldown is still active
  // (a chronically-unhappy resident moved out recently and the slot must
  // stay empty for a while as a real cost to the player).
  let nextIdSeq = pickNextIdSeq(survivors);
  for (const r of state.rooms) {
    const target = residentsPerRoom(r.kind);
    if (target === 0) continue;
    if (cooldowns[r.id] !== undefined) continue; // slot held empty
    const have = (byHomeOf(survivors, r.id)).filter((p) => p.role === "resident" || p.role === "guest").length;
    if (have >= target) continue;
    for (let i = have; i < target; i++) {
      const personSeed = (hashStr(r.id) ^ state.seed ^ (i * 0x9e3779b1) ^ tick) >>> 0;
      const rng = mulberry32(personSeed);
      const role: PersonRole = r.kind === "hotel" ? "guest" : "resident";
      const a = pickArchetype(rng, role);
      const stage = pickLifeStage(rng, role);
      const stayDays =
        role === "guest"
          ? GUEST_STAY_DAYS_MIN +
            Math.floor(rng() * (GUEST_STAY_DAYS_MAX - GUEST_STAY_DAYS_MIN + 1))
          : 0;
      const person: Person = {
        id: `p${nextIdSeq++}`,
        name: pickName(rng),
        archetype: a.label,
        homeRoomId: r.id,
        workRoomId: null,
        role,
        lifeStage: stage,
        arrivedTick: tick,
        leavesTick: role === "guest" ? tick + stayDays * 1440 : null,
        hasPet: role === "resident" && rng() < petRate,
        color: a.color,
        bestFriendId: null,
        wish: null,
      };
      // Residents get a wish (60% chance) tied to their archetype and the
      // current room roster. Guests don't — their stay is too short to care.
      if (role === "resident" && rng() < 0.7) {
        person.wish = generateWish(person, state, tick, rng);
      }
      survivors.push(person);
      events.push({ kind: role === "guest" ? "checkIn" : "moveIn", person });
    }
  }

  // Local-hire swap pass — runs *before* the spawn loop so a fitting unemployed
  // resident always wins out over an off-tower employee at the same workplace.
  // Without this, the off-tower fallback that filled the slot first would keep
  // the position locked, leaving newly-arrived residents permanently jobless
  // (and grumpy via the worklessness penalty). Concretely: if a Programmer:in
  // moves into a fresh condo while the office is already staffed by an off-
  // tower Designer:in, the resident takes the seat and the off-tower employee
  // exits the tower silently (no toast — their tenure was always provisional).
  const removedEmployeeIds = new Set<string>();
  for (const r of state.rooms) {
    if (!WORKPLACE_KINDS.includes(r.kind)) continue;
    const fits = WORKPLACE_FITS[r.kind] ?? [];
    if (fits.length === 0) continue;
    const offTowerHere = survivors.filter(
      (p) =>
        p.workRoomId === r.id &&
        p.role === "employee" &&
        p.homeRoomId === null &&
        !removedEmployeeIds.has(p.id),
    );
    for (const employee of offTowerHere) {
      const newHire = survivors.find(
        (p) =>
          p.role === "resident" &&
          p.workRoomId === null &&
          fits.includes(p.archetype),
      );
      if (!newHire) break; // no more local candidates
      newHire.workRoomId = r.id;
      removedEmployeeIds.add(employee.id);
    }
  }
  if (removedEmployeeIds.size > 0) {
    for (let idx = survivors.length - 1; idx >= 0; idx--) {
      if (removedEmployeeIds.has(survivors[idx]!.id)) survivors.splice(idx, 1);
    }
  }

  // Spawn employees for workplaces. Two-stage match:
  //  1. Hire an unemployed resident *whose archetype fits* this workplace
  //     (a Programmer:in for an office, a Barista for a café, ...). This
  //     keeps the labels honest — we don't draft a Komponist:in into a desk
  //     job just because the seat is empty.
  //  2. If no fitting resident is available, spawn an off-tower employee
  //     drawing from the same per-workplace fitting pool. The pool mixes
  //     resident-style archetypes (Künstler:in, Therapeut:in) and employee-
  //     style ones (Barista, Bibliothekar:in) — whoever realistically does
  //     the job in real life.
  for (const r of state.rooms) {
    if (!WORKPLACE_KINDS.includes(r.kind)) continue;
    const target = employeesPerRoom(r.kind);
    if (target === 0) continue;
    const have = byWorkOf(survivors, r.id).length;
    if (have >= target) continue;
    const fits = WORKPLACE_FITS[r.kind] ?? [];
    for (let i = have; i < target; i++) {
      // Hire a fitting unemployed resident if one exists.
      const candidate = survivors.find(
        (p) =>
          p.role === "resident" &&
          p.workRoomId === null &&
          fits.includes(p.archetype),
      );
      if (candidate) {
        candidate.workRoomId = r.id;
        continue;
      }
      // No fitting resident → maybe spawn off-tower. Probabilistic so the
      // position can stay open for a sim-hour or two before a recruit shows
      // up — gives the player time to add condos / lure a fitting resident,
      // who will get the job first on the next sync (residents are checked
      // before off-tower fallback). Average fill time at p=0.6 is ≈ 1.7 syncs.
      const slotSeed = (hashStr(r.id) ^ state.seed ^ (i * 0x85ebca6b) ^ (tick + 1)) >>> 0;
      const slotRng = mulberry32(slotSeed);
      if (slotRng() >= OFF_TOWER_SPAWN_RATE) {
        // Slot stays open this sync — the next sync will roll again.
        continue;
      }
      const personSeed = (slotSeed ^ 0x517cc1b7) >>> 0;
      const rng = mulberry32(personSeed);
      let label: string;
      let color: number;
      if (fits.length > 0) {
        label = fits[Math.floor(rng() * fits.length)] ?? fits[0]!;
        const palette = ARCHETYPE_PALETTE[label]?.colors ?? [0x888888];
        color = palette[Math.floor(rng() * palette.length)] ?? 0x888888;
      } else {
        // Defensive fallback for a workplace kind without an explicit fits
        // list (shouldn't normally happen — every WORKPLACE_KIND has fits).
        const a = pickArchetype(rng, "employee");
        label = a.label;
        color = a.color;
      }
      const stage = pickLifeStage(rng, "employee");
      const person: Person = {
        id: `p${nextIdSeq++}`,
        name: pickName(rng),
        archetype: label,
        homeRoomId: null,
        workRoomId: r.id,
        role: "employee",
        lifeStage: stage,
        arrivedTick: tick,
        leavesTick: null,
        hasPet: false,
        color,
        bestFriendId: null,
      };
      survivors.push(person);
      events.push({ kind: "moveIn", person });
    }
  }

  // Form a single "best friend" pairing for newly arrived residents who
  // don't have one — keeps the graph sparse but human.
  for (const p of survivors) {
    if (p.bestFriendId) continue;
    if (p.role === "guest") continue;
    const seed = (hashStr(p.id) ^ state.seed) >>> 0;
    const rng = mulberry32(seed);
    if (rng() > 0.6) continue;
    const candidates = survivors.filter(
      (o) =>
        o.id !== p.id &&
        o.role !== "guest" &&
        (o.bestFriendId === null || o.bestFriendId === p.id),
    );
    if (candidates.length === 0) continue;
    const buddy = candidates[Math.floor(rng() * candidates.length)]!;
    p.bestFriendId = buddy.id;
    if (!buddy.bestFriendId) buddy.bestFriendId = p.id;
  }

  // Wish satisfaction sweep — for every resident with an open wish, check if
  // the wished-for room kind now exists in the tower. If so, stamp the wish
  // satisfied and emit a `wishGranted` toast. The happiness boost itself is
  // applied as a factor inside computeHappiness (further down), so it shows
  // up in the same recompute pass.
  for (const p of survivors) {
    if (!p.wish || p.wish.satisfiedTick !== null) continue;
    if (isWishSatisfied(p.wish, state)) {
      p.wish.satisfiedTick = tick;
      events.push({ kind: "wishGranted", person: p });
    }
  }

  // Recompute happiness for every survivor against the (now fully populated)
  // state. We feed a temporary state object so that crowding/best-friend
  // lookups see the current survivor list rather than the pre-sync one.
  const evalState: GameState = { ...state, persons: survivors };
  const finalSurvivors: Person[] = [];
  for (const p of survivors) {
    const result = computeHappiness(p, evalState, tick);
    p.happiness = result.score;

    // Track sustained unhappiness so we can trigger move-outs later.
    if (p.role === "resident") {
      if (result.score < UNHAPPY_THRESHOLD) {
        if (p.unhappySinceTick === null || p.unhappySinceTick === undefined) {
          p.unhappySinceTick = tick;
        }
      } else {
        p.unhappySinceTick = null;
      }

      // Move-out check: chronically unhappy residents may pack up.
      const since = p.unhappySinceTick;
      if (
        rollMoveOuts &&
        since !== null &&
        since !== undefined &&
        tick - since >= UNHAPPY_GRACE_TICKS
      ) {
        // Deterministic per-(person, tick) draw so saves replay identically.
        const seed = (hashStr(p.id) ^ state.seed ^ (tick * 0x9e3779b1)) >>> 0;
        const rng = mulberry32(seed);
        if (rng() < MOVE_OUT_PROBABILITY) {
          events.push({
            kind: "moveOut",
            person: p,
            reason: pickMoveOutReason(result),
          });
          // Lock the slot empty for VACATED_COOLDOWN_TICKS — the player
          // doesn't get an instant replacement; they lose this rent until
          // the cooldown expires (or they fix the underlying happiness
          // problem and the new tenant is happier).
          if (p.homeRoomId) cooldowns[p.homeRoomId] = tick;
          continue; // drop this person from the tower
        }
      }
    }
    finalSurvivors.push(p);
  }

  return { persons: finalSurvivors, events };
}

function pickNextIdSeq(persons: Person[]): number {
  let max = 0;
  for (const p of persons) {
    const m = /^p(\d+)$/.exec(p.id);
    if (m) {
      const n = Number(m[1]);
      if (n > max) max = n;
    }
  }
  return max + 1;
}

function byHomeOf(persons: Person[], roomId: string): Person[] {
  return persons.filter((p) => p.homeRoomId === roomId);
}

function byWorkOf(persons: Person[], roomId: string): Person[] {
  return persons.filter((p) => p.workRoomId === roomId);
}

/**
 * Select up to N persons currently associated with a given room (either as
 * their home or workplace). Used by the room-detail panel.
 */
export function personsForRoom(persons: Person[], roomId: string): Person[] {
  const out: Person[] = [];
  for (const p of persons) {
    if (p.homeRoomId === roomId || p.workRoomId === roomId) out.push(p);
  }
  return out;
}

export function totalResidents(persons: Person[]): number {
  return persons.filter((p) => p.role === "resident").length;
}
export function totalGuests(persons: Person[]): number {
  return persons.filter((p) => p.role === "guest").length;
}
export function totalEmployees(persons: Person[]): number {
  return persons.filter((p) => p.role === "employee").length;
}

/**
 * Vacancy state for a single room. Used by RoomDetail and the in-canvas
 * room-overlay layer to surface where the player has empty apartments
 * (cooldown after move-out) or unstaffed workplaces (spawn-rate gap).
 *
 * `kind` distinguishes the slot category so the UI can pick the right
 * label/icon ("💤 leer" vs "🪧 sucht Mitarbeiter:in").
 */
export interface RoomVacancyInfo {
  kind: "residence" | "workplace" | "none";
  /** Target slots from the deterministic per-room seed (e.g. 3 for a 3-bed condo). */
  target: number;
  /** Currently occupied slots. */
  current: number;
  /** Open slots = target - current. 0 means the room is fully filled. */
  open: number;
  /** Sim-ticks remaining on a move-out cooldown (only set for residences). */
  cooldownTicksLeft: number;
}

/**
 * Per-room target for residence slots — pure lookup of the static map. Kept as
 * a thin helper so that the UI vacancy logic and the spawner share the same
 * source of truth and can grow back into a more dynamic model later if needed.
 */
function residenceTarget(room: PlacedRoom): number {
  return residentsPerRoom(room.kind);
}

function workplaceTarget(room: PlacedRoom): number {
  return employeesPerRoom(room.kind);
}

/**
 * Compute the vacancy state of a single room. Returns `kind: "none"` for
 * rooms that aren't residences or workplaces (lobbies, elevators, ...).
 */
export function roomVacancy(
  room: PlacedRoom,
  state: GameState,
): RoomVacancyInfo {
  const persons = state.persons ?? [];
  const cooldowns = state.vacatedRoomCooldowns ?? {};
  // Residence?
  if (residentsPerRoom(room.kind) > 0) {
    const target = residenceTarget(room);
    const current = persons.filter(
      (p) =>
        p.homeRoomId === room.id &&
        (p.role === "resident" || p.role === "guest"),
    ).length;
    const cooldownTick = cooldowns[room.id];
    const cooldownTicksLeft =
      cooldownTick !== undefined
        ? Math.max(0, VACATED_COOLDOWN_TICKS - (state.tick - cooldownTick))
        : 0;
    return {
      kind: "residence",
      target,
      current,
      open: Math.max(0, target - current),
      cooldownTicksLeft,
    };
  }
  // Workplace?
  if (employeesPerRoom(room.kind) > 0) {
    const target = workplaceTarget(room);
    // Anyone with workRoomId at this room is a worker here — including
    // residents who got hired locally. Filtering by `role === "employee"`
    // would miss them and falsely show every locally-staffed workplace as
    // "looking for staff" forever.
    const current = persons.filter((p) => p.workRoomId === room.id).length;
    return {
      kind: "workplace",
      target,
      current,
      open: Math.max(0, target - current),
      cooldownTicksLeft: 0,
    };
  }
  return { kind: "none", target: 0, current: 0, open: 0, cooldownTicksLeft: 0 };
}

/**
 * Create a deterministic batch of ceremonial wedding guests, anchored to the
 * cathedral. They carry the `guest` role so existing `syncPersons` logic can
 * check them out at `leavesTick`, but their homeRoomId points to the cathedral
 * itself rather than a hotel. The first guest is always the Brautpaar so the
 * UI can highlight them. Returns the list and a fresh next-id seed for the
 * caller to splice into state.
 */
export function spawnWeddingGuests(args: {
  existing: Person[];
  cathedralId: string;
  count: number;
  seed: number;
  startTick: number;
  leavesTick: number;
}): Person[] {
  const out: Person[] = [];
  let nextIdSeq = pickNextIdSeq(args.existing);
  for (let i = 0; i < args.count; i++) {
    const personSeed = (args.seed ^ (i * 0x9e3779b1) ^ 0xb1e55ed) >>> 0;
    const rng = mulberry32(personSeed);
    // Slot 0 = Brautpaar; slot 1 = Trauzeuge; slot 2 = Trauzeugin; rest = Gäste.
    const archetypeIdx = Math.min(i, 3 + Math.floor(rng() * 2));
    const a = WEDDING_GUEST_ARCHETYPES[archetypeIdx]
      ?? WEDDING_GUEST_ARCHETYPES[WEDDING_GUEST_ARCHETYPES.length - 1]!;
    const c = a.colors[Math.floor(rng() * a.colors.length)]!;
    out.push({
      id: `p${nextIdSeq++}`,
      name: pickName(rng),
      archetype: a.label,
      homeRoomId: args.cathedralId,
      workRoomId: null,
      role: "guest",
      lifeStage: "adult",
      arrivedTick: args.startTick,
      leavesTick: args.leavesTick,
      hasPet: false,
      color: c,
      bestFriendId: null,
      happiness: 95,
    });
  }
  return out;
}
