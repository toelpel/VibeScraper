import type { WorldEvent } from "./events.js";
import type { Person } from "./persons.js";
import type { RoomKind } from "./rooms.js";
import { STARTING_TECH_POINTS } from "./tech-tree.js";
import type { WeddingState } from "./wedding.js";

export type TowerStars = 1 | 2 | 3 | 4 | 5;

export interface PlacedRoom {
  id: string;
  kind: RoomKind;
  /** Floor index; 0 = ground. */
  floor: number;
  /** Leftmost cell index on that floor (can be negative). */
  x: number;
}

export interface GameState {
  schemaVersion: number;
  /** Deterministic seed for any RNG. */
  seed: number;
  /** Sim time in minutes since start. */
  tick: number;
  stars: TowerStars;
  cash: number;
  rooms: PlacedRoom[];
  /** Active or recently-triggered world events (pruned when expired). */
  events?: WorldEvent[];
  /** IDs of quests the player has completed (and banked the reward for). */
  completedQuests?: string[];
  /** Persistent named-tenant population — added in schema v2. */
  persons?: Person[];
  /** Spendable tech-tree currency — added in schema v3. */
  techPoints?: number;
  /** IDs of tech-tree nodes the player has researched — added in v3. */
  unlockedNodes?: string[];
  /** Star tiers we've already paid out tech points for (avoid double-credit). */
  starTechRewardsClaimed?: number[];
  /**
   * The wedding currently scheduled / underway in the Cathedral, or null.
   * Added in schema v4. The first wedding to reach `phase === "completed"`
   * also sets `completedAt`; subsequent weddings reuse this slot but don't
   * change the win-stamp.
   */
  wedding?: WeddingState | null;
  /**
   * Sim-tick at which the player won (first wedding completed). Once set
   * it never changes — the player can keep playing, but the badge persists
   * on saves. Added in schema v4.
   */
  completedAt?: number | null;
}

export function createInitialState(seed: number = Date.now()): GameState {
  return {
    schemaVersion: 4,
    seed,
    tick: 0,
    stars: 1,
    cash: 1_000_000,
    rooms: [
      { id: "lobby-0", kind: "lobby", floor: 0, x: 0 },
    ],
    events: [],
    completedQuests: [],
    persons: [],
    techPoints: STARTING_TECH_POINTS,
    unlockedNodes: [],
    starTechRewardsClaimed: [1],
    wedding: null,
    completedAt: null,
  };
}
