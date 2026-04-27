import type { GameState, PlacedRoom } from "./game-state.js";
import {
  computeHappiness,
  pickMoveOutReason,
  MOVE_OUT_PROBABILITY,
  UNHAPPY_GRACE_TICKS,
  UNHAPPY_THRESHOLD,
} from "./happiness.js";
import type { RoomKind } from "./rooms.js";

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
];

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
];

/** Average residents (people) per residence room. */
function residentsPerRoom(kind: RoomKind): { min: number; max: number } {
  if (kind === "condo") return { min: 1, max: 3 };
  if (kind === "hotel") return { min: 1, max: 2 };
  return { min: 0, max: 0 };
}

/** Rough employee count per workplace room kind. */
function employeesPerRoom(kind: RoomKind): { min: number; max: number } {
  switch (kind) {
    case "office": return { min: 2, max: 5 };
    case "coworking": return { min: 3, max: 6 };
    case "shop": return { min: 1, max: 3 };
    case "restaurant": return { min: 2, max: 5 };
    case "data-center": return { min: 1, max: 2 };
    case "housekeeping": return { min: 1, max: 2 };
    case "security": return { min: 1, max: 2 };
    case "cinema": return { min: 2, max: 4 };
    case "party-hall": return { min: 2, max: 4 };
    default: return { min: 0, max: 0 };
  }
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
    kind: "moveIn" | "moveOut" | "checkIn" | "checkOut";
    person: Person;
    /** Human-readable reason — populated for unhappiness-driven moveOuts. */
    reason?: string;
  }>;
}

const GUEST_STAY_DAYS_MIN = 1;
const GUEST_STAY_DAYS_MAX = 4;

export function syncPersons(state: GameState, tick: number): SyncPersonsResult {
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

  // Spawn residents/guests for existing residence rooms that don't yet have
  // their full population.
  let nextIdSeq = pickNextIdSeq(survivors);
  for (const r of state.rooms) {
    const cap = residentsPerRoom(r.kind);
    if (cap.max === 0) continue;
    const have = (byHomeOf(survivors, r.id)).filter((p) => p.role === "resident" || p.role === "guest").length;
    const seedRng = mulberry32(hashStr(r.id) ^ state.seed ^ 0xa1b2c3);
    // Deterministic target population per room from seed.
    const target = cap.min + Math.floor(seedRng() * (cap.max - cap.min + 1));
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
        hasPet: role === "resident" && rng() < 0.22,
        color: a.color,
        bestFriendId: null,
      };
      survivors.push(person);
      events.push({ kind: role === "guest" ? "checkIn" : "moveIn", person });
    }
  }

  // Spawn employees for workplaces. Tries to assign existing residents first
  // (so a resident gets a job in the same building when possible), then
  // spawns "off-tower" employees if needed.
  for (const r of state.rooms) {
    if (!WORKPLACE_KINDS.includes(r.kind)) continue;
    const cap = employeesPerRoom(r.kind);
    if (cap.max === 0) continue;
    const have = byWorkOf(survivors, r.id).length;
    const seedRng = mulberry32(hashStr(r.id) ^ state.seed ^ 0xc3d4e5);
    const target = cap.min + Math.floor(seedRng() * (cap.max - cap.min + 1));
    if (have >= target) continue;
    for (let i = have; i < target; i++) {
      // Try to find an unemployed resident first.
      const candidate = survivors.find(
        (p) => p.role === "resident" && p.workRoomId === null,
      );
      if (candidate) {
        candidate.workRoomId = r.id;
        continue;
      }
      // Spawn off-tower employee
      const personSeed = (hashStr(r.id) ^ state.seed ^ (i * 0x85ebca6b) ^ (tick + 1)) >>> 0;
      const rng = mulberry32(personSeed);
      const a = pickArchetype(rng, "employee");
      const stage = pickLifeStage(rng, "employee");
      const person: Person = {
        id: `p${nextIdSeq++}`,
        name: pickName(rng),
        archetype: a.label,
        homeRoomId: null,
        workRoomId: r.id,
        role: "employee",
        lifeStage: stage,
        arrivedTick: tick,
        leavesTick: null,
        hasPet: false,
        color: a.color,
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
