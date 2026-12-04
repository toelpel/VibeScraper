import type { PlacedRoom, TowerStars } from "./game-state.js";
import type { Person } from "./persons.js";
import { getRivals, type RivalTower } from "./rivals.js";
import type { RoomKind } from "./rooms.js";
import { getSeason, type Season } from "./time.js";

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
  | "coffee-craze"
  // --- Skyline-Rivalen-driven events ---
  /** A named tenant is being courted by a rival tower (flavor toast). */
  | "rival-poach"
  /** A rival just had a fire/blackout — refugees boost player demand. */
  | "rival-disaster"
  /** A rival hit a star milestone — news-ticker only, no income effect. */
  | "rival-milestone";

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
  /** Tower-wide multiplier applied to gross rent (not maintenance). 1 = neutral. */
  incomeMul: number;
  /**
   * Per-room-kind rent multipliers. Stack multiplicatively with `incomeMul`.
   * Only listed kinds are affected; unlisted kinds default to 1.
   * Maintenance is unaffected — bills come due regardless of weather.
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
    blurb: "Stromausfall im Quartier — der ganze Tower läuft auf Notstrom.",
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
    blurb: "Das Ordnungsamt macht die Runde — der Betrieb stockt, Büros trifft es am härtesten.",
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
    blurb: "Ein Clip über den Tower geht steil. Menschen strömen rein.",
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
    blurb: "Foodies tingeln durch den Tower — Restaurants, Cafés und Shops voll.",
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
    blurb: "Lange Nacht der Kultur — Kinos, Bibliothek und Ballroom im Einsatz.",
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

/**
 * Per-season weight multiplier for each event kind. Keeps storms autumn-heavy,
 * heatwaves summer-only, blackouts a touch more likely under heat/cold stress,
 * and lets festive boosts (food, weekend tourism) ride the right seasons.
 * Returns 1 by default — values < 0.05 effectively block an event for that
 * season.
 */
function seasonWeightBias(kind: EventKind, season: Season): number {
  if (kind === "heatwave") {
    return season === "summer" ? 1.6 : season === "spring" ? 0.5 : 0;
  }
  if (kind === "storm") {
    if (season === "autumn") return 1.6;
    if (season === "winter") return 1.3;
    if (season === "spring") return 1.2;
    return 0.6; // summer storms exist but rarer
  }
  if (kind === "blackout") {
    // Cold snaps + heat waves both stress the grid.
    return season === "winter" || season === "summer" ? 1.25 : 0.85;
  }
  if (kind === "flu-outbreak") {
    return season === "winter" ? 1.6 : season === "autumn" ? 1.2 : 0.4;
  }
  if (kind === "food-festival") {
    return season === "autumn" ? 1.4 : season === "summer" ? 1.2 : 1.0;
  }
  if (kind === "weekend-tourism") {
    return season === "summer" ? 1.5 : season === "spring" ? 1.2 : 1.0;
  }
  if (kind === "art-night") {
    return season === "winter" ? 1.3 : season === "autumn" ? 1.15 : 1.0;
  }
  if (kind === "viral-moment") {
    return season === "summer" ? 1.2 : 1.0;
  }
  return 1;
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
 * Roll cadence + base chance. Tuned down hard: events are punctuation, not
 * weather. Roll cadence is 8 sim-hours (480 min) so a typical sim-day sees
 * at most 3 rolls; base chance is gentle and tops out at 14%; only ONE event
 * can be active at a time so a viral moment never overlaps a blackout. The
 * `activeCount` arg lets the caller refuse rolls when an event is already
 * on screen.
 */
const ROLL_CADENCE_MIN = 480;
const MAX_CONCURRENT_EVENTS = 1;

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
  /** The save's seed — without it every tower lived the same event calendar. */
  seed = 0,
): WorldEvent | null {
  if (tick % ROLL_CADENCE_MIN !== 0 || tick === 0) return null;
  if (activeCount >= MAX_CONCURRENT_EVENTS) return null;

  const baseChance = Math.min(0.14, 0.025 + rooms.length * 0.003 + stars * 0.012);
  const rng = mulberry32((tick ^ 0xbabef00d ^ Math.imul(seed | 0, 0x9e3779b1)) >>> 0);
  if (rng() > baseChance) return null;

  const season = getSeason(tick);
  const eligible = CATALOG.filter((t) => isEligible(t, tick, rooms, stars))
    .map((t) => ({ tpl: t, w: (t.weight ?? 1) * seasonWeightBias(t.kind, season) }))
    .filter((e) => e.w > 0.001);
  if (eligible.length === 0) return null;
  const totalWeight = eligible.reduce((s, e) => s + e.w, 0);
  let pick = rng() * totalWeight;
  let template: EventTemplate | undefined;
  for (const e of eligible) {
    pick -= e.w;
    if (pick <= 0) {
      template = e.tpl;
      break;
    }
  }
  if (!template) template = eligible[eligible.length - 1]?.tpl;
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
 * Map a rival's normalized growth (0..1) to an integer star tier 1..5.
 * Mirrors the player's progression curve so rivals "feel" comparable.
 * Mid growth ≈ 3★, growth 0.85+ ≈ 5★ — late game the city catches up.
 */
function rivalStarsFromGrowth(growth: number): TowerStars {
  if (growth >= 0.85) return 5;
  if (growth >= 0.65) return 4;
  if (growth >= 0.40) return 3;
  if (growth >= 0.18) return 2;
  return 1;
}

/**
 * Detect whether any rival's star tier ticked up between the previous event
 * roll (`tick - cadence`) and now. Returns the first milestone-crossing rival
 * (we surface one per cadence — multiple rivals stairstepping together would
 * spam the news ticker).
 */
function findRivalMilestone(
  rivals: RivalTower[],
  prevRivals: RivalTower[],
): { rival: RivalTower; stars: TowerStars } | null {
  if (rivals.length === 0 || prevRivals.length === 0) return null;
  const byId = new Map(prevRivals.map((r) => [r.id, r]));
  for (const r of rivals) {
    const prev = byId.get(r.id);
    if (!prev) continue;
    const nowStars = rivalStarsFromGrowth(r.growth);
    const prevStars = rivalStarsFromGrowth(prev.growth);
    if (nowStars > prevStars && nowStars >= 2) {
      return { rival: r, stars: nowStars };
    }
  }
  return null;
}

/**
 * Roll a rival-driven event. Called from the same cadence as `maybeTriggerEvent`.
 * Rivals are derived deterministically from (seed, tick, playerStars), so we
 * can compare "now" to the previous roll cadence to detect star milestones.
 *
 * Three flavors:
 *  - `rival-milestone`: a rival crossed a star threshold (deterministic, fires
 *    once per crossing, no income effect — ticker flavor only).
 *  - `rival-poach`: stochastic, scales with mean rival growth and the player's
 *    star tier. Names a real Person from the player's roster as the courted
 *    tenant. v1: flavor only — no actual move-out (deferred to a follow-up).
 *  - `rival-disaster`: stochastic, low chance, late-game biased. Refugees
 *    boost the player's tower-wide income for 30 sim-min (towerMul 1.18).
 *
 * Probabilities: each non-milestone roll adds up to ~12% — events should feel
 * like punctuation, not a constant siege. Milestones fire only when one
 * actually happened, so they don't compete with the random budget.
 */
export function maybeTriggerRivalEvent(
  tick: number,
  seed: number,
  playerStars: TowerStars,
  persons: Person[],
  activeCount = 0,
): WorldEvent | null {
  if (tick % ROLL_CADENCE_MIN !== 0 || tick === 0) return null;
  if (activeCount >= MAX_CONCURRENT_EVENTS) return null;
  if (!Number.isFinite(seed)) return null;

  const rivals = getRivals(seed, tick, playerStars);
  const prevRivals = getRivals(seed, Math.max(0, tick - ROLL_CADENCE_MIN), playerStars);
  if (rivals.length === 0) return null;

  // Milestone: deterministic — surface as soon as it happens.
  const milestone = findRivalMilestone(rivals, prevRivals);
  if (milestone) {
    const r = milestone.rival;
    const starGlyph = "★".repeat(milestone.stars);
    return {
      id: `evt-${tick}-rival-milestone`,
      kind: "rival-milestone",
      startTick: tick,
      durationMin: 60,
      title: `${r.name} erreicht ${milestone.stars}★`,
      blurb: `${r.name} steigt auf ${starGlyph} auf — die Skyline rückt näher.`,
      icon: "🏙",
      incomeMul: 1.0,
      severity: "neutral",
    };
  }

  // Stochastic rolls (poach + disaster) need a tower-coupled gating.
  // Mean growth proxies "how mature is the city" — at city-start nothing
  // happens, late-game both fire reliably.
  const meanGrowth = rivals.reduce((s, r) => s + r.growth, 0) / rivals.length;
  if (meanGrowth < 0.18) return null;

  const rng = mulberry32((tick ^ seed ^ 0xc0ffee01) >>> 0);

  // Disaster: rare, satisfying — tower-wide +18% for 30 min. Late-game biased
  // (chance scales with meanGrowth and player stars).
  const disasterChance = Math.min(0.035, meanGrowth * 0.03 + playerStars * 0.003);
  if (rng() < disasterChance) {
    const stricken = rivals[Math.floor(rng() * rivals.length)]!;
    return {
      id: `evt-${tick}-rival-disaster`,
      kind: "rival-disaster",
      startTick: tick,
      durationMin: 30,
      title: `Notlage bei ${stricken.name}`,
      blurb: `Brand drüben in ${stricken.name}. Deren Gäste weichen zu dir aus — kurz mehr Umsatz.`,
      icon: "🚨",
      incomeMul: 1.18,
      severity: "positive",
    };
  }

  // Poach: medium chance, requires a poach-worthy tenant (resident or
  // employee bound to a room). Flavor-only in v1.
  if (playerStars >= 2 && persons.length > 0) {
    const poachChance = Math.min(0.04, meanGrowth * 0.035 + playerStars * 0.003);
    if (rng() < poachChance) {
      // Prefer residents (move-out story is more emotional than employee turnover).
      const candidates = persons.filter((p) =>
        (p.role === "resident" || p.role === "employee") && (p.homeRoomId || p.workRoomId),
      );
      if (candidates.length > 0) {
        const target = candidates[Math.floor(rng() * candidates.length)]!;
        const courter = rivals[Math.floor(rng() * rivals.length)]!;
        return {
          id: `evt-${tick}-rival-poach`,
          kind: "rival-poach",
          startTick: tick,
          durationMin: 240,
          title: "Abwerb-Versuch",
          blurb: `${courter.name} umwirbt ${target.name}. Mal sehen, wer das bessere Angebot hat.`,
          icon: "💌",
          incomeMul: 1.0,
          severity: "neutral",
        };
      }
    }
  }

  return null;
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
 * Per-room event impact for UI display. Returns the combined multiplier
 * (tower-wide × room-specific) of every active event affecting this room
 * kind, plus a per-event breakdown so the room panel can show "Viral Moment
 * +60% · -10% Lärm" etc. Returns `null` if no active event touches the room.
 */
export function eventsAffectingRoom(
  events: WorldEvent[],
  tick: number,
  kind: RoomKind,
): { combinedMul: number; rows: Array<{ event: WorldEvent; mul: number; pct: number }> } | null {
  const rows: Array<{ event: WorldEvent; mul: number; pct: number }> = [];
  let combined = 1;
  for (const e of events) {
    if (!isEventActive(e, tick)) continue;
    const roomMul = e.roomMul?.[kind] ?? 1;
    const eventMul = e.incomeMul * roomMul;
    if (Math.abs(eventMul - 1) < 0.005) continue;
    combined *= eventMul;
    rows.push({ event: e, mul: eventMul, pct: Math.round((eventMul - 1) * 100) });
  }
  if (rows.length === 0) return null;
  rows.sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));
  return { combinedMul: combined, rows };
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
      label: `${pct >= 0 ? "+" : ""}${pct} % gesamt`,
      delta: Math.abs(pct),
      sign: pct >= 0 ? 1 : -1,
    });
  }
  if (e.roomMul) {
    for (const [kind, mul] of Object.entries(e.roomMul)) {
      // The sim multiplies the room factor with the tower-wide one
      // (economy.ts), so the chip shows the combined effect on that room.
      const m = (mul ?? 1) * e.incomeMul;
      if (Math.abs(m - 1) < 0.01) continue;
      const pct = Math.round((m - 1) * 100);
      out.push({
        label: `${pct >= 0 ? "+" : ""}${pct} % ${roomKindLabel(kind as RoomKind)}`,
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
    "rooftop-bar": "Rooftop-Bars",
    "yoga-studio": "Yoga",
    "podcast-studio": "Podcast",
    "art-gallery": "Galerie",
  };
  return m[kind] ?? kind;
}
