import type { WorldEvent } from "./events.js";
import type { Person } from "./persons.js";
import type { RoomKind } from "./rooms.js";
import type { ScenarioState } from "./scenarios.js";
import { STARTING_TECH_POINTS } from "./tech-tree.js";
import type { WeddingState } from "./wedding.js";

/**
 * A snapshot in the player's auto-album, added in schema v5. Photo Mode
 * either generates these manually (shutter button) or the sim itself
 * captures them at narrative beats — quest-complete, star-up, the first
 * cathedral wedding. Image data is a downscaled base64 PNG (≤ 96 KB),
 * the album is FIFO-capped so saves don't balloon.
 */
export interface MemoryEntry {
  id: string;
  /** Sim-tick when the snapshot was taken. */
  tick: number;
  /** Short headline shown under the thumbnail. */
  title: string;
  /** Optional flavor blurb for the lightbox. */
  blurb?: string;
  /** Base64 data URL — `data:image/png;base64,…`. Downscaled to ~640×360. */
  image: string;
  /**
   * Pinned memories survive the FIFO cap. Star-ups + first cathedral
   * wedding pin themselves so the highlight reel survives long runs.
   */
  pinned?: boolean;
}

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
  /**
   * IDs of quests the player has already encountered in the catalog. New
   * quests added to {@link QUESTS} after a save was created are NOT in here
   * — on first eval they get pushed in, and if their condition happens to
   * already be satisfied, they're silently grandfathered into
   * {@link completedQuests} without payout or toast. Prevents post-update
   * reward floods when the catalog grows. Added in schema v6.
   */
  seenQuests?: string[];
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
  /**
   * Player-curated and auto-captured snapshots. FIFO with pinned-protection;
   * see {@link MEMORY_CAP}. Added in schema v5.
   */
  memories?: MemoryEntry[];
  /**
   * Map roomId → sim-tick at which a resident moved out. The room's residence
   * slot is held empty for {@link VACATED_COOLDOWN_TICKS} before a fresh
   * tenant is allowed to spawn. Turns a chronically unhappy move-out into a
   * *real* loss of rent rather than a free instant respawn — the player has
   * time to actually fix the underlying problem.
   *
   * Optional / additive — older saves migrate transparently with `{}`.
   */
  vacatedRoomCooldowns?: Record<string, number>;
  /**
   * The scenario / challenge this tower is being played under, or null for
   * a plain sandbox tower. Rules and objectives are frozen into the save at
   * the start of the run — see `scenarios.ts`. Added in schema v8.
   */
  scenario?: ScenarioState | null;
}

/** Soft cap on `state.memories` — the oldest non-pinned entry is dropped. */
export const MEMORY_CAP = 24;

/**
 * After a resident moves out of unhappiness, this many sim-ticks must pass
 * before that room can host a new tenant. Tuned so the player gets ~3 sim-
 * days of "empty apartment, no rent" to react — long enough to feel like a
 * loss, short enough that the tower self-heals once the cause is removed.
 */
export const VACATED_COOLDOWN_TICKS = 3 * 1440;

/**
 * New towers open on a fresh spring morning rather than at the year's
 * literal first tick. Tick 0 maps to Spring · Erstmond · Tag 1 — which
 * coincides with the New-Year holiday and would fire a celebration
 * banner the moment a new game starts. Day 8 is the second Monday of
 * spring: same season feel, no holiday, clean slate.
 *
 * …and at 07:00 rather than midnight: the first thing a new player sees
 * is a morning skyline, and the first office starts earning an hour later
 * instead of sleeping through eight dark hours at a tenth of its rent.
 *
 * 7 days × 24 h × 60 min/h + 7 h × 60 min = 10500 ticks.
 */
export const NEW_TOWER_START_TICK = 7 * 24 * 60 + 7 * 60;

export function createInitialState(seed: number = Date.now()): GameState {
  return {
    schemaVersion: 8,
    seed,
    tick: NEW_TOWER_START_TICK,
    stars: 1,
    cash: 1_000_000,
    rooms: [
      { id: "lobby-0", kind: "lobby", floor: 0, x: 0 },
    ],
    events: [],
    completedQuests: [],
    // A fresh tower hasn't seen any quests yet — `evaluateQuests` will
    // populate this on first run. Nothing to grandfather since the lobby
    // alone meets no quest condition.
    seenQuests: [],
    persons: [],
    techPoints: STARTING_TECH_POINTS,
    unlockedNodes: [],
    starTechRewardsClaimed: [1],
    wedding: null,
    completedAt: null,
    memories: [],
    scenario: null,
  };
}

/**
 * Append a memory to the album, FIFO-capped at {@link MEMORY_CAP}, with
 * pinned memories surviving eviction. Mutates and returns the array — the
 * caller is responsible for replacing the field on `state` so reactivity
 * triggers downstream.
 */
export function pushMemory(
  current: MemoryEntry[] | undefined,
  entry: MemoryEntry,
): MemoryEntry[] {
  const next = [...(current ?? []), entry];
  if (next.length <= MEMORY_CAP) return next;
  // Drop oldest non-pinned. Walk from the front until we find one to evict.
  for (let i = 0; i < next.length; i++) {
    if (!next[i]!.pinned) {
      next.splice(i, 1);
      break;
    }
  }
  // If everything is pinned (unlikely — auto-capture only pins ~3 events),
  // drop the oldest pinned to honor the cap and keep the album bounded.
  if (next.length > MEMORY_CAP) next.shift();
  return next;
}
