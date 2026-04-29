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
  // 2026-04 Option-1 balance pass: rents lifted ~+40% across the board.
  // Per-real-minute income at 1× felt glacial — players ran the sim
  // permanently at 9× to keep up. Maintenance kept flat so the buff shows
  // up directly in net income. Office/condo ratio preserved: condo wins
  // raw daily net (24/7 + no weekend hit) but office wins cost-adjusted
  // ROI (half the build cost), so the residential-vs-workplace tension
  // stays meaningful instead of collapsing into "build only condos".
  lobby: { rent: 0, maintenance: 1, activeHours: [0, 24] },
  office: { rent: 22, maintenance: 3, activeHours: [8, 19], weekendMul: 0.25 },
  condo: { rent: 15, maintenance: 2, activeHours: [0, 24] },
  hotel: { rent: 27, maintenance: 4, activeHours: [18, 30], weekendMul: 1.4 },
  restaurant: { rent: 70, maintenance: 8, activeHours: [11, 23], weekendMul: 1.35 },
  shop: { rent: 31, maintenance: 4, activeHours: [9, 21], weekendMul: 1.2 },
  housekeeping: { rent: 0, maintenance: 5, activeHours: [6, 22] },
  security: { rent: 0, maintenance: 5, activeHours: [0, 24] },
  cinema: { rent: 133, maintenance: 18, activeHours: [13, 24], weekendMul: 1.5 },
  "party-hall": { rent: 196, maintenance: 22, activeHours: [18, 30], weekendMul: 1.7 },
  metro: { rent: 45, maintenance: 10, activeHours: [5, 24], weekendMul: 0.8 },
  cathedral: { rent: 0, maintenance: 25, activeHours: [0, 24] },
  stairs: { rent: 0, maintenance: 0.2, activeHours: [0, 24] },
  "elevator-shaft": { rent: 0, maintenance: 1, activeHours: [0, 24] },
  "rooftop-garden": { rent: 22, maintenance: 3, activeHours: [6, 22], weekendMul: 1.3 },
  coworking: { rent: 25, maintenance: 4, activeHours: [8, 20], weekendMul: 0.7 },
  "data-center": { rent: 59, maintenance: 12, activeHours: [0, 24] },
  "ev-charger": { rent: 10, maintenance: 1, activeHours: [0, 24], weekendMul: 1.15 },
  warehouse: { rent: 11, maintenance: 2, activeHours: [0, 24], weekendMul: 0.6 },
  gym: { rent: 39, maintenance: 6, activeHours: [6, 23], weekendMul: 1.25 },
  cafe: { rent: 33, maintenance: 4, activeHours: [7, 19], weekendMul: 1.15 },
  library: { rent: 20, maintenance: 4, activeHours: [9, 21], weekendMul: 1.1 },
  clinic: { rent: 39, maintenance: 6, activeHours: [8, 20], weekendMul: 0.4 },
  "rooftop-bar": { rent: 109, maintenance: 14, activeHours: [17, 30], weekendMul: 1.55 },
  "yoga-studio": { rent: 31, maintenance: 4, activeHours: [6, 22], weekendMul: 1.3 },
  "podcast-studio": { rent: 45, maintenance: 5, activeHours: [9, 23], weekendMul: 0.85 },
  "art-gallery": { rent: 50, maintenance: 7, activeHours: [10, 21], weekendMul: 1.25 },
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
): number {
  const hour = hourOfDay(tick);
  const weekend = isWeekend(tick);
  const season = getSeason(tick);
  const towerMul = eventMods?.towerMul ?? 1;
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
    const rent = baseRent * synMul * techRentMul * eventRentMul * towerMul;
    total += rent - e.maintenance * techMaintMul;
  }
  return Math.round(total);
}
