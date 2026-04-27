import type { TowerStars } from "./game-state.js";

export type RivalVibe = "corporate" | "luxe" | "eco" | "gritty" | "bohemian";

export interface RivalTower {
  id: string;
  name: string;
  vibe: RivalVibe;
  /** Normalized 0..1 progress along the tower's growth curve. */
  growth: number;
  /** Visual height in floors (derived from growth + age). */
  floors: number;
  /** Visual width in pixels for the rendered silhouette. */
  width: number;
  /** Horizontal anchor in [0..1] across the screen for parallax placement. */
  anchorX: number;
  /** Tint color as 0xRRGGBB for category accent (window-light hue). */
  tint: number;
  /** Body silhouette color. */
  body: number;
  /** Stagger so rivals don't all glow in lockstep. */
  windowSeed: number;
}

const RIVAL_NAMES: Array<{ name: string; vibe: RivalVibe }> = [
  { name: "Helix Corp", vibe: "corporate" },
  { name: "Verde Plaza", vibe: "eco" },
  { name: "Cinq Étoiles", vibe: "luxe" },
  { name: "The Foundry", vibe: "gritty" },
  { name: "Atelier Rouge", vibe: "bohemian" },
  { name: "Northwind Tower", vibe: "corporate" },
  { name: "Solstice One", vibe: "eco" },
];

const VIBE_TINT: Record<RivalVibe, { tint: number; body: number }> = {
  corporate: { tint: 0x6fa8d6, body: 0x0e1428 },
  luxe: { tint: 0xf5c451, body: 0x1a1428 },
  eco: { tint: 0x9de6a8, body: 0x0e1a18 },
  gritty: { tint: 0xc88a5a, body: 0x140e0a },
  bohemian: { tint: 0xe09acc, body: 0x180e22 },
};

function seededRand(seed: number): () => number {
  let s = seed | 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1_000_000) / 1_000_000;
  };
}

/**
 * Derive the current set of rival towers purely from (seed, tick, playerStars).
 * No persistence required — every call with the same inputs returns the same
 * silhouettes, so the camera can pan freely and rivals stay coherent.
 *
 * Rivals start small at tick 0 and grow with a soft logarithmic curve. They
 * gently respond to the player's star tier so the skyline feels coupled to
 * the player's progress without becoming a competitive treadmill.
 */
export function getRivals(seed: number, tick: number, playerStars: TowerStars): RivalTower[] {
  const rand = seededRand(seed ^ 0xa1b2c3);
  // 4 rivals always present — feels like a real city without crowding the screen.
  const count = 4;
  const result: RivalTower[] = [];
  // Distribute anchors across the screen with a small jitter, biased away from center
  // so they don't sit behind the player tower at default camera.
  const anchorBase = [0.08, 0.32, 0.66, 0.92];
  // Pick a unique seeded subset of rival templates so no two rivals share a name.
  const pool = [...RIVAL_NAMES];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  for (let i = 0; i < count; i++) {
    const tpl = pool[i % pool.length]!;
    const palette = VIBE_TINT[tpl.vibe];
    // Each rival has its own growth offset so they don't all start growing together.
    const startTickOffset = Math.floor(rand() * 600);
    const effectiveAge = Math.max(0, tick - startTickOffset);
    // Logistic-ish growth curve normalized 0..1 over ~3 in-game days (4320 ticks).
    const k = 0.0012;
    const midpoint = 1500 + i * 250;
    const x = (effectiveAge - midpoint) * k;
    const growth = 1 / (1 + Math.exp(-x));
    // Floors: rivals scale 12..58 with growth, modulated by playerStars (rivals
    // grow taller as the player progresses so they feel "kept up").
    const ceilingByStars = 28 + playerStars * 6;
    const floors = Math.round(12 + growth * ceilingByStars);
    const width = 50 + i * 12 + Math.round(rand() * 30);
    result.push({
      id: `rival-${i}`,
      name: tpl.name,
      vibe: tpl.vibe,
      growth,
      floors,
      width,
      anchorX: anchorBase[i]!,
      tint: palette.tint,
      body: palette.body,
      windowSeed: Math.floor(rand() * 1_000_000),
    });
  }
  return result;
}

export function rivalLabel(vibe: RivalVibe): string {
  switch (vibe) {
    case "corporate":
      return "Konzern";
    case "luxe":
      return "Luxus";
    case "eco":
      return "Öko";
    case "gritty":
      return "Industrie";
    case "bohemian":
      return "Boheme";
  }
}
