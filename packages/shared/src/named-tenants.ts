import type { PlacedRoom } from "./game-state.js";
import type { RoomKind } from "./rooms.js";

export interface NamedTenant {
  id: string;
  roomId: string;
  name: string;
  archetype: string;
}

const FIRST_NAMES = [
  "Mara", "Jonas", "Lina", "Theo", "Noa", "Elias", "Yara", "Finn",
  "Aiko", "Ravi", "Sofia", "Luca", "Zoe", "Amir", "Helene", "Oskar",
  "Nora", "Mateo", "Anouk", "Kai", "Leni", "Liam", "Mila", "Rafael",
  "Beatrice", "Vicente", "Ida", "Kenzo", "Chiara", "Bastian",
];

const LAST_INITIALS = ["A", "B", "C", "E", "F", "G", "H", "K", "L", "M", "N", "P", "R", "S", "T", "V", "W", "Z"];

const ARCHETYPES = [
  "Engineer",
  "Journalist",
  "Artist",
  "Founder",
  "Composer",
  "Chef",
  "Architect",
  "Retiree",
  "Therapist",
  "DJ",
  "Researcher",
  "Designer",
];

/** Room kinds that carry "named residents" as the Living Stories seed. */
const HOSTING: RoomKind[] = ["condo", "hotel", "office"];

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

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministically assigns a named tenant to ~25% of "hosting" rooms.
 * Seeded by (game seed XOR room.id) so the same save always produces the
 * same list, survives reloads, and evolves sensibly as new rooms are built.
 */
export function generateTenantsForRooms(rooms: PlacedRoom[], seed: number): NamedTenant[] {
  const out: NamedTenant[] = [];
  for (const r of rooms) {
    if (!HOSTING.includes(r.kind)) continue;
    const roomSeed = (seed ^ hashString(r.id)) >>> 0;
    const rng = mulberry32(roomSeed);
    if (rng() > 0.25) continue;
    const first = FIRST_NAMES[Math.floor(rng() * FIRST_NAMES.length)]!;
    const initial = LAST_INITIALS[Math.floor(rng() * LAST_INITIALS.length)]!;
    const archetype = ARCHETYPES[Math.floor(rng() * ARCHETYPES.length)]!;
    out.push({
      id: `${r.id}:tenant`,
      roomId: r.id,
      name: `${first} ${initial}.`,
      archetype,
    });
  }
  return out;
}
