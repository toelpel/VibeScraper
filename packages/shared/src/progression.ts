import type { PlacedRoom } from "./game-state.js";
import type { Person } from "./persons.js";
import type { RoomKind } from "./rooms.js";
import { totalOccupancy } from "./tenants.js";
import type { TowerStars } from "./game-state.js";

/**
 * Star-progression gates. Each tier requires a cumulative set of conditions.
 * The gates are cumulative: to reach 3★ you must still satisfy 2★.
 *
 * Conditions blend "visible" metrics (total people in tower) with content
 * checks (must have built X kind). This keeps progression legible to players
 * without demanding perfect inspection of the economy.
 */
export interface StarGate {
  stars: TowerStars;
  peopleMin: number;
  requiresKinds: RoomKind[];
  label: string;
  blurb: string;
}

export const STAR_GATES: StarGate[] = [
  {
    stars: 2,
    peopleMin: 60,
    requiresKinds: ["office", "condo"],
    label: "Zweiter Stern",
    blurb: "Gewerbe & Wohnen nebeneinander — dein Tower ist auf der Karte.",
  },
  {
    stars: 3,
    peopleMin: 180,
    requiresKinds: ["hotel", "restaurant"],
    label: "Dritter Stern",
    blurb: "Gäste bleiben zum Essen. Lokalpresse wird aufmerksam.",
  },
  {
    stars: 4,
    peopleMin: 400,
    requiresKinds: ["cinema", "party-hall"],
    label: "Vierter Stern",
    blurb: "Ein Entertainment-Hub. Die Linie 3 steuert deine Metro direkt an.",
  },
  {
    stars: 5,
    peopleMin: 800,
    requiresKinds: ["cathedral"],
    label: "Fünfter Stern",
    blurb: "Eine Kathedrale im Himmel. Dein Vertikal-Imperium steht.",
  },
];

export interface ProgressionCheck {
  /** Current star tier after this check. */
  stars: TowerStars;
  /** Star upgrade that just happened this check, if any. */
  newUpgrade: StarGate | null;
}

function hasKinds(rooms: PlacedRoom[], kinds: RoomKind[]): boolean {
  const present = new Set(rooms.map((r) => r.kind));
  return kinds.every((k) => present.has(k));
}

/**
 * Pass in current state; receive the correct star tier and any upgrade event
 * that just happened relative to the previous tier. Caller persists newStars.
 */
export function evaluateProgression(
  previousStars: TowerStars,
  rooms: PlacedRoom[],
  tick: number,
  persons?: Person[],
): ProgressionCheck {
  const people = totalOccupancy(rooms, tick, previousStars, persons).people;
  let target: TowerStars = 1;
  let newlyUnlocked: StarGate | null = null;
  for (const gate of STAR_GATES) {
    // Cumulative: a tier only counts while every tier below it holds, so a
    // hotel-and-restaurant tower without a single office cannot skip 2★.
    if (people < gate.peopleMin || !hasKinds(rooms, gate.requiresKinds)) break;
    target = gate.stars;
    if (previousStars < gate.stars) newlyUnlocked = gate;
  }
  return { stars: target, newUpgrade: newlyUnlocked };
}
