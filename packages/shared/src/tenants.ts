import { ROOM_ECONOMY, isActive } from "./economy.js";
import type { PlacedRoom } from "./game-state.js";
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

const CAPACITY: Record<RoomKind, number> = {
  lobby: 20,
  office: 12,
  condo: 6,
  hotel: 4,
  restaurant: 30,
  shop: 15,
  housekeeping: 4,
  security: 3,
  cinema: 80,
  "party-hall": 100,
  metro: 60,
  cathedral: 120,
  stairs: 2,
  "elevator-shaft": 6,
  "rooftop-garden": 20,
  coworking: 18,
  "data-center": 4,
  "ev-charger": 8,
  warehouse: 6,
  gym: 22,
  cafe: 18,
  library: 16,
  clinic: 12,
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
  const cap = CAPACITY[room.kind] ?? 0;
  if (cap === 0) return { roomId: room.id, fill: 0, people: 0 };

  // Slow diurnal wave keyed to minutes-of-day, offset per-room so rooms
  // don't all spike at once.
  const seed = hashSeed(room.id);
  const phaseOffset = (seed % 360) * (Math.PI / 180);
  const wave = 0.5 + 0.5 * Math.sin((minutes / (24 * 60)) * Math.PI * 2 + phaseOffset);
  const base = active ? 0.35 + wave * 0.55 : 0.05 + wave * 0.1;
  const starBonus = 1 + (stars - 1) * 0.08;
  const fill = Math.max(0, Math.min(1, base * starBonus));
  return { roomId: room.id, fill, people: Math.round(fill * cap) };
}

export function totalOccupancy(rooms: PlacedRoom[], tick: number, stars: number): {
  people: number;
  capacity: number;
  ratio: number;
} {
  let people = 0;
  let capacity = 0;
  for (const r of rooms) {
    const occ = roomOccupancy(r, tick, stars);
    people += occ.people;
    capacity += CAPACITY[r.kind] ?? 0;
  }
  const ratio = capacity === 0 ? 0 : people / capacity;
  return { people, capacity, ratio };
}

/** ROOM_ECONOMY import kept here so consumers can tree-shake via a single dep graph. */
export { ROOM_ECONOMY };
