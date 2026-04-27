/**
 * Per-room visual variation helpers.
 *
 * Every placed room renders with a deterministic "look" derived from its id.
 * Same id → same look forever (so saves/loads are visually stable). Different
 * ids of the same kind → subtly different beds, lamps, plants, etc.
 *
 * All variants are pure functions over a small seeded PRNG. Costs at most
 * a handful of extra Graphics ops per room — the heavy lifting is still in
 * `room-renderer.ts`.
 */

/**
 * Tiny xorshift32 PRNG. Stateful but cheap; we always re-seed per-room from
 * the room id so output is fully deterministic regardless of call order.
 */
export class Rng {
  private state: number;
  constructor(seed: number) {
    // Avoid the zero-state degenerate cycle.
    this.state = (seed | 0) === 0 ? 0x9e3779b9 : seed | 0;
  }
  /** Next float in [0, 1). */
  next(): number {
    let x = this.state;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.state = x | 0;
    return ((x >>> 0) % 0xffffff) / 0xffffff;
  }
  /** Inclusive integer in [min, max]. */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }
  /** Random pick from a list. */
  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.next() * items.length)]!;
  }
  /** True with probability p. */
  chance(p: number): boolean {
    return this.next() < p;
  }
}

/**
 * Hash an arbitrary room id (string or number) into a 32-bit integer seed.
 * FNV-1a-ish mix — we don't need cryptographic quality, just good spread so
 * neighbours don't accidentally pick identical variants.
 */
export function seedFromId(id: string | number): number {
  const s = typeof id === "string" ? id : String(id);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // Final avalanche so short ids still spread.
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h | 0;
}

/* ----------------------------- palettes ------------------------------- */

/** Hotel bedside lamp shades — warm, peach, rose. */
export const HOTEL_LAMP_COLORS: readonly number[] = [
  0xffd79a, // warm yellow
  0xffc59a, // peach
  0xffb0c4, // soft rose
  0xfff1a8, // lemon
];

/** Hotel curtain colors. */
export const HOTEL_CURTAIN_COLORS: readonly number[] = [
  0x7a3a3a, // burgundy
  0x3a4a7a, // navy
  0x4a6a4a, // forest
  0x8a6a3a, // mustard
  0x5a3a5a, // plum
];

/** Condo couch colors. */
export const CONDO_COUCH_COLORS: readonly number[] = [
  0x40384a, // graphite
  0x6a4a3a, // cognac
  0x3a5a6a, // teal
  0x5a3a4a, // wine
  0x4a4a3a, // olive
];

/** Condo curtain colors (paired with couch but independent enough to vary). */
export const CONDO_CURTAIN_COLORS: readonly number[] = [
  0x8a6a4a, // tan
  0x4a6a8a, // dusty blue
  0x6a4a6a, // mauve
  0x3a4a3a, // forest
];

/** Restaurant tablecloth motifs: [base, accent or 0 for plain, isStriped]. */
export interface TableclothStyle {
  base: number;
  accent: number; // 0 → plain
  striped: boolean;
}
export const TABLECLOTH_STYLES: readonly TableclothStyle[] = [
  { base: 0xe8e8e8, accent: 0xd84a4a, striped: true }, // red-white check
  { base: 0xf0e8d8, accent: 0x3a5a8a, striped: true }, // blue-cream
  { base: 0xfff5e0, accent: 0, striped: false }, // ivory plain
  { base: 0x2a2a30, accent: 0, striped: false }, // bistro black
  { base: 0xf0d8c8, accent: 0x6a3a3a, striped: true }, // terracotta
];

/** Shop awning stripe palettes. */
export interface AwningPalette {
  a: number;
  b: number;
}
export const AWNING_PALETTES: readonly AwningPalette[] = [
  { a: 0xe8615a, b: 0xf5f0e8 }, // classic red-cream
  { a: 0x3a7ad8, b: 0xf5c451 }, // blue-gold
  { a: 0x4aa86a, b: 0xfff5e0 }, // green-cream
  { a: 0x9a4ac8, b: 0xffb0d8 }, // purple-pink
  { a: 0x2a2a30, b: 0xf5c451 }, // black-gold
  { a: 0xd87a3a, b: 0x3a3a4a }, // orange-charcoal
];

/** Shop window display item palettes (small product blocks). */
export const SHOP_DISPLAY_PALETTES: readonly (readonly number[])[] = [
  [0xff7a4a, 0xffd07a, 0xfff5e0], // bakery
  [0x4a8aff, 0x9aceff, 0xfff5e0], // electronics
  [0xff5a8a, 0xffaad8, 0xffe0f0], // fashion
  [0x6ac84a, 0xa8e88a, 0xfff5e0], // grocer
  [0xc89a4a, 0x8a6a3a, 0x4a3a2a], // bookshop
];

/** Garden plant palettes. */
export interface GardenPalette {
  stem: number;
  leaf: number;
  flower: number; // 0 → no flowers
}
export const GARDEN_PALETTES: readonly GardenPalette[] = [
  { stem: 0x3a8a4a, leaf: 0x5aa86a, flower: 0 }, // pure green
  { stem: 0x4a8a3a, leaf: 0x6ac84a, flower: 0xff5a5a }, // green + red blooms
  { stem: 0x5a7a4a, leaf: 0x8aa86a, flower: 0xb088ff }, // lavender
  { stem: 0x3a6a3a, leaf: 0x4a8a4a, flower: 0xffd07a }, // sunflowers
  { stem: 0x4a7a5a, leaf: 0x6aa884, flower: 0 }, // topiary
];

/** Office monitor "app" colors — pixel hint at code editor / chart / chat / IDE. */
export const OFFICE_APP_PALETTES: readonly (readonly number[])[] = [
  [0x1a3a2a, 0x4ac86a, 0xfff5e0], // terminal: dark + green text + cursor
  [0x2a2a4a, 0x6aa8ff, 0xff7a4a], // IDE: dark + blue + orange accent
  [0xfff5e0, 0xd84a4a, 0x6aa8ff], // chart: white + red + blue lines
  [0x1a1e30, 0xf5c451, 0xffaad8], // dashboard: gold + pink
  [0xfff5e0, 0x2a2a30, 0x3a7ad8], // doc: paper + ink + link blue
];

/** Bookshelf book spine palettes (per-book color drawn from these). */
export const BOOK_SPINE_PALETTES: readonly number[] = [
  0x8a3a3a, 0x3a5a8a, 0x4a7a3a, 0xc89a4a, 0x6a4a7a, 0x2a4a4a, 0xa85a3a, 0xb89878,
];

/** Lobby flag colors — the little banner above the concierge desk. */
export const LOBBY_FLAG_COLORS: readonly number[] = [
  0xd84a4a, // crimson
  0x3a7ad8, // royal blue
  0x4aa86a, // emerald
  0xc89a4a, // gold
  0x9a4ac8, // amethyst
];

/** Data-center LED row palettes (one row per palette member). */
export const DATACENTER_LED_PALETTES: readonly number[] = [
  0x6aa8ff, // status blue
  0x9de6a8, // health green
  0xffd07a, // warning amber
  0xff7a8a, // alert red
  0xb088ff, // diagnostic violet
];

/** Gym brand stripe colors. */
export const GYM_BRAND_COLORS: readonly number[] = [
  0xff6a8a, 0x6aa8ff, 0x9de6a8, 0xf5c451, 0xff8a3a,
];
