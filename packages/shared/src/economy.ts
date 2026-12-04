import type { EventModifiers } from "./events.js";
import type { RoomKind } from "./rooms.js";
import type { RoomSynergy } from "./synergies.js";
import type { TechModifiers } from "./tech-tree.js";
import { maintMulFor, rentMulFor } from "./tech-tree.js";
import { getSeason, hourOfDay, isWeekend, seasonRentMultiplier } from "./time.js";

/**
 * Per-room-kind economic profile:
 *   rent:        base income per tick (1 sim-minute)
 *   maintenance: cost per tick, regardless of occupancy
 *   activeHours: [startHour, endHour] when this room generates full rent.
 *                Outside the window rent drops to 10%.
 *   weekendMul:  income multiplier on Saturday/Sunday. Offices and corporate
 *                services drop hard (people don't go to work), entertainment
 *                and hotels surge (weekend tourism, dining, leisure).
 *                Defaults to 1.0 if undefined.
 */
export interface RoomEconomy {
  rent: number;
  maintenance: number;
  activeHours: [number, number];
  weekendMul?: number;
}

/**
 * Per-tick rent + maintenance values are tuned around a base income loop:
 *   - One office (rent 16, maint 3) at peak hours nets +13/min.
 *   - 10 mid-tier rooms = ~$130/min = $7.8k/h real-time at speed 1×.
 *   - Income per real-minute at speed 1× ≈ rent_per_tick × 12.
 *   - Cathedral has 0 rent because it's purely a star goal (5★ win).
 */
export const ROOM_ECONOMY: Record<RoomKind, RoomEconomy> = {
  // 2026-04 second-pass: the +40% Option-1 buff was too generous — money
  // piled up faster than the player could spend it. Walked back ~32% from
  // the buffed values, which lands us roughly at the pre-buff baseline
  // (a touch below for some kinds, a touch above for others). The
  // structural office/condo ratio stays intact: condo wins raw daily net
  // via 24/7 + no weekend hit, office wins cost-adjusted ROI thanks to
  // half the build cost.
  lobby: { rent: 0, maintenance: 1, activeHours: [0, 24] },
  office: { rent: 15, maintenance: 3, activeHours: [8, 19], weekendMul: 0.25 },
  condo: { rent: 10, maintenance: 2, activeHours: [0, 24] },
  hotel: { rent: 18, maintenance: 4, activeHours: [18, 30], weekendMul: 1.4 },
  restaurant: { rent: 48, maintenance: 8, activeHours: [11, 23], weekendMul: 1.35 },
  shop: { rent: 21, maintenance: 4, activeHours: [9, 21], weekendMul: 1.2 },
  housekeeping: { rent: 0, maintenance: 5, activeHours: [6, 22] },
  security: { rent: 0, maintenance: 5, activeHours: [0, 24] },
  cinema: { rent: 90, maintenance: 18, activeHours: [13, 24], weekendMul: 1.5 },
  "party-hall": { rent: 133, maintenance: 22, activeHours: [18, 30], weekendMul: 1.7 },
  metro: { rent: 31, maintenance: 10, activeHours: [5, 24], weekendMul: 0.8 },
  cathedral: { rent: 0, maintenance: 25, activeHours: [0, 24] },
  stairs: { rent: 0, maintenance: 0.2, activeHours: [0, 24] },
  "elevator-shaft": { rent: 0, maintenance: 1, activeHours: [0, 24] },
  "rooftop-garden": { rent: 15, maintenance: 3, activeHours: [6, 22], weekendMul: 1.3 },
  coworking: { rent: 17, maintenance: 4, activeHours: [8, 20], weekendMul: 0.7 },
  "data-center": { rent: 40, maintenance: 12, activeHours: [0, 24] },
  "ev-charger": { rent: 7, maintenance: 1, activeHours: [0, 24], weekendMul: 1.15 },
  warehouse: { rent: 7, maintenance: 2, activeHours: [0, 24], weekendMul: 0.6 },
  gym: { rent: 27, maintenance: 6, activeHours: [6, 23], weekendMul: 1.25 },
  cafe: { rent: 22, maintenance: 4, activeHours: [7, 19], weekendMul: 1.15 },
  library: { rent: 14, maintenance: 4, activeHours: [9, 21], weekendMul: 1.1 },
  clinic: { rent: 27, maintenance: 6, activeHours: [8, 20], weekendMul: 0.4 },
  "rooftop-bar": { rent: 74, maintenance: 14, activeHours: [17, 30], weekendMul: 1.55 },
  "yoga-studio": { rent: 21, maintenance: 4, activeHours: [6, 22], weekendMul: 1.3 },
  "podcast-studio": { rent: 31, maintenance: 5, activeHours: [9, 23], weekendMul: 0.85 },
  "art-gallery": { rent: 34, maintenance: 7, activeHours: [10, 21], weekendMul: 1.25 },
  // ── Untergrund ──────────────────────────────────────────────────────
  // Tiefgarage: kleine Stellplatz-Gebühr, immer aktiv.
  parking: { rent: 4, maintenance: 1, activeHours: [0, 24] },
  // Lager-Untergrund: ähnlich wie warehouse, aber leiser (kein Lieferverkehr-
  // Lärm, weil unterirdisch). Eigentlicher Wert kommt durch Synergien.
  storage: { rent: 2, maintenance: 1, activeHours: [0, 24] },
  // Boiler-Room: kostet, gibt nichts zurück — der Effekt steckt in der
  // tower-weiten Maintenance-Reduktion (siehe globalUndergroundMaintMul).
  "boiler-room": { rent: 0, maintenance: 4, activeHours: [0, 24] },
  // Werkstatt: kein direkter Ertrag, Synergien reduzieren Tower-Wartung.
  workshop: { rent: 0, maintenance: 3, activeHours: [6, 22] },
  // Wäscherei: kleiner direkter Ertrag, Synergien stark in Hospitality.
  laundry: { rent: 5, maintenance: 2, activeHours: [6, 22] },
  // Speakeasy: HÖCHSTE Rent-Rate im Spiel, aber nur abends/nachts.
  speakeasy: { rent: 80, maintenance: 12, activeHours: [19, 30], weekendMul: 1.6 },
  // Weinkeller: kleiner Direktertrag, Synergie-Hebel für Restaurants/Bars.
  "wine-cellar": { rent: 6, maintenance: 2, activeHours: [11, 24] },
};

/**
 * Given the hour-of-day (0..23), check if the room is within its active
 * window. Handles windows that wrap past midnight (e.g. [18, 30] = 18 to 06).
 */
export function isActive(kind: RoomKind, hour: number): boolean {
  const [start, end] = ROOM_ECONOMY[kind].activeHours;
  if (end <= 24) return hour >= start && hour < end;
  return hour >= start || hour < end - 24;
}

/** Effective weekend multiplier for a room at this tick (1.0 on weekdays). */
export function weekendMultiplier(kind: RoomKind, tick: number): number {
  if (!isWeekend(tick)) return 1;
  return ROOM_ECONOMY[kind].weekendMul ?? 1;
}

/**
 * Tower-weiter Wartungs-Multiplikator durch Untergrund-Effekte:
 * - Boiler-Room (Singleton, im Untergrund): −15% Wartung tower-weit
 *
 * Stackt multiplikativ mit Tech-Tree-Wartungs-Multiplikatoren. Reine Funktion;
 * kein Caching nötig — der Aufrufer (Tick-Loop) ruft sie höchstens einmal
 * pro Tick auf.
 */
export function globalUndergroundMaintMul(
  rooms: ReadonlyArray<{ kind: RoomKind }>,
): number {
  let mul = 1;
  for (const r of rooms) {
    if (r.kind === "boiler-room") {
      mul *= 0.85;
      break; // singleton — break ist Sicherheitsnetz, falls je mehrere existieren
    }
  }
  return mul;
}

/** Share of the rent an empty room still brings in (lease, base fees). */
export const VACANT_RENT_FACTOR = 0.35;

/**
 * Rent factor for a room that is `fill` (0..1) occupied or staffed. An empty
 * condo or an unstaffed office earns only {@link VACANT_RENT_FACTOR} of its
 * rent — so a move-out, and the cooldown before the next tenant, finally
 * costs what the UI always claimed it does.
 */
export function occupancyRentFactor(fill: number | undefined): number {
  if (fill === undefined) return 1;
  return VACANT_RENT_FACTOR + (1 - VACANT_RENT_FACTOR) * Math.max(0, Math.min(1, fill));
}

/**
 * Income minus maintenance for one tick, summed across all placed rooms,
 * rounded to integer cash units.
 *
 * If `synergies` is supplied, each room's rent is multiplied by its
 * adjacency-derived multiplier (e.g. a Shop next to a Lager gets +30%).
 *
 * If `techMods` is supplied, researched tech-tree nodes apply their
 * category-wide rent and maintenance multipliers on top of the synergy mul.
 */
export function computeIncomeForTick(
  rooms: Array<{ id?: string; kind: RoomKind }>,
  tick: number,
  synergies?: Map<string, RoomSynergy>,
  techMods?: TechModifiers,
  eventMods?: EventModifiers,
  /**
   * Room id → how full the room is (0..1): residents of a condo/hotel,
   * staff of a workplace. Rooms missing from the map count as full.
   */
  fill?: ReadonlyMap<string, number>,
): number {
  const hour = hourOfDay(tick);
  const weekend = isWeekend(tick);
  const season = getSeason(tick);
  const towerMul = eventMods?.towerMul ?? 1;
  // Boiler-Room (Untergrund-Singleton) zieht die Tower-Wartung um 15% runter.
  const undergroundMaintMul = globalUndergroundMaintMul(rooms);
  let total = 0;
  for (const r of rooms) {
    const e = ROOM_ECONOMY[r.kind];
    const active = isActive(r.kind, hour);
    const wMul = weekend ? e.weekendMul ?? 1 : 1;
    const seasonMul = seasonRentMultiplier(r.kind, season);
    const baseRent = e.rent * (active ? 1 : 0.1) * wMul * seasonMul;
    const synMul = synergies && r.id ? synergies.get(r.id)?.rentMul ?? 1 : 1;
    const techRentMul = techMods ? rentMulFor(techMods, r.kind) : 1;
    const techMaintMul = techMods ? maintMulFor(techMods, r.kind) : 1;
    const eventRentMul = eventMods?.roomMul.get(r.kind) ?? 1;
    // Events scale rent only — maintenance is a fixed cost, so a blackout
    // hurts (you still pay bills) and a viral-moment doesn't inflate them.
    const fillMul = occupancyRentFactor(fill && r.id ? fill.get(r.id) : undefined);
    const rent = baseRent * synMul * techRentMul * eventRentMul * towerMul * fillMul;
    total += rent - e.maintenance * techMaintMul * undergroundMaintMul;
  }
  return Math.round(total);
}
