import { ROOM_ECONOMY, isActive } from "./economy.js";
import type { GameState, PlacedRoom } from "./game-state.js";
import { ROOM_EMPLOYEES, ROOM_RESIDENTS, type Person } from "./persons.js";
import type { RoomKind } from "./rooms.js";

/**
 * Occupancy model — a cheap, deterministic readout of how "alive" each room
 * feels at a given sim-minute. We don't simulate individual agents yet
 * (phase 3 territory); this is the aggregate signal used for visuals and
 * the news ticker.
 *
 * Factors: active hour (offices vs hotels), a seeded noise so occupancy
 * varies by room, and the tower's total star rating amplifying everything.
 */
export interface RoomOccupancy {
  roomId: string;
  /** 0..1 — how full the room is right now. */
  fill: number;
  /** 0..N — rough headcount estimate (for ticker flavor). */
  people: number;
}

/**
 * Static peak capacity per room kind — used both for the diurnal occupancy
 * wave (visitor rooms) and exposed via `getRoomStats` so the build menu and
 * room-detail panel can show the same numbers the sim uses.
 */
export const ROOM_CAPACITY: Record<RoomKind, number> = {
  lobby: 20,
  office: 12,
  condo: 6,
  hotel: 4,
  restaurant: 30,
  shop: 15,
  housekeeping: 4,
  security: 3,
  cinema: 55,
  "party-hall": 70,
  metro: 60,
  cathedral: 80,
  stairs: 2,
  "elevator-shaft": 6,
  "rooftop-garden": 20,
  coworking: 18,
  "data-center": 4,
  "ev-charger": 8,
  warehouse: 6,
  gym: 22,
  cafe: 22,
  library: 16,
  clinic: 12,
  "rooftop-bar": 36,
  "yoga-studio": 18,
  "podcast-studio": 4,
  "art-gallery": 22,
  // Untergrund
  parking: 12,           // 12 Stellplätze
  storage: 4,            // Lagerist:innen
  "boiler-room": 2,      // selten besetzt — Wartungstechnik
  workshop: 4,           // Mechaniker:innen
  laundry: 6,            // Wäscherei-Personal
  speakeasy: 32,         // dichtgepackt + nachts voll
  "wine-cellar": 8,      // gelegentliche Sommelier-Touren / Anlieferungen
};

function hashSeed(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function roomOccupancy(room: PlacedRoom, tick: number, stars: number): RoomOccupancy {
  const hour = Math.floor((tick % (24 * 60)) / 60);
  const minutes = tick % (24 * 60);
  const active = isActive(room.kind, hour);
  const cap = ROOM_CAPACITY[room.kind] ?? 0;
  if (cap === 0) return { roomId: room.id, fill: 0, people: 0 };

  // Slow diurnal wave keyed to minutes-of-day, offset per-room so rooms
  // don't all spike at once.
  const seed = hashSeed(room.id);
  const phaseOffset = (seed % 360) * (Math.PI / 180);
  const wave = 0.5 + 0.5 * Math.sin((minutes / (24 * 60)) * Math.PI * 2 + phaseOffset);
  // Peak fill ~0.62 at 1★ (was 0.90). Avoids the early-game effect where a
  // few cafés/cinemas alone reported "100+ people in tower" via inflated
  // anonymous-visitor counts, and stops most rooms from constantly tripping
  // the demand-hud "platzt" overcrowded warning at every peak hour.
  const base = active ? 0.22 + wave * 0.40 : 0.04 + wave * 0.08;
  const starBonus = 1 + (stars - 1) * 0.08;
  const fill = Math.max(0, Math.min(1, base * starBonus));
  return { roomId: room.id, fill, people: Math.round(fill * cap) };
}

/**
 * Customer-facing room kinds — these have anonymous visitors that aren't
 * tracked as `Person` records. Lobby/transit/residential/workplace rooms
 * either funnel through real persons or have zero standing population.
 */
export const VISITOR_KINDS: ReadonlySet<RoomKind> = new Set([
  "restaurant",
  "shop",
  "cafe",
  "library",
  "gym",
  "clinic",
  "cinema",
  "party-hall",
  "cathedral",
  "metro",
  "rooftop-garden",
  "rooftop-bar",
  "yoga-studio",
  "art-gallery",
  // Speakeasy: Bar mit Gästen → echte Visitor-Pulse abends
  "speakeasy",
]);

export function totalOccupancy(
  rooms: PlacedRoom[],
  tick: number,
  stars: number,
  persons?: Person[],
): {
  people: number;
  capacity: number;
  ratio: number;
} {
  // Real headcount: every long-term resident, guest or employee currently in
  // the tower. Off-tower employees are filtered by the person-sim's "absent"
  // state, but for HUD purposes they count when their work hour is active —
  // we just include all employees (close enough, and avoids needing real-time
  // routine state in the shared layer).
  const realPeople = persons?.length ?? 0;
  let visitorPeople = 0;
  let capacity = 0;
  for (const r of rooms) {
    capacity += ROOM_CAPACITY[r.kind] ?? 0;
    if (VISITOR_KINDS.has(r.kind)) {
      const occ = roomOccupancy(r, tick, stars);
      visitorPeople += occ.people;
    }
  }
  const people = realPeople + visitorPeople;
  const ratio = capacity === 0 ? 0 : people / capacity;
  return { people, capacity, ratio };
}

/** Convenience overload bundling both lookups. */
export function totalOccupancyFromState(state: GameState): {
  people: number;
  capacity: number;
  ratio: number;
} {
  return totalOccupancy(state.rooms, state.tick, state.stars, state.persons);
}

/** ROOM_ECONOMY import kept here so consumers can tree-shake via a single dep graph. */
export { ROOM_ECONOMY };

/**
 * Static stats shown in the build-menu modal and the room-detail panel.
 * Every room of a given kind has the same numbers — no seed-randomised
 * "this Büro has 4 employees, that one has 2" anymore.
 *
 * - `residents` — long-term inhabitants (Condo, Hotel). Counted as Person records.
 * - `employees` — workplace headcount. Counted as Person records.
 * - `visitors`  — peak anonymous-visitor capacity for customer-facing rooms.
 *                 0 for non-visitor kinds; use `capacity` for the always-present
 *                 raw cap (covers lobbies, transit, etc.).
 * - `capacity`  — total raw cap from `ROOM_CAPACITY`. Useful for HUD totals.
 */
export interface RoomStats {
  residents: number;
  employees: number;
  visitors: number;
  capacity: number;
}

export function getRoomStats(kind: RoomKind): RoomStats {
  const capacity = ROOM_CAPACITY[kind] ?? 0;
  return {
    residents: ROOM_RESIDENTS[kind] ?? 0,
    employees: ROOM_EMPLOYEES[kind] ?? 0,
    visitors: VISITOR_KINDS.has(kind) ? capacity : 0,
    capacity,
  };
}
