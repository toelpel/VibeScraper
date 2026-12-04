import type { GameState, PlacedRoom } from "./game-state.js";

/**
 * The wedding ceremony — VibeScraper's faithful nod to SimTower's defining
 * 5★ moment. Players who have built a Cathedral on the highest floor of
 * their tower can schedule a wedding; the ceremony spawns a small group of
 * named ceremonial guests, plays the Cathedral-Glow score, and on completion
 * stamps the save with `completedAt`. The first completed wedding is the
 * "win"; subsequent weddings are flavor and pay smaller cash boosts.
 *
 * Pure logic only — UI, audio and visual hooks are wired in the web app.
 */

/** Lifecycle of a single wedding instance. */
export type WeddingPhase =
  | "scheduled"   // player set the date, ceremony hasn't begun
  | "active"      // guests have arrived, bells are ringing
  | "completed";  // ceremony ended, guests are checking out

export interface WeddingState {
  /** ID of the cathedral hosting the ceremony. */
  cathedralId: string;
  /** Sim-tick when the ceremony starts (guests arrive, bells ring). */
  startTick: number;
  /** Sim-tick when the ceremony ends and the win is granted. */
  endTick: number;
  phase: WeddingPhase;
  /**
   * IDs of the ceremonial guest Person records spawned for this wedding,
   * so we can clean them up if the player demolishes the cathedral mid-vow.
   */
  guestPersonIds: string[];
}

/**
 * Default lead time between scheduling and the ceremony starting.
 * 90 sim-minutes ≈ 1.5 in-game hours — long enough that the player can
 * watch guests gather, short enough that the moment doesn't feel deferred.
 */
export const WEDDING_LEAD_TIME_MIN = 90;

/** Total ceremony length, in sim-minutes. */
export const WEDDING_DURATION_MIN = 240;

/** How many ceremonial guests spawn at the cathedral when the ceremony begins. */
export const WEDDING_GUEST_COUNT = 8;

/** Cash bonus paid out when a wedding completes (the first one also flips `completedAt`). */
export const WEDDING_PAYOUT = 500_000;

/**
 * Bonus for every wedding after the first. Deliberately small: weddings can
 * be booked back to back, and at the full payout that was a $500k faucet
 * every 5½ sim-hours.
 */
export const WEDDING_REPEAT_PAYOUT = 100_000;

/** Find a cathedral suitable for hosting a wedding (the highest one). */
export function findHostCathedral(rooms: readonly PlacedRoom[]): PlacedRoom | null {
  let best: PlacedRoom | null = null;
  for (const r of rooms) {
    if (r.kind !== "cathedral") continue;
    if (best === null || r.floor > best.floor) best = r;
  }
  return best;
}

/** Can the player schedule a wedding right now? */
export function canScheduleWedding(state: GameState): { ok: boolean; reason?: string } {
  if (state.wedding) return { ok: false, reason: "Hochzeit läuft bereits" };
  const cathedral = findHostCathedral(state.rooms);
  if (!cathedral) return { ok: false, reason: "Keine Cathedral gebaut" };
  if (state.stars < 5) return { ok: false, reason: "5★ erforderlich" };
  return { ok: true };
}

/** Build the initial WeddingState (phase="scheduled") for a fresh booking. */
export function scheduleWedding(state: GameState, currentTick: number): WeddingState | null {
  const cathedral = findHostCathedral(state.rooms);
  if (!cathedral) return null;
  return {
    cathedralId: cathedral.id,
    startTick: currentTick + WEDDING_LEAD_TIME_MIN,
    endTick: currentTick + WEDDING_LEAD_TIME_MIN + WEDDING_DURATION_MIN,
    phase: "scheduled",
    guestPersonIds: [],
  };
}

/**
 * Sim-stats summary used by the endgame modal. Pure derived data so we can
 * recompute it any time without keeping ledger counters in `state`.
 */
export interface TowerStatsSummary {
  /** In-game days since tick 0. */
  ageDays: number;
  /** Total rooms placed (including stairs and shafts). */
  roomCount: number;
  /** Highest floor index occupied (excluding ground). */
  topFloor: number;
  /** Total registered Person records. */
  personCount: number;
  /** Cash on hand at completion. */
  cash: number;
  /** Star tier reached. */
  stars: number;
  /** Tech-points earned across the run (banked + spent). Approximation: banked. */
  techPoints: number;
  /** Number of completed quests. */
  questsCompleted: number;
  /** Number of researched tech-tree nodes. */
  techNodesUnlocked: number;
}

export function summarizeTower(state: GameState): TowerStatsSummary {
  const ageDays = Math.floor(state.tick / (24 * 60));
  const topFloor = state.rooms.reduce((m, r) => (r.floor > m ? r.floor : m), 0);
  return {
    ageDays,
    roomCount: state.rooms.length,
    topFloor,
    personCount: state.persons?.length ?? 0,
    cash: state.cash,
    stars: state.stars,
    techPoints: state.techPoints ?? 0,
    questsCompleted: state.completedQuests?.length ?? 0,
    techNodesUnlocked: state.unlockedNodes?.length ?? 0,
  };
}
