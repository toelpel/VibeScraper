import type { PlacedRoom, TowerStars } from "./game-state.js";
import type { RoomKind } from "./rooms.js";

/**
 * World events are short-lived, atmospheric happenings that flavor the run
 * without permanently changing numbers. They're deterministic per-tick so
 * saves replay identically. Each event has a lifetime in sim-minutes and
 * may nudge income tower-wide (`incomeMul`) and/or specific room kinds
 * (`roomMul`). Severity drives UI color.
 */
export type EventKind =
  | "blackout"
  | "vip-visit"
  | "storm"
  | "viral-moment"
  | "inspector"
  | "heatwave"
  | "fire"
  | "rush-hour"
  | "convention"
  | "food-festival"
  | "art-night"
  | "tech-conference"
  | "flu-outbreak"
  | "tax-audit"
  | "celebrity-wedding"
  | "weekend-tourism"
  | "coffee-craze";

export type EventSeverity = "positive" | "negative" | "neutral";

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
  /** Tower-wide multiplier applied to net income. 1 = neutral. */
  incomeMul: number;
  /**
   * Per-room-kind rent multipliers. Stack multiplicatively with `incomeMul`.
   * Only listed kinds are affected; unlisted kinds default to 1.
   */
  roomMul?: Partial<Record<RoomKind, number>>;
  /** Drives UI color (green/red/gold) and toast severity. */
  severity?: EventSeverity;
  /**
   * Some events are anchored to a specific room so the renderer can highlight
   * it (e.g. viral-moment pulses the restaurant that went viral).
   */
  affectedRoomId?: string;
}

interface EventTemplate extends Omit<WorldEvent, "id" | "startTick"> {
  /** Relative weight in the random pick. Higher = more common. */
  weight?: number;
  /** Only roll on weekends (Sat/Sun). */
  weekendOnly?: boolean;
  /** Don't roll on weekends. */
  weekdayOnly?: boolean;
  /** Minimum stars before this event can roll. */
  minStars?: TowerStars;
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

const CATALOG: EventTemplate[] = [
  // ---------- Negative / disruptive (less frequent, more dramatic) ----------
  {
    kind: "blackout",
    durationMin: 90,
    title: "Blackout",
    blurb: "Stromausfall im Quartier — die ganze Etage steht still.",
    icon: "⚡",
    incomeMul: 0.55,
    severity: "negative",
    weight: 6,
  },
  {
    kind: "storm",
    durationMin: 240,
    title: "Sturm",
    blurb: "Starker Regen — Aussen-Amenities und Spaziergänger:innen bleiben weg.",
    icon: "🌧",
    incomeMul: 0.85,
    roomMul: { "rooftop-garden": 0.3, "ev-charger": 0.5, shop: 0.8 },
    severity: "negative",
    weight: 7,
  },
  {
    kind: "inspector",
    durationMin: 120,
    title: "Inspektor",
    blurb: "Das Ordnungsamt macht Runde. Unterhalt zählt doppelt, Bürobetrieb gestört.",
    icon: "🔍",
    incomeMul: 0.78,
    roomMul: { office: 0.7, restaurant: 0.85 },
    severity: "negative",
    weight: 5,
  },
  {
    kind: "fire",
    durationMin: 90,
    title: "Brandalarm",
    blurb: "Ein Raum brennt. Bewohner:innen evakuieren in die Lobby — Einnahmen brechen ein.",
    icon: "🔥",
    incomeMul: 0.55,
    severity: "negative",
    weight: 4,
    minStars: 2,
  },
  {
    kind: "flu-outbreak",
    durationMin: 720,
    title: "Grippewelle",
    blurb: "Krankenstand hoch — Büros leer, Kliniken voll.",
    icon: "🤒",
    incomeMul: 0.92,
    roomMul: { office: 0.7, coworking: 0.75, condo: 0.9, clinic: 1.6, restaurant: 0.85 },
    severity: "negative",
    weight: 3,
    minStars: 2,
  },
  {
    kind: "tax-audit",
    durationMin: 600,
    title: "Steuerprüfung",
    blurb: "Buchhaltung im Stress — pauschale Abzüge auf alle Einnahmen.",
    icon: "📋",
    incomeMul: 0.78,
    severity: "negative",
    weight: 3,
    minStars: 3,
  },
  {
    kind: "heatwave",
    durationMin: 360,
    title: "Hitzewelle",
    blurb: "Datacenter-Kühlung am Limit, dafür buchen Hotels und Pools voll.",
    icon: "☀",
    incomeMul: 1.0,
    roomMul: { "data-center": 0.6, hotel: 1.4, gym: 1.3, cafe: 1.25, "rooftop-garden": 1.4 },
    severity: "neutral",
    weight: 4,
  },

  // ---------- Positive / boosting ----------
  {
    kind: "vip-visit",
    durationMin: 180,
    title: "VIP-Besuch",
    blurb: "Eine Berühmtheit checkt ein. Hotels und Restaurants profitieren stark.",
    icon: "✨",
    incomeMul: 1.25,
    roomMul: { hotel: 1.6, restaurant: 1.4, "party-hall": 1.3 },
    severity: "positive",
    weight: 6,
    minStars: 2,
  },
  {
    kind: "viral-moment",
    durationMin: 300,
    title: "Viral Moment",
    blurb: "Ein TikTok über den Turm geht steil. Menschen strömen rein.",
    icon: "📈",
    incomeMul: 1.4,
    roomMul: { restaurant: 1.6, cafe: 1.5, shop: 1.4 },
    severity: "positive",
    weight: 6,
  },
  {
    kind: "rush-hour",
    durationMin: 90,
    title: "Rush Hour",
    blurb: "Voller Pendler-Andrang — Büros, Coworking und Cafés laufen heiss.",
    icon: "🏃",
    incomeMul: 1.05,
    roomMul: { office: 1.5, coworking: 1.4, cafe: 1.6, metro: 1.3 },
    severity: "positive",
    weight: 9,
    weekdayOnly: true,
  },
  {
    kind: "convention",
    durationMin: 720,
    title: "Konferenz in der Stadt",
    blurb: "Geschäftsreisende strömen — Hotels, Restaurants und Coworking ausgebucht.",
    icon: "🎤",
    incomeMul: 1.1,
    roomMul: { hotel: 1.5, restaurant: 1.35, coworking: 1.5, "data-center": 1.15 },
    severity: "positive",
    weight: 5,
    minStars: 3,
  },
  {
    kind: "food-festival",
    durationMin: 360,
    title: "Food-Festival",
    blurb: "Foodies tingeln durch den Turm — Restaurants, Cafés und Shops voll.",
    icon: "🍜",
    incomeMul: 1.08,
    roomMul: { restaurant: 1.55, cafe: 1.45, shop: 1.25 },
    severity: "positive",
    weight: 6,
    minStars: 2,
  },
  {
    kind: "art-night",
    durationMin: 300,
    title: "Kulturnacht",
    blurb: "Lange Nacht der Kultur — Kinos, Bibliothek und Party-Hall im Einsatz.",
    icon: "🎭",
    incomeMul: 1.05,
    roomMul: { cinema: 1.55, library: 1.6, "party-hall": 1.4, restaurant: 1.2 },
    severity: "positive",
    weight: 5,
    minStars: 3,
  },
  {
    kind: "tech-conference",
    durationMin: 480,
    title: "Tech-Summit",
    blurb: "Devs füllen Coworking und Datacenter, Energiebedarf steigt.",
    icon: "💻",
    incomeMul: 1.05,
    roomMul: { coworking: 1.55, "data-center": 1.4, office: 1.2, cafe: 1.3 },
    severity: "positive",
    weight: 4,
    minStars: 3,
  },
  {
    kind: "celebrity-wedding",
    durationMin: 360,
    title: "Promi-Hochzeit",
    blurb: "Eine Promi-Hochzeit zieht Presse und Gäste an — Eventflächen explodieren.",
    icon: "💍",
    incomeMul: 1.15,
    roomMul: { "party-hall": 1.8, cathedral: 2.0, hotel: 1.4, restaurant: 1.3 },
    severity: "positive",
    weight: 2,
    minStars: 4,
  },
  {
    kind: "weekend-tourism",
    durationMin: 720,
    title: "Wochenend-Touri-Welle",
    blurb: "City-Trip-Welle aus dem Umland — alles Tourismus läuft heiss.",
    icon: "🧳",
    incomeMul: 1.1,
    roomMul: { hotel: 1.5, restaurant: 1.3, shop: 1.35, cinema: 1.25, "rooftop-garden": 1.4 },
    severity: "positive",
    weight: 5,
    weekendOnly: true,
    minStars: 2,
  },
  {
    kind: "coffee-craze",
    durationMin: 240,
    title: "Coffee-Craze",
    blurb: "Neue Bohne aus Äthiopien — Cafés und Restaurants sind voll.",
    icon: "☕",
    incomeMul: 1.04,
    roomMul: { cafe: 1.7, restaurant: 1.25 },
    severity: "positive",
    weight: 7,
  },
];

/** Sat/Sun detection, mirrors `time.ts` without importing it (keeps this file leaf-level). */
function isWeekendTick(tick: number): boolean {
  const day = Math.floor(tick / (60 * 24)) % 7;
  return day === 5 || day === 6;
}

/** Returns whether the template is eligible for this tick + tower state. */
function isEligible(t: EventTemplate, tick: number, rooms: PlacedRoom[], stars: TowerStars): boolean {
  if (t.minStars && stars < t.minStars) return false;
  if (t.weekendOnly && !isWeekendTick(tick)) return false;
  if (t.weekdayOnly && isWeekendTick(tick)) return false;
  // Room-targeted events need a viable target.
  if (t.kind === "fire") {
    const flammable = rooms.some((r) =>
      ["restaurant", "kitchen", "data-center", "party-hall", "office", "shop", "warehouse", "cafe", "gym", "cinema"].includes(r.kind),
    );
    if (!flammable) return false;
  }
  if (t.kind === "viral-moment") {
    const targets = rooms.some((r) =>
      ["restaurant", "shop", "cinema", "party-hall", "coworking", "cafe"].includes(r.kind),
    );
    if (!targets) return false;
  }
  if (t.kind === "celebrity-wedding") {
    const hasVenue = rooms.some((r) => r.kind === "cathedral" || r.kind === "party-hall");
    if (!hasVenue) return false;
  }
  if (t.kind === "convention" || t.kind === "tech-conference") {
    const hasHotel = rooms.some((r) => r.kind === "hotel");
    if (!hasHotel) return false;
  }
  return true;
}

/**
 * Roll cadence + base chance. Tuned down from earlier iterations: events are
 * meant to be moments, not background noise. Roll cadence is 4 sim-hours
 * (240 min); base chance scales gently with tower size + stars and tops out
 * at 22%. `activeCount` lets the caller refuse rolls when too many events
 * are already on screen.
 */
const ROLL_CADENCE_MIN = 240;
const MAX_CONCURRENT_EVENTS = 2;

export function eventRollCadence(): number {
  return ROLL_CADENCE_MIN;
}

export function maxConcurrentEvents(): number {
  return MAX_CONCURRENT_EVENTS;
}

/**
 * Every ROLL_CADENCE_MIN sim-minutes there's a chance an event fires.
 * Returns null if no roll lands or no eligible event exists.
 */
export function maybeTriggerEvent(
  tick: number,
  rooms: PlacedRoom[],
  stars: TowerStars,
  activeCount = 0,
): WorldEvent | null {
  if (tick % ROLL_CADENCE_MIN !== 0 || tick === 0) return null;
  if (activeCount >= MAX_CONCURRENT_EVENTS) return null;

  const baseChance = Math.min(0.22, 0.04 + rooms.length * 0.005 + stars * 0.02);
  const rng = mulberry32(tick ^ 0xbabef00d);
  if (rng() > baseChance) return null;

  const eligible = CATALOG.filter((t) => isEligible(t, tick, rooms, stars));
  if (eligible.length === 0) return null;
  const totalWeight = eligible.reduce((s, t) => s + (t.weight ?? 1), 0);
  let pick = rng() * totalWeight;
  let template: EventTemplate | undefined;
  for (const t of eligible) {
    pick -= t.weight ?? 1;
    if (pick <= 0) {
      template = t;
      break;
    }
  }
  if (!template) template = eligible[eligible.length - 1];
  if (!template) return null;

  // Pick affected room for room-anchored events.
  let affectedRoomId: string | undefined;
  if (template.kind === "viral-moment") {
    const targets = rooms.filter((r) =>
      ["restaurant", "shop", "cinema", "party-hall", "coworking", "cafe"].includes(r.kind),
    );
    if (targets.length > 0) {
      affectedRoomId = targets[Math.floor(rng() * targets.length)]!.id;
    }
  } else if (template.kind === "vip-visit") {
    const lobby = rooms.find((r) => r.kind === "lobby");
    if (lobby) affectedRoomId = lobby.id;
  } else if (template.kind === "fire") {
    const flammable = rooms.filter((r) =>
      ["restaurant", "kitchen", "data-center", "party-hall", "office", "shop", "warehouse", "cafe", "gym", "cinema"].includes(r.kind),
    );
    if (flammable.length > 0) {
      affectedRoomId = flammable[Math.floor(rng() * flammable.length)]!.id;
    } else {
      return null;
    }
  } else if (template.kind === "celebrity-wedding") {
    const venue = rooms.find((r) => r.kind === "cathedral") ?? rooms.find((r) => r.kind === "party-hall");
    if (venue) affectedRoomId = venue.id;
  }

  // Strip template-only fields before returning.
  const { weight: _w, weekendOnly: _wo, weekdayOnly: _wd, minStars: _ms, ...rest } = template;
  return {
    ...rest,
    id: `evt-${tick}`,
    startTick: tick,
    ...(affectedRoomId ? { affectedRoomId } : {}),
  };
}

/**
 * Event-derived income modifiers, ready to compose with the per-room
 * income calculation. `towerMul` multiplies the final tower-net total;
 * `roomMul.get(kind)` multiplies that kind's rent.
 */
export interface EventModifiers {
  towerMul: number;
  roomMul: Map<RoomKind, number>;
}

export function computeEventModifiers(events: WorldEvent[], tick: number): EventModifiers {
  let towerMul = 1;
  const roomMul = new Map<RoomKind, number>();
  for (const e of events) {
    if (!isEventActive(e, tick)) continue;
    towerMul *= e.incomeMul;
    if (e.roomMul) {
      for (const [kind, mul] of Object.entries(e.roomMul)) {
        const k = kind as RoomKind;
        roomMul.set(k, (roomMul.get(k) ?? 1) * (mul ?? 1));
      }
    }
  }
  return { towerMul, roomMul };
}

export function isEventActive(e: WorldEvent, tick: number): boolean {
  return tick >= e.startTick && tick < e.startTick + e.durationMin;
}

/**
 * Returns the income multiplier of any active events at this tick.
 * Multipliers stack multiplicatively. Kept for callers that only need the
 * tower-wide value (e.g. legacy save tests).
 */
export function activeIncomeMultiplier(events: WorldEvent[], tick: number): number {
  return computeEventModifiers(events, tick).towerMul;
}

/**
 * UI helper: derive a short list of effect chips for display. Returns
 * `[{ label, sign }]` ordered with the strongest deltas first. Used by
 * EventsHud to make "what does this event actually do" readable at a glance.
 */
export function describeEventEffect(e: WorldEvent): Array<{ label: string; sign: 1 | -1 | 0 }> {
  const out: Array<{ label: string; delta: number; sign: 1 | -1 | 0 }> = [];
  if (Math.abs(e.incomeMul - 1) > 0.01) {
    const pct = Math.round((e.incomeMul - 1) * 100);
    out.push({
      label: `${pct >= 0 ? "+" : ""}${pct}% gesamt`,
      delta: Math.abs(pct),
      sign: pct >= 0 ? 1 : -1,
    });
  }
  if (e.roomMul) {
    for (const [kind, mul] of Object.entries(e.roomMul)) {
      const m = mul ?? 1;
      if (Math.abs(m - 1) < 0.01) continue;
      const pct = Math.round((m - 1) * 100);
      out.push({
        label: `${pct >= 0 ? "+" : ""}${pct}% ${roomKindLabel(kind as RoomKind)}`,
        delta: Math.abs(pct),
        sign: pct >= 0 ? 1 : -1,
      });
    }
  }
  out.sort((a, b) => b.delta - a.delta);
  return out.slice(0, 3).map(({ label, sign }) => ({ label, sign }));
}

function roomKindLabel(kind: RoomKind): string {
  const m: Partial<Record<RoomKind, string>> = {
    lobby: "Lobby",
    office: "Büros",
    condo: "Wohnungen",
    hotel: "Hotels",
    restaurant: "Restaurants",
    shop: "Shops",
    cinema: "Kinos",
    "party-hall": "Party-Hall",
    metro: "Metro",
    cathedral: "Kathedrale",
    "rooftop-garden": "Dachgärten",
    coworking: "Coworking",
    "data-center": "Datacenter",
    "ev-charger": "EV-Lader",
    warehouse: "Lager",
    gym: "Fitness",
    cafe: "Cafés",
    library: "Bibliothek",
    clinic: "Klinik",
  };
  return m[kind] ?? kind;
}
