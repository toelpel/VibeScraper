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
  lobby: { rent: 0, maintenance: 1, activeHours: [0, 24] },
  // Offices empty out on weekends — rent drops to 25%.
  office: { rent: 16, maintenance: 3, activeHours: [8, 19], weekendMul: 0.25 },
  condo: { rent: 11, maintenance: 2, activeHours: [0, 24] },
  // Hotels: weekend city-trip surge.
  hotel: { rent: 19, maintenance: 4, activeHours: [18, 30], weekendMul: 1.4 },
  // Restaurants: weekend dining boost.
  restaurant: { rent: 50, maintenance: 8, activeHours: [11, 23], weekendMul: 1.35 },
  // Shops: Saturday shopping bump (Sunday slightly less but averaged).
  shop: { rent: 22, maintenance: 4, activeHours: [9, 21], weekendMul: 1.2 },
  housekeeping: { rent: 0, maintenance: 5, activeHours: [6, 22] },
  security: { rent: 0, maintenance: 5, activeHours: [0, 24] },
  // Cinemas: classic weekend night out.
  cinema: { rent: 95, maintenance: 18, activeHours: [13, 24], weekendMul: 1.5 },
  // Party halls: weekends are their entire reason for existing.
  "party-hall": { rent: 140, maintenance: 22, activeHours: [18, 30], weekendMul: 1.7 },
  metro: { rent: 32, maintenance: 10, activeHours: [5, 24], weekendMul: 0.8 },
  cathedral: { rent: 0, maintenance: 25, activeHours: [0, 24] },
  stairs: { rent: 0, maintenance: 0.2, activeHours: [0, 24] },
  "elevator-shaft": { rent: 0, maintenance: 1, activeHours: [0, 24] },
  "rooftop-garden": { rent: 16, maintenance: 3, activeHours: [6, 22], weekendMul: 1.3 },
  // Coworking: light weekday-bias but flexible workers come in on weekends too.
  coworking: { rent: 18, maintenance: 4, activeHours: [8, 20], weekendMul: 0.7 },
  // Datacenters run 24/7 regardless.
  "data-center": { rent: 42, maintenance: 12, activeHours: [0, 24] },
  "ev-charger": { rent: 7, maintenance: 1, activeHours: [0, 24], weekendMul: 1.15 },
  warehouse: { rent: 8, maintenance: 2, activeHours: [0, 24], weekendMul: 0.6 },
  gym: { rent: 28, maintenance: 6, activeHours: [6, 23], weekendMul: 1.25 },
  cafe: { rent: 24, maintenance: 4, activeHours: [7, 19], weekendMul: 1.15 },
  library: { rent: 14, maintenance: 4, activeHours: [9, 21], weekendMul: 1.1 },
  clinic: { rent: 28, maintenance: 6, activeHours: [8, 20], weekendMul: 0.4 },
  // Rooftop-bar: late-night sky-bar — booms after 18:00 and on weekends.
  "rooftop-bar": { rent: 78, maintenance: 14, activeHours: [17, 30], weekendMul: 1.55 },
  // Yoga: morning + evening slots, weekend retreat surge.
  "yoga-studio": { rent: 22, maintenance: 4, activeHours: [6, 22], weekendMul: 1.3 },
  // Podcast: long active band, sponsor-driven income, mostly week-stable.
  "podcast-studio": { rent: 32, maintenance: 5, activeHours: [9, 23], weekendMul: 0.85 },
  // Gallery: daytime + evening vernissage; quiet on Mondays in real life but
  // we abstract to a mild weekend uplift via tourist visits.
  "art-gallery": { rent: 36, maintenance: 7, activeHours: [10, 21], weekendMul: 1.25 },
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
