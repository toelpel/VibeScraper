import { diagnoseRoute, elevatorRoute, type ElevatorRoute } from "./elevator.js";
import type { GameState, PlacedRoom } from "./game-state.js";
import type { Person } from "./persons.js";
import type { RoomKind } from "./rooms.js";
import { synergiesAt } from "./synergies.js";
import { computeTechModifiers, happinessBonusFor } from "./tech-tree.js";
import type { Vibe } from "./vibe.js";
import { computeVibe } from "./vibe.js";
import { wishHappinessDelta, wishLabel, WISH_GLOW_TICKS } from "./wishes.js";

/**
 * Per-person happiness model.
 *
 * The score is a 0..100 integer that summarises whether this person enjoys
 * living/working in the current tower. It is recomputed every sim tick by
 * `syncPersons` and persisted on the Person record so the UI can show it
 * cheaply and the move-out logic can react to a sustained downtrend.
 *
 * Design philosophy:
 *   - Start every person at a neutral baseline (BASE = 60). A brand-new
 *     resident in an empty tower should not be miserable just because the
 *     world hasn't been built out yet — but also not euphoric.
 *   - Each factor adds or subtracts a clearly-bounded amount. The biggest
 *     swings (commute, vibe-mismatch) are intentionally larger because they
 *     are the main creative levers the player has. Pet/best-friend bonuses
 *     are small flavour bumps that never dominate.
 *   - The score is then clamped to [0..100] and rounded.
 *
 * Why these numbers (in points):
 *   - Commute: ±25. Pendelzeit is the strongest, most controllable signal in
 *     the game. A 0-min commute is a euphoric +20; a >120-min crawl is -25.
 *     This makes elevator placement matter for happiness, not just commute.
 *   - Amenity proximity: +3 per kind found within ±4 floors (max +12 if all
 *     four kinds — restaurant/shop/garden/cinema — are reachable). Smallish
 *     because we're in a single tower; even a tiny tower should feel "alive"
 *     once one amenity exists.
 *   - Vibe match: +12 / -10 / 0. A bohemian Künstler:in in a Bohemian tower
 *     gets a clear lift; a Manager:in in a Bohemian tower is mildly unhappy.
 *     Neutral towers have no effect either way.
 *   - Floor crowding: -2 per resident on the same floor beyond 4. So a quiet
 *     condo floor is fine, a packed floor of 8 residents is -8. Encourages
 *     mixing residential with other kinds.
 *   - Pet bonus: +5 (per spec).
 *   - Best-friend in tower: +8 (per spec). Off-tower friends count for 0
 *     since the buddy graph already prefers same-tower.
 *
 * The function returns both the integer score and a list of human-readable
 * reasons (in German, matching the rest of the UI) so the detail panel can
 * explain why someone is grumpy without having to re-derive the math.
 */

export interface HappinessResult {
  score: number;
  reasons: string[];
}

/** Constants — exported for tests and UI tooltips. */
export const HAPPINESS_BASE = 60;
export const HAPPINESS_MIN = 0;
export const HAPPINESS_MAX = 100;

/** Below this score, the person counts as "unhappy" for move-out purposes. */
export const UNHAPPY_THRESHOLD = 30;

/** sim-minutes per day (for "longer time" calculations). */
const SIM_MINUTES_PER_DAY = 1440;

/** After this many days of sustained unhappiness, residents may move out. */
export const UNHAPPY_GRACE_DAYS = 3;
export const UNHAPPY_GRACE_TICKS = UNHAPPY_GRACE_DAYS * SIM_MINUTES_PER_DAY;

/** Per-sync probability that a chronically-unhappy resident actually moves. */
export const MOVE_OUT_PROBABILITY = 0.5;

/** Vertical search window when looking for nearby amenities, in floors. */
const AMENITY_FLOOR_RADIUS = 4;

/** Amenity kinds that boost happiness when reachable. */
const AMENITY_KINDS: ReadonlySet<RoomKind> = new Set<RoomKind>([
  "restaurant",
  "shop",
  "rooftop-garden",
  "cinema",
]);

/** Mapping of person archetypes to the vibe they thrive in. */
const ARCHETYPE_VIBE_AFFINITY: Record<string, Vibe> = {
  // Resident archetypes
  "Architekt:in": "corporate",
  "Komponist:in": "bohemian",
  "Foundler:in": "luxe",
  "Therapeut:in": "eco",
  "Künstler:in": "bohemian",
  "Forscher:in": "corporate",
  "Rentner:in": "eco",
  "DJ": "bohemian",
  "Schreiber:in": "bohemian",
  "Aktivist:in": "eco",
  // Employee archetypes
  "Barista": "bohemian",
  "Kellner:in": "luxe",
  "Verkäufer:in": "luxe",
  "Programmer:in": "corporate",
  "Designer:in": "bohemian",
  "Manager:in": "corporate",
  "Putzkraft": "gritty",
  "Wachpersonal": "corporate",
  // Guest archetypes
  "Tourist:in": "luxe",
  "Geschäftsreisender": "corporate",
  "Konferenzgast": "corporate",
};

function clamp(value: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, value));
}

/**
 * id → room lookup, rebuilt only when the room list changes. Happiness asks
 * "which room is this?" several times per person; as a linear scan that was
 * the single hottest path of the whole sim on a 300-room tower.
 */
let roomIndex: {
  rooms: PlacedRoom[];
  length: number;
  lastId: string | undefined;
  map: Map<string, PlacedRoom>;
} | null = null;

function findRoom(rooms: PlacedRoom[], id: string | null): PlacedRoom | null {
  if (id === null) return null;
  const lastId = rooms[rooms.length - 1]?.id;
  if (
    !roomIndex ||
    roomIndex.rooms !== rooms ||
    roomIndex.length !== rooms.length ||
    roomIndex.lastId !== lastId
  ) {
    const map = new Map<string, PlacedRoom>();
    for (const r of rooms) map.set(r.id, r);
    roomIndex = { rooms, length: rooms.length, lastId, map };
  }
  return roomIndex.map.get(id) ?? null;
}

/**
 * How many people live on each floor — computed once per (tick, population)
 * instead of once per person. The per-person version made crowding
 * O(persons² × rooms): ~60 million steps per sync at 450 people.
 */
let floorCrowd: { key: string; persons: Person[]; byFloor: Map<number, number> } | null = null;

function homesPerFloor(persons: Person[], rooms: PlacedRoom[], tick: number): Map<number, number> {
  const key = `${tick}|${persons.length}|${rooms.length}`;
  if (!floorCrowd || floorCrowd.key !== key || floorCrowd.persons !== persons) {
    const byFloor = new Map<number, number>();
    for (const p of persons) {
      const home = findRoom(rooms, p.homeRoomId);
      if (home) byFloor.set(home.floor, (byFloor.get(home.floor) ?? 0) + 1);
    }
    floorCrowd = { key, persons, byFloor };
  }
  return floorCrowd.byFloor;
}

/**
 * Estimate one-way commute cost in sim-minutes for a single person, using
 * the same per-floor model that `commute.ts` uses for tower averages.
 * Returns null if the person doesn't have both a home and a workplace in
 * this tower (employees-from-outside don't suffer commute pain in our model).
 */
function commuteRouteFor(
  person: Person,
  rooms: PlacedRoom[],
  comfortBonus = 0,
): ElevatorRoute | null {
  const home = findRoom(rooms, person.homeRoomId);
  const work = findRoom(rooms, person.workRoomId);
  if (!home || !work) return null;
  return elevatorRoute(home, work, rooms, { comfortBonus });
}

/** Extra comfortable cab load from researched elevator tech. */
function cabComfortBonus(state: GameState): number {
  return computeTechModifiers(state.unlockedNodes ?? []).cabCapacityBonus;
}

/**
 * Happiness from room synergies ("Café nebenan", bass from the speakeasy
 * below …) for this person's home, or workplace if they live elsewhere.
 * The ♥ numbers in the build menu and room detail are these values.
 */
function synergyHappinessDeltaFor(person: Person, state: GameState, tick: number): number {
  const anchorId = person.homeRoomId ?? person.workRoomId;
  if (!anchorId) return 0;
  return synergiesAt(state.rooms, tick).get(anchorId)?.happiness ?? 0;
}

function commuteMinutesFor(person: Person, rooms: PlacedRoom[], comfortBonus = 0): number | null {
  const route = commuteRouteFor(person, rooms, comfortBonus);
  return route ? route.totalMinutes : null;
}

/**
 * Map a one-way commute time to a happiness delta in [-25..+20].
 *   < 10 min: +20 (effectively walking distance)
 *   < 30 min: +10
 *   < 60 min: 0
 *   < 90 min: -10
 *   < 120 min: -18
 *   else: -25
 */
function commuteDelta(minutes: number): number {
  if (minutes < 10) return 20;
  if (minutes < 30) return 10;
  if (minutes < 60) return 0;
  if (minutes < 90) return -10;
  if (minutes < 120) return -18;
  return -25;
}

/**
 * Count how many distinct amenity kinds (restaurant/shop/garden/cinema) are
 * within AMENITY_FLOOR_RADIUS floors of the person's home (or workplace, if
 * they have no home in-tower).
 */
function nearbyAmenityKinds(
  person: Person,
  rooms: PlacedRoom[],
): Set<RoomKind> {
  const anchor =
    findRoom(rooms, person.homeRoomId) ?? findRoom(rooms, person.workRoomId);
  const found = new Set<RoomKind>();
  if (!anchor) return found;
  for (const r of rooms) {
    if (!AMENITY_KINDS.has(r.kind)) continue;
    if (Math.abs(r.floor - anchor.floor) <= AMENITY_FLOOR_RADIUS) {
      found.add(r.kind);
    }
  }
  return found;
}

function amenityLabel(kind: RoomKind): string {
  switch (kind) {
    case "restaurant": return "Restaurant";
    case "shop": return "Shop";
    case "rooftop-garden": return "Dachgarten";
    case "cinema": return "Kino";
    default: return kind;
  }
}

/** -2 per resident on the same floor beyond 4, capped at -10. */
function crowdingDelta(person: Person, persons: Person[], rooms: PlacedRoom[], tick = 0): number {
  const home = findRoom(rooms, person.homeRoomId);
  if (!home) return 0;
  // Neighbours on the same floor, not counting the person themselves.
  const sameFloor = (homesPerFloor(persons, rooms, tick).get(home.floor) ?? 1) - 1;
  if (sameFloor <= 4) return 0;
  return clamp(-(sameFloor - 4) * 2, -10, 0);
}

/**
 * Tiefgaragen-Bonus: +2 Happiness pro Parking-Room im Tower, gecappt bei +6
 * (3 Garagen). Greift nur für Bewohner und Mitarbeitende, deren Heimat- oder
 * Arbeitsraum oberirdisch liegt — Gäste (Hotel) profitieren ebenfalls. Ist
 * der Tower ohne Tiefgarage, gibt's keinen Malus, nur kein Bonus.
 */
function parkingHappinessDelta(person: Person, rooms: PlacedRoom[]): number {
  let parkingCount = 0;
  for (const r of rooms) if (r.kind === "parking") parkingCount++;
  if (parkingCount === 0) return 0;
  // Wirkt für alle, die einen Bezug zum Tower haben.
  if (!person.homeRoomId && !person.workRoomId) return 0;
  return Math.min(6, parkingCount * 2);
}

/** Vibe match: +12 / -10 / 0 based on archetype affinity vs current tower vibe. */
function vibeDelta(person: Person, towerVibe: Vibe): { delta: number; matched: boolean | null } {
  if (towerVibe === "neutral") return { delta: 0, matched: null };
  const affinity = ARCHETYPE_VIBE_AFFINITY[person.archetype];
  if (!affinity) return { delta: 0, matched: null };
  if (affinity === towerVibe) return { delta: 12, matched: true };
  // Compatibility cousins — soft mismatch only.
  return { delta: -10, matched: false };
}

/**
 * Compute happiness for a single person in the given world state.
 *
 * The `tick` parameter is unused for now but kept in the signature for
 * future seasonal/time-of-day modifiers (e.g. "Winter blues for sun-loving
 * archetypes") so callers don't need to be revised later.
 */
export function computeHappiness(
  person: Person,
  state: GameState,
  tick: number,
): HappinessResult {
  const reasons: string[] = [];
  let score = HAPPINESS_BASE;

  // 1) Commute
  const commute = commuteMinutesFor(person, state.rooms, cabComfortBonus(state));
  if (commute !== null) {
    const delta = commuteDelta(commute);
    score += delta;
    if (delta >= 10) {
      reasons.push(`Kurzer Arbeitsweg (${Math.round(commute)} min)`);
    } else if (delta <= -10) {
      reasons.push(`Pendelzeit zu lang (${Math.round(commute)} min)`);
    }
  }

  // 2) Amenities nearby
  const amenityKinds = nearbyAmenityKinds(person, state.rooms);
  if (amenityKinds.size > 0) {
    const delta = amenityKinds.size * 3;
    score += delta;
    const labels = Array.from(amenityKinds).map(amenityLabel).join(", ");
    reasons.push(`Annehmlichkeiten in der Nähe (${labels})`);
  } else if (person.role !== "employee") {
    // Residents/guests with literally no nearby amenity feel a small lack.
    score -= 4;
    reasons.push("Keine Annehmlichkeiten in der Nähe");
  }

  // 3) Vibe match
  const vibeReading = computeVibe(state.rooms);
  const { delta: vDelta, matched } = vibeDelta(person, vibeReading.vibe);
  if (vDelta !== 0) {
    score += vDelta;
    if (matched === true) {
      reasons.push(`Passt zum ${capitalize(vibeReading.vibe)}-Vibe des Towers`);
    } else if (matched === false) {
      reasons.push(`Unpassend zum ${capitalize(vibeReading.vibe)}-Vibe`);
    }
  }

  // 4) Crowding
  const crowd = crowdingDelta(person, state.persons ?? [], state.rooms, tick);
  if (crowd < 0) {
    score += crowd;
    reasons.push("Etage überfüllt");
  }

  // 5) Pet bonus
  if (person.hasPet) {
    score += 5;
    reasons.push("Hat ein Haustier");
  }

  // 6) Best friend in same tower
  if (person.bestFriendId) {
    const buddy = (state.persons ?? []).find((p) => p.id === person.bestFriendId);
    if (buddy && (buddy.homeRoomId !== null || buddy.workRoomId !== null)) {
      score += 8;
      reasons.push(`Beste:r Freund:in (${buddy.name}) im Tower`);
    }
  }

  // 7) Tech-tree happiness (per-category bonus + tower-wide)
  const techDelta = techHappinessDeltaFor(person, state);
  if (techDelta !== 0) {
    score += techDelta;
    reasons.push(`Tech-Boni (+${techDelta})`);
  }

  // 8) Wish-fulfilled glow (decays after WISH_GLOW_DAYS)
  const wishDelta = wishHappinessDelta(person, tick);
  if (wishDelta > 0 && person.wish) {
    score += wishDelta;
    reasons.push(`Wunsch erfüllt: ${wishLabel(person.wish)}`);
  }

  // 8b) Tiefgaragen-Komfort
  const parkingDelta = parkingHappinessDelta(person, state.rooms);
  if (parkingDelta > 0) {
    score += parkingDelta;
    reasons.push(`Tiefgarage im Tower (+${parkingDelta})`);
  }

  // 8c) Room synergies
  const synergyDelta = synergyHappinessDeltaFor(person, state, tick);
  if (synergyDelta !== 0) {
    score += synergyDelta;
    reasons.push(synergyDelta > 0 ? `Gute Nachbarschaft (+${synergyDelta})` : `Störende Nachbarn (${synergyDelta})`);
  }

  // 9) Worklessness — a resident with no job in the tower drifts unhappy.
  // Exempts retirees (Rentner:in *enjoy* not having a job) and anyone whose
  // archetype is creatively coded as not employment-driven. Without this
  // penalty the player has no reason to build offices/cafés once condos
  // exist; with it, a fresh resident really needs a workplace.
  if (isJobSeeker(person)) {
    score -= WORKLESS_PENALTY;
    reasons.push("Sucht einen Job");
  }

  return { score: clamp(Math.round(score), HAPPINESS_MIN, HAPPINESS_MAX), reasons };
}

/**
 * Whether this person is a "job seeker" — a resident who would feel happier
 * if they had work in the tower. Retirees are exempt by archetype.
 */
function isJobSeeker(person: Person): boolean {
  if (person.role !== "resident") return false;
  if (person.workRoomId !== null) return false;
  if (WORKLESS_EXEMPT_ARCHETYPES.has(person.archetype)) return false;
  return true;
}

const WORKLESS_PENALTY = 8;

/** Archetypes that don't expect a job — retirees etc. */
const WORKLESS_EXEMPT_ARCHETYPES: ReadonlySet<string> = new Set([
  "Rentner:in",
]);

/**
 * Sum of all tech-tree happiness bonuses applicable to this person, derived
 * from the category of their home (preferred) or workplace plus any
 * tower-wide bonus. Returns 0 if no relevant tech is researched.
 */
function techHappinessDeltaFor(person: Person, state: GameState): number {
  const mods = computeTechModifiers(state.unlockedNodes ?? []);
  const anchor =
    findRoom(state.rooms, person.homeRoomId) ??
    findRoom(state.rooms, person.workRoomId);
  if (!anchor) return mods.happinessTower;
  return happinessBonusFor(mods, anchor.kind);
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Detailed per-factor breakdown. Used by the in-game happiness debug panel
 * so players can see exactly *why* a tenant scored what they scored — and
 * what the dominant lever is. Each factor names a label, the signed point
 * delta it contributed, and a category to allow icon/colour treatment in
 * the UI.
 */
export type HappinessFactorKind =
  | "base"
  | "commute"
  | "amenity"
  | "vibe"
  | "crowding"
  | "pet"
  | "friend"
  | "tech"
  | "wish"
  | "workless"
  | "parking"
  | "synergy";

export interface HappinessFactor {
  kind: HappinessFactorKind;
  label: string;
  /** Signed contribution to the score. Always finite, can be 0. */
  delta: number;
  /** Optional secondary detail, e.g. "42 min" for commute. */
  detail?: string;
}

export interface HappinessReport {
  score: number;
  factors: HappinessFactor[];
}

/**
 * Like `computeHappiness` but returns the per-factor breakdown for the UI.
 * Always includes every factor, even those at delta=0, so the panel renders
 * a complete picture (player can see which levers are *available* even when
 * not currently pulling).
 */
export function computeHappinessReport(
  person: Person,
  state: GameState,
  tick = 0,
): HappinessReport {
  const factors: HappinessFactor[] = [];
  let score = HAPPINESS_BASE;
  factors.push({ kind: "base", label: "Grundwert", delta: HAPPINESS_BASE });

  // 1) Commute
  const commuteRoute = commuteRouteFor(person, state.rooms, cabComfortBonus(state));
  if (commuteRoute !== null) {
    const minutes = commuteRoute.totalMinutes;
    const delta = commuteDelta(minutes);
    score += delta;
    factors.push({
      kind: "commute",
      label: "Pendelzeit",
      delta,
      detail: `${Math.round(minutes)} min · ${diagnoseRoute(commuteRoute)}`,
    });
  } else {
    factors.push({
      kind: "commute",
      label: "Pendelzeit",
      delta: 0,
      detail: "Kein Arbeitsplatz im Tower",
    });
  }

  // 2) Amenities
  const amenityKinds = nearbyAmenityKinds(person, state.rooms);
  if (amenityKinds.size > 0) {
    const delta = amenityKinds.size * 3;
    score += delta;
    factors.push({
      kind: "amenity",
      label: "Annehmlichkeiten",
      delta,
      detail: Array.from(amenityKinds).map(amenityLabel).join(", "),
    });
  } else if (person.role !== "employee") {
    score -= 4;
    factors.push({
      kind: "amenity",
      label: "Annehmlichkeiten",
      delta: -4,
      detail: "Keine Restaurants/Shops/Garten/Kino in Reichweite",
    });
  } else {
    factors.push({ kind: "amenity", label: "Annehmlichkeiten", delta: 0 });
  }

  // 3) Vibe
  const vibeReading = computeVibe(state.rooms);
  const { delta: vDelta, matched } = vibeDelta(person, vibeReading.vibe);
  score += vDelta;
  factors.push({
    kind: "vibe",
    label: "Tower-Vibe",
    delta: vDelta,
    detail:
      vibeReading.vibe === "neutral"
        ? "Tower hat noch keinen klaren Vibe"
        : matched === true
          ? `${capitalize(vibeReading.vibe)} passt`
          : matched === false
            ? `${capitalize(vibeReading.vibe)} kollidiert mit ${person.archetype}`
            : `Vibe ${capitalize(vibeReading.vibe)} ist neutral für ${person.archetype}`,
  });

  // 4) Crowding
  const crowd = crowdingDelta(person, state.persons ?? [], state.rooms, tick);
  score += crowd;
  factors.push({
    kind: "crowding",
    label: "Etagen-Auslastung",
    delta: crowd,
    detail: crowd < 0 ? "Etage überfüllt" : "Komfortabel",
  });

  // 5) Pet
  if (person.hasPet) {
    score += 5;
    factors.push({ kind: "pet", label: "Haustier", delta: 5 });
  }

  // 6) Best friend
  if (person.bestFriendId) {
    const buddy = (state.persons ?? []).find((p) => p.id === person.bestFriendId);
    if (buddy && (buddy.homeRoomId !== null || buddy.workRoomId !== null)) {
      score += 8;
      factors.push({
        kind: "friend",
        label: "Beste:r Freund:in im Tower",
        delta: 8,
        detail: buddy.name,
      });
    } else {
      factors.push({
        kind: "friend",
        label: "Beste:r Freund:in",
        delta: 0,
        detail: "Lebt nicht im Tower",
      });
    }
  }

  // 6b) Room synergies
  const synergyDelta = synergyHappinessDeltaFor(person, state, tick);
  score += synergyDelta;
  factors.push({
    kind: "synergy",
    label: "Nachbarschaft",
    delta: synergyDelta,
    detail:
      synergyDelta > 0
        ? "Synergien am Raum"
        : synergyDelta < 0
          ? "Störende Nachbarn"
          : "Keine Synergie am Raum",
  });

  // 7) Tech-tree
  const techDelta = techHappinessDeltaFor(person, state);
  score += techDelta;
  if (techDelta !== 0 || (state.unlockedNodes?.length ?? 0) > 0) {
    factors.push({
      kind: "tech",
      label: "Tech-Boni",
      delta: techDelta,
      detail:
        techDelta > 0 ? "Forschung wirkt" : "Keine wirksame Forschung",
    });
  }

  // 7c) Tiefgarage
  const parkingDelta2 = parkingHappinessDelta(person, state.rooms);
  if (parkingDelta2 > 0) {
    score += parkingDelta2;
    const count = state.rooms.filter((r) => r.kind === "parking").length;
    factors.push({
      kind: "parking",
      label: "Tiefgarage",
      delta: parkingDelta2,
      detail: `${count}× im Tower`,
    });
  }

  // 7b) Worklessness penalty (residents who'd benefit from a job)
  if (isJobSeeker(person)) {
    score -= WORKLESS_PENALTY;
    factors.push({
      kind: "workless",
      label: "Arbeitslos",
      delta: -WORKLESS_PENALTY,
      detail: `Sucht einen Job für ${person.archetype}`,
    });
  }

  // 8) Wish — show always so the player can see *which* unfulfilled wish
  // would lift this person if granted.
  if (person.wish) {
    const w = person.wish;
    if (w.satisfiedTick === null) {
      factors.push({
        kind: "wish",
        label: "Wunsch offen",
        delta: 0,
        detail: `Wünscht sich ${wishLabel(w)}`,
      });
    } else {
      const wishDelta = wishHappinessDelta(person, tick);
      score += wishDelta;
      if (wishDelta > 0) {
        const daysLeft = Math.max(
          0,
          Math.ceil((WISH_GLOW_TICKS - (tick - w.satisfiedTick)) / 1440),
        );
        factors.push({
          kind: "wish",
          label: "Wunsch erfüllt",
          delta: wishDelta,
          detail: `${wishLabel(w)} (${daysLeft}d Glow)`,
        });
      } else {
        // Glow has expired but the wish is on record — show as flavour only.
        factors.push({
          kind: "wish",
          label: "Wunsch erfüllt",
          delta: 0,
          detail: `${wishLabel(w)} · Glow vorbei`,
        });
      }
    }
  }

  return {
    score: clamp(Math.round(score), HAPPINESS_MIN, HAPPINESS_MAX),
    factors,
  };
}

/**
 * Mean happiness of every Person whose home or workplace is this room.
 * Returns null if no Person is associated with the room (then the UI can
 * render a neutral / dimmed tint instead of misleading "green-because-empty").
 */
export function roomMeanHappiness(
  room: PlacedRoom,
  persons: readonly Person[],
): number | null {
  let sum = 0;
  let count = 0;
  for (const p of persons) {
    if (p.homeRoomId !== room.id && p.workRoomId !== room.id) continue;
    if (typeof p.happiness !== "number") continue;
    sum += p.happiness;
    count++;
  }
  if (count === 0) return null;
  return sum / count;
}

/**
 * Pick the dominant negative reason from a happiness result — used to
 * label move-out events with something the player can act on.
 */
export function pickMoveOutReason(result: HappinessResult): string {
  for (const r of result.reasons) {
    if (r.startsWith("Pendelzeit")) return "Pendelzeit zu lang";
    if (r.startsWith("Unpassend")) return "Vibe passt nicht";
    if (r.startsWith("Etage")) return "Etage zu voll";
    if (r.startsWith("Sucht einen Job")) return "Keinen Job gefunden";
    if (r.startsWith("Keine Annehmlichkeiten")) return "Zu wenige Annehmlichkeiten";
  }
  return "Unzufrieden";
}
