import type { PlacedRoom } from "./game-state.js";
import type { TowerStars } from "./game-state.js";

/**
 * World events are short-lived, atmospheric happenings that flavor the run
 * without permanently changing numbers. They're deterministic per-tick so
 * saves replay identically. Each event has a lifetime in sim-minutes and
 * optionally nudges income / occupancy via multipliers consumed elsewhere.
 */
export type EventKind =
  | "blackout"
  | "vip-visit"
  | "storm"
  | "viral-moment"
  | "inspector"
  | "heatwave"
  | "fire";

export interface WorldEvent {
  id: string;
  kind: EventKind;
  /** Sim-minute when the event began. */
  startTick: number;
  /** Lifetime in sim-minutes. */
  durationMin: number;
  title: string;
  blurb: string;
  icon: string;
  /** Multiplier applied to tower income during the event. */
  incomeMul: number;
  /**
   * Some events are anchored to a specific room so the renderer can highlight
   * it (e.g. viral-moment pulses the restaurant that went viral).
   */
  affectedRoomId?: string;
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

const CATALOG: Array<Omit<WorldEvent, "id" | "startTick">> = [
  {
    kind: "blackout",
    durationMin: 60,
    title: "Blackout",
    blurb: "Stromausfall im Quartier — Einnahmen halbiert für eine Stunde.",
    icon: "⚡",
    incomeMul: 0.5,
  },
  {
    kind: "vip-visit",
    durationMin: 180,
    title: "VIP-Visit",
    blurb: "Ein Prominenter checkt ein. Boost auf Einnahmen.",
    icon: "✨",
    incomeMul: 1.6,
  },
  {
    kind: "storm",
    durationMin: 240,
    title: "Sturm",
    blurb: "Starker Regen — Aussen-Amenities verlieren Besucher.",
    icon: "🌧",
    incomeMul: 0.75,
  },
  {
    kind: "viral-moment",
    durationMin: 300,
    title: "Viral Moment",
    blurb: "Ein TikTok über dein Restaurant geht steil. Menschen strömen rein.",
    icon: "📈",
    incomeMul: 1.8,
  },
  {
    kind: "inspector",
    durationMin: 120,
    title: "Inspektor",
    blurb: "Ordnungsamt macht Runde. Unterhaltskosten zählen doppelt.",
    icon: "🔍",
    incomeMul: 0.85,
  },
  {
    kind: "heatwave",
    durationMin: 360,
    title: "Hitzewelle",
    blurb: "Datacenter-Kühlung kommt an Grenzen, Hotels boomen.",
    icon: "☀",
    incomeMul: 1.1,
  },
  {
    kind: "fire",
    durationMin: 90,
    title: "Brandalarm",
    blurb: "Ein Raum brennt. Bewohner:innen evakuieren in die Lobby — Einnahmen brechen ein.",
    icon: "🔥",
    incomeMul: 0.55,
  },
];

/**
 * Every ~90 sim-minutes there's a chance an event fires. Chance scales
 * gently with tower size and stars. Returns null otherwise.
 */
export function maybeTriggerEvent(
  tick: number,
  rooms: PlacedRoom[],
  stars: TowerStars,
): WorldEvent | null {
  if (tick % 90 !== 0 || tick === 0) return null;
  const baseChance = Math.min(0.4, 0.05 + rooms.length * 0.01 + stars * 0.03);
  const rng = mulberry32(tick ^ 0xbabef00d);
  if (rng() > baseChance) return null;
  const idx = Math.floor(rng() * CATALOG.length);
  const template = CATALOG[idx];
  if (!template) return null;
  // Viral events target a specific commercial room if any exist.
  let affectedRoomId: string | undefined;
  if (template.kind === "viral-moment") {
    const targets = rooms.filter((r) =>
      ["restaurant", "shop", "cinema", "party-hall", "coworking"].includes(r.kind),
    );
    if (targets.length > 0) {
      affectedRoomId = targets[Math.floor(rng() * targets.length)]!.id;
    }
  } else if (template.kind === "vip-visit") {
    const lobby = rooms.find((r) => r.kind === "lobby");
    if (lobby) affectedRoomId = lobby.id;
  } else if (template.kind === "fire") {
    // Fires preferentially break out in high-energy / high-load rooms.
    // Lobby, stairs, elevator-shaft, security and housekeeping are exempt
    // so the player never loses critical infrastructure to a roll.
    const flammable = rooms.filter((r) =>
      ["restaurant", "kitchen", "data-center", "party-hall", "office", "shop", "warehouse", "cafe", "gym", "cinema"].includes(r.kind),
    );
    if (flammable.length > 0) {
      affectedRoomId = flammable[Math.floor(rng() * flammable.length)]!.id;
    } else {
      // No eligible target — skip the fire roll entirely so we don't burn the lobby.
      return null;
    }
  }
  return {
    ...template,
    id: `evt-${tick}`,
    startTick: tick,
    ...(affectedRoomId ? { affectedRoomId } : {}),
  };
}

/**
 * Returns the income multiplier of any active events at this tick.
 * Multipliers stack multiplicatively.
 */
export function activeIncomeMultiplier(events: WorldEvent[], tick: number): number {
  let m = 1;
  for (const e of events) {
    if (tick >= e.startTick && tick < e.startTick + e.durationMin) {
      m *= e.incomeMul;
    }
  }
  return m;
}

export function isEventActive(e: WorldEvent, tick: number): boolean {
  return tick >= e.startTick && tick < e.startTick + e.durationMin;
}
