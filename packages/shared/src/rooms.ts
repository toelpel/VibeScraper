import { EXCAVATION_COST_PER_FLOOR, GROUND_FLOOR } from "./constants.js";

export type RoomKind =
  | "lobby"
  | "office"
  | "condo"
  | "hotel"
  | "restaurant"
  | "shop"
  | "housekeeping"
  | "security"
  | "cinema"
  | "party-hall"
  | "metro"
  | "cathedral"
  | "stairs"
  | "elevator-shaft"
  | "rooftop-garden"
  | "coworking"
  | "data-center"
  | "ev-charger"
  | "warehouse"
  | "gym"
  | "cafe"
  | "library"
  | "clinic"
  | "rooftop-bar"
  | "yoga-studio"
  | "podcast-studio"
  | "art-gallery"
  // Underground (Phase 4) — only buildable at floor < 0.
  | "parking"
  | "storage"
  | "boiler-room"
  | "workshop"
  | "laundry"
  | "speakeasy"
  | "wine-cellar";

export interface RoomSpec {
  kind: RoomKind;
  /** Width in grid cells. */
  width: number;
  /** Height in floors. */
  height: number;
  /** Build cost in $. */
  cost: number;
  /** Minimum tower star rating required to unlock. */
  minStars: 1 | 2 | 3 | 4 | 5;
  /** Only buildable on floor < 0 (Untergrund-only rooms). */
  requiresUnderground?: boolean;
  /** Only buildable on floor >= 0 (above-ground only — most rooms). */
  forbidsUnderground?: boolean;
  /** Only one instance allowed per tower. */
  singleton?: boolean;
}

export const ROOM_SPECS: Readonly<Record<RoomKind, RoomSpec>> = {
  lobby: { kind: "lobby", width: 1, height: 1, cost: 0, minStars: 1, forbidsUnderground: true },
  office: { kind: "office", width: 2, height: 1, cost: 100_000, minStars: 1, forbidsUnderground: true },
  condo: { kind: "condo", width: 2, height: 1, cost: 200_000, minStars: 1, forbidsUnderground: true },
  stairs: { kind: "stairs", width: 1, height: 1, cost: 10_000, minStars: 1 },
  "elevator-shaft": { kind: "elevator-shaft", width: 1, height: 1, cost: 50_000, minStars: 1 },
  restaurant: { kind: "restaurant", width: 3, height: 1, cost: 300_000, minStars: 2, forbidsUnderground: true },
  shop: { kind: "shop", width: 2, height: 1, cost: 150_000, minStars: 2, forbidsUnderground: true },
  housekeeping: { kind: "housekeeping", width: 1, height: 1, cost: 50_000, minStars: 2 },
  security: { kind: "security", width: 1, height: 1, cost: 75_000, minStars: 2 },
  hotel: { kind: "hotel", width: 1, height: 1, cost: 100_000, minStars: 3, forbidsUnderground: true },
  cinema: { kind: "cinema", width: 5, height: 2, cost: 2_000_000, minStars: 4, forbidsUnderground: true },
  "party-hall": { kind: "party-hall", width: 5, height: 2, cost: 2_500_000, minStars: 4, forbidsUnderground: true },
  metro: { kind: "metro", width: 6, height: 1, cost: 5_000_000, minStars: 4, forbidsUnderground: true },
  cathedral: { kind: "cathedral", width: 6, height: 2, cost: 10_000_000, minStars: 5, forbidsUnderground: true },
  "rooftop-garden": {
    kind: "rooftop-garden",
    width: 3,
    height: 1,
    cost: 400_000,
    minStars: 2,
    forbidsUnderground: true,
  },
  coworking: {
    kind: "coworking",
    width: 3,
    height: 1,
    cost: 350_000,
    minStars: 2,
    forbidsUnderground: true,
  },
  "data-center": {
    kind: "data-center",
    width: 2,
    height: 1,
    cost: 800_000,
    minStars: 3,
    // Datacenter darf auch unten — passt thematisch (Kühlung effizienter).
  },
  "ev-charger": {
    kind: "ev-charger",
    width: 1,
    height: 1,
    cost: 120_000,
    minStars: 2,
    // EV-Charger passt sowohl in Tiefgarage als auch oberirdisch.
  },
  warehouse: {
    kind: "warehouse",
    width: 3,
    height: 1,
    cost: 220_000,
    minStars: 2,
    forbidsUnderground: true,
  },
  gym: {
    kind: "gym",
    width: 3,
    height: 1,
    cost: 450_000,
    minStars: 3,
    forbidsUnderground: true,
  },
  cafe: {
    kind: "cafe",
    width: 2,
    height: 1,
    cost: 180_000,
    minStars: 1,
    forbidsUnderground: true,
  },
  library: {
    kind: "library",
    width: 3,
    height: 1,
    cost: 380_000,
    minStars: 3,
    forbidsUnderground: true,
  },
  clinic: {
    kind: "clinic",
    width: 2,
    height: 1,
    cost: 320_000,
    minStars: 3,
    forbidsUnderground: true,
  },
  "rooftop-bar": {
    kind: "rooftop-bar",
    width: 3,
    height: 1,
    cost: 750_000,
    minStars: 3,
    forbidsUnderground: true,
  },
  "yoga-studio": {
    kind: "yoga-studio",
    width: 3,
    height: 1,
    cost: 280_000,
    minStars: 2,
    forbidsUnderground: true,
  },
  "podcast-studio": {
    kind: "podcast-studio",
    width: 2,
    height: 1,
    cost: 300_000,
    minStars: 2,
    forbidsUnderground: true,
  },
  "art-gallery": {
    kind: "art-gallery",
    width: 3,
    height: 1,
    cost: 480_000,
    minStars: 3,
    forbidsUnderground: true,
  },

  // ─────────────────── UNTERGRUND ───────────────────
  parking: {
    kind: "parking",
    width: 4,
    height: 1,
    cost: 80_000,
    minStars: 1,
    requiresUnderground: true,
  },
  storage: {
    kind: "storage",
    width: 2,
    height: 1,
    cost: 80_000,
    minStars: 1,
    requiresUnderground: true,
  },
  "boiler-room": {
    kind: "boiler-room",
    width: 2,
    height: 1,
    cost: 150_000,
    minStars: 1,
    requiresUnderground: true,
    singleton: true,
  },
  workshop: {
    kind: "workshop",
    width: 2,
    height: 1,
    cost: 200_000,
    minStars: 1,
    requiresUnderground: true,
  },
  laundry: {
    kind: "laundry",
    width: 2,
    height: 1,
    cost: 180_000,
    minStars: 1,
    requiresUnderground: true,
  },
  speakeasy: {
    kind: "speakeasy",
    width: 3,
    height: 1,
    cost: 400_000,
    minStars: 1,
    requiresUnderground: true,
  },
  "wine-cellar": {
    kind: "wine-cellar",
    width: 2,
    height: 1,
    cost: 250_000,
    minStars: 1,
    requiresUnderground: true,
  },
} as const;

/**
 * Excavation cost multiplier for a given floor. Above ground = 1.0;
 * each floor below ground adds {@link EXCAVATION_COST_PER_FLOOR}.
 *
 * @param floor — target floor (negative for underground)
 * @returns multiplier ≥ 1.0
 */
export function excavationMultiplier(floor: number): number {
  if (floor >= GROUND_FLOOR) return 1;
  return 1 + EXCAVATION_COST_PER_FLOOR * Math.abs(floor);
}

/**
 * True if a room of {@link kind} is allowed at {@link floor}. Combines
 * `requiresUnderground` / `forbidsUnderground` with the implicit MIN/MAX
 * floor bounds. Singleton-rooms are checked separately by the build store
 * (which has access to `state.rooms`).
 */
export function isLegalFloor(kind: RoomKind, floor: number): boolean {
  const spec = ROOM_SPECS[kind];
  if (spec.requiresUnderground && floor >= GROUND_FLOOR) return false;
  if (spec.forbidsUnderground && floor < GROUND_FLOOR) return false;
  return true;
}

/**
 * Structural support. A room stands on the street (floor 0), or on rooms
 * that cover every one of its cells on the floor below; underground it
 * hangs directly under the street (floor -1) or under rooms covering every
 * cell on the floor above. Without this rule offices could float in mid-air
 * beside a one-cell lobby — legal, but it never looked like a building.
 *
 * Only *placement* is checked. Demolishing a room below is allowed and
 * leaves an overhang: we do not want a click to be refused because of what
 * stands on top, and there is no collapse mechanic.
 *
 * @param ignoreId the room being relocated — it cannot support itself.
 */
export function hasSupport(
  rooms: readonly { id: string; kind: RoomKind; floor: number; x: number }[],
  kind: RoomKind,
  floor: number,
  x: number,
  ignoreId?: string | null,
): boolean {
  if (floor === GROUND_FLOOR || floor === GROUND_FLOOR - 1) return true;
  const spec = ROOM_SPECS[kind];
  // The floor that carries this one: below when above ground, above when under it.
  const carrier = floor > 0 ? floor - 1 : floor + spec.height;
  const covered = new Array<boolean>(spec.width).fill(false);
  for (const r of rooms) {
    if (r.id === ignoreId) continue;
    const s = ROOM_SPECS[r.kind];
    if (carrier < r.floor || carrier >= r.floor + s.height) continue;
    for (let cx = Math.max(x, r.x); cx < Math.min(x + spec.width, r.x + s.width); cx++) {
      covered[cx - x] = true;
    }
  }
  return covered.every(Boolean);
}
