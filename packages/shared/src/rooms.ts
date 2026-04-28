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
  | "art-gallery";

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
}

export const ROOM_SPECS: Readonly<Record<RoomKind, RoomSpec>> = {
  lobby: { kind: "lobby", width: 1, height: 1, cost: 0, minStars: 1 },
  office: { kind: "office", width: 2, height: 1, cost: 100_000, minStars: 1 },
  condo: { kind: "condo", width: 2, height: 1, cost: 200_000, minStars: 1 },
  stairs: { kind: "stairs", width: 1, height: 1, cost: 10_000, minStars: 1 },
  "elevator-shaft": { kind: "elevator-shaft", width: 1, height: 1, cost: 50_000, minStars: 1 },
  restaurant: { kind: "restaurant", width: 3, height: 1, cost: 300_000, minStars: 2 },
  shop: { kind: "shop", width: 2, height: 1, cost: 150_000, minStars: 2 },
  housekeeping: { kind: "housekeeping", width: 1, height: 1, cost: 50_000, minStars: 2 },
  security: { kind: "security", width: 1, height: 1, cost: 75_000, minStars: 2 },
  hotel: { kind: "hotel", width: 1, height: 1, cost: 100_000, minStars: 3 },
  cinema: { kind: "cinema", width: 5, height: 2, cost: 2_000_000, minStars: 4 },
  "party-hall": { kind: "party-hall", width: 5, height: 2, cost: 2_500_000, minStars: 4 },
  metro: { kind: "metro", width: 6, height: 1, cost: 5_000_000, minStars: 4 },
  cathedral: { kind: "cathedral", width: 6, height: 2, cost: 10_000_000, minStars: 5 },
  "rooftop-garden": {
    kind: "rooftop-garden",
    width: 3,
    height: 1,
    cost: 400_000,
    minStars: 2,
  },
  coworking: {
    kind: "coworking",
    width: 3,
    height: 1,
    cost: 350_000,
    minStars: 2,
  },
  "data-center": {
    kind: "data-center",
    width: 2,
    height: 1,
    cost: 800_000,
    minStars: 3,
  },
  "ev-charger": {
    kind: "ev-charger",
    width: 1,
    height: 1,
    cost: 120_000,
    minStars: 2,
  },
  warehouse: {
    kind: "warehouse",
    width: 3,
    height: 1,
    cost: 220_000,
    minStars: 2,
  },
  gym: {
    kind: "gym",
    width: 3,
    height: 1,
    cost: 450_000,
    minStars: 3,
  },
  cafe: {
    kind: "cafe",
    width: 2,
    height: 1,
    cost: 180_000,
    minStars: 1,
  },
  library: {
    kind: "library",
    width: 3,
    height: 1,
    cost: 380_000,
    minStars: 3,
  },
  clinic: {
    kind: "clinic",
    width: 2,
    height: 1,
    cost: 320_000,
    minStars: 3,
  },
  "rooftop-bar": {
    kind: "rooftop-bar",
    width: 3,
    height: 1,
    cost: 750_000,
    minStars: 3,
  },
  "yoga-studio": {
    kind: "yoga-studio",
    width: 3,
    height: 1,
    cost: 280_000,
    minStars: 2,
  },
  "podcast-studio": {
    kind: "podcast-studio",
    width: 2,
    height: 1,
    cost: 300_000,
    minStars: 2,
  },
  "art-gallery": {
    kind: "art-gallery",
    width: 3,
    height: 1,
    cost: 480_000,
    minStars: 3,
  },
} as const;
