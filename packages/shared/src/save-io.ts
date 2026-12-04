import { z } from "zod";
import { SAVE_SCHEMA_VERSION } from "./constants.js";
import type { GameState } from "./game-state.js";

/**
 * Quest IDs that existed in the catalog at the moment v6 was introduced.
 * Used by `migrateV5ToV6` to backfill `seenQuests` for legacy saves so the
 * grandfather mechanic kicks in *only* for quests added after this version.
 *
 * DO NOT MUTATE — this is a frozen-in-time snapshot. Adding new quests to
 * the catalog later must NOT extend this list, otherwise newly-added
 * already-met quests will pay out for legacy saves instead of being
 * silently grandfathered.
 */
const QUESTS_AT_V5_BASELINE = [
  "first-office",
  "home-sweet-home",
  "move-people",
  "food-and-retail",
  "reach-3-stars",
  "eco-pivot",
  "datacenter-boom",
  "millionaire",
  "commute-30min",
  "host-wedding",
  "festive-rooftop",
  "winter-warmth",
  "shadow-night-peak",
] as const;

const placedRoomSchema = z.object({
  id: z.string(),
  kind: z.string(),
  floor: z.number().int(),
  x: z.number().int(),
});

const eventSchema = z.looseObject({
  id: z.string(),
  kind: z.string(),
  startTick: z.number().int(),
  durationMin: z.number().int(),
  title: z.string(),
  blurb: z.string(),
  icon: z.string(),
  incomeMul: z.number(),
});

const personSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  archetype: z.string(),
  homeRoomId: z.string().nullable(),
  workRoomId: z.string().nullable(),
  role: z.union([z.literal("resident"), z.literal("guest"), z.literal("employee")]),
  lifeStage: z.union([z.literal("young"), z.literal("adult"), z.literal("senior")]),
  arrivedTick: z.number().int(),
  leavesTick: z.number().int().nullable(),
  hasPet: z.boolean(),
  color: z.number().int(),
  bestFriendId: z.string().nullable(),
  happiness: z.number().int().min(0).max(100).optional(),
  unhappySinceTick: z.number().int().nullable().optional(),
});

const weddingSchema = z.looseObject({
  cathedralId: z.string(),
  startTick: z.number().int(),
  endTick: z.number().int(),
  phase: z.union([z.literal("scheduled"), z.literal("active"), z.literal("completed")]),
  guestPersonIds: z.array(z.string()),
});

const memorySchema = z.looseObject({
  id: z.string(),
  tick: z.number().int(),
  title: z.string(),
  blurb: z.string().optional(),
  image: z.string(),
  pinned: z.boolean().optional(),
});

const scenarioSchema = z.looseObject({
  id: z.string(),
  title: z.string(),
  icon: z.string(),
  rules: z.looseObject({}),
  objectives: z.array(z.looseObject({ kind: z.string() })),
  medals: z.looseObject({ goldDays: z.number(), silverDays: z.number() }),
  startTick: z.number().int(),
  status: z.union([z.literal("running"), z.literal("won"), z.literal("lost")]),
  endTick: z.number().int().nullable().optional(),
  epilogue: z.string().optional(),
});

export const gameStateSchema = z.object({
  schemaVersion: z.number().int().positive(),
  seed: z.number(),
  tick: z.number().int().nonnegative(),
  stars: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
  cash: z.number().int(),
  rooms: z.array(placedRoomSchema),
  events: z.array(eventSchema).optional().default([]),
  completedQuests: z.array(z.string()).optional().default([]),
  persons: z.array(personSchema).optional().default([]),
  techPoints: z.number().int().nonnegative().optional(),
  unlockedNodes: z.array(z.string()).optional(),
  starTechRewardsClaimed: z.array(z.number().int()).optional(),
  wedding: weddingSchema.nullable().optional(),
  completedAt: z.number().int().nullable().optional(),
  memories: z.array(memorySchema).optional(),
  seenQuests: z.array(z.string()).optional(),
  // Was missing from the schema until v8 — `z.object` strips unknown keys,
  // so every load silently reset the move-out cooldowns.
  vacatedRoomCooldowns: z.record(z.string(), z.number()).optional(),
  scenario: scenarioSchema.nullable().optional(),
});

export class SaveMigrationError extends Error {
  override name = "SaveMigrationError";
}

/**
 * Migration v1 → v2: introduces the `persons` array.
 * v1 saves have no persons; we initialize to an empty array and let the
 * sim repopulate from existing rooms on the next tick.
 */
function migrateV1ToV2(data: GameState): GameState {
  return { ...data, schemaVersion: 2, persons: data.persons ?? [] };
}

/**
 * Migration v2 → v3: introduces the tech-tree fields. Old saves were built
 * under the star-gate model, so the player likely already has rooms placed
 * that would now be tech-locked. We don't auto-unlock anything — but we do
 * grant a generous catch-up budget based on stars + completed quests so the
 * upgrade isn't punishing.
 */
function migrateV2ToV3(data: GameState): GameState {
  // 2 TP per completed quest + 4 TP per star reached above 1, plus the
  // initial 5 starting points. Generous on purpose: this is a one-time
  // backfill, not the steady-state earn rate.
  const questPoints = (data.completedQuests?.length ?? 0) * 2;
  const starPoints = Math.max(0, data.stars - 1) * 4;
  const claimed: number[] = [];
  for (let s = 1; s <= data.stars; s++) claimed.push(s);
  return {
    ...data,
    schemaVersion: 3,
    techPoints: 5 + questPoints + starPoints,
    unlockedNodes: [],
    starTechRewardsClaimed: claimed,
  };
}

/**
 * Migration v3 → v4: introduces the wedding state and the win-stamp
 * `completedAt`. Old saves had neither; we initialize both to null so the
 * Cathedral's "Hochzeit ansetzen" button shows up the moment the player
 * builds one — no bookkeeping carried over from the old run.
 */
function migrateV3ToV4(data: GameState): GameState {
  return {
    ...data,
    schemaVersion: 4,
    wedding: data.wedding ?? null,
    completedAt: data.completedAt ?? null,
  };
}

/**
 * Migration v4 → v5: introduces the photo-mode memory album. Old saves had
 * no album — the player's existing tower simply starts with an empty one.
 */
function migrateV4ToV5(data: GameState): GameState {
  return {
    ...data,
    schemaVersion: 5,
    memories: data.memories ?? [],
  };
}

/**
 * Migration v5 → v6: introduces `seenQuests` so future quest catalog
 * additions don't retroactively flood the save with cash + tech-points.
 *
 * Backfill semantics: every quest currently in the catalog is marked as
 * "seen" — including ones the player hasn't completed yet. The intent is
 * "freeze in the catalog the player has already been playing with". Only
 * NEW quests added in versions later than this migration will trigger
 * the silent-grandfather path in `evaluateQuests`.
 *
 * Side effect of this design: an early-Phase-3.3 player whose save was
 * loaded after the evergreen filler quests landed already had those
 * quests auto-completed (and rewards banked) by the bug this migration
 * shields against. We do NOT claw back those rewards — the migration
 * only stops the bleeding. The unintended payout is bounded
 * (≤ ~$1M cash, ≤ ~10 TP across 7 quests) and reversing it would feel
 * worse than letting it stand.
 */
function migrateV5ToV6(data: GameState): GameState {
  return {
    ...data,
    schemaVersion: 6,
    // Use the frozen v5-baseline list, not the current QUESTS array — see
    // QUESTS_AT_V5_BASELINE comment for why. Without this, every quest
    // added to the catalog post-v6 would pay out retroactively for
    // already-developed towers.
    seenQuests: data.seenQuests ?? [...QUESTS_AT_V5_BASELINE],
  };
}

/**
 * Migration v6 → v7: introduces the underground domain (negative floor
 * indices, 7 new underground-only room kinds: parking, storage,
 * boiler-room, workshop, laundry, speakeasy, wine-cellar). Pure additive
 * change — old saves have no underground rooms, so nothing to backfill.
 * The version bump exists so a v6 client that doesn't know about the new
 * RoomKind enum values doesn't silently mis-parse a v7 save with rooms
 * placed at floor=-1.
 */
function migrateV6ToV7(data: GameState): GameState {
  return { ...data, schemaVersion: 7 };
}

/**
 * Migration v7 → v8: introduces `scenario` (campaign scenarios, daily and
 * random challenges). Every existing tower is a sandbox tower, so the field
 * backfills to null. The bump exists so a v7 client — whose top-level schema
 * would strip the field — refuses a scenario save instead of silently
 * turning it into a rule-free sandbox on its next autosave.
 */
function migrateV7ToV8(data: GameState): GameState {
  return { ...data, schemaVersion: 8, scenario: data.scenario ?? null };
}

/**
 * Parse a raw unknown value into a validated GameState, running migrations
 * forward as schemas evolve.
 */
export function loadGameState(raw: unknown): GameState {
  const parsed = gameStateSchema.safeParse(raw);
  if (!parsed.success) {
    throw new SaveMigrationError(`invalid save shape: ${parsed.error.message}`);
  }
  let data = parsed.data as GameState;
  if (data.schemaVersion > SAVE_SCHEMA_VERSION) {
    throw new SaveMigrationError(
      `save from newer version ${data.schemaVersion} (current ${SAVE_SCHEMA_VERSION})`,
    );
  }
  if (data.schemaVersion < 2) {
    data = migrateV1ToV2(data);
  }
  if (data.schemaVersion < 3) {
    data = migrateV2ToV3(data);
  }
  if (data.schemaVersion < 4) {
    data = migrateV3ToV4(data);
  }
  if (data.schemaVersion < 5) {
    data = migrateV4ToV5(data);
  }
  if (data.schemaVersion < 6) {
    data = migrateV5ToV6(data);
  }
  if (data.schemaVersion < 7) {
    data = migrateV6ToV7(data);
  }
  if (data.schemaVersion < 8) {
    data = migrateV7ToV8(data);
  }
  return data;
}
