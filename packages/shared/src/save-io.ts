import { z } from "zod";
import { SAVE_SCHEMA_VERSION } from "./constants.js";
import type { GameState } from "./game-state.js";

const placedRoomSchema = z.object({
  id: z.string(),
  kind: z.string(),
  floor: z.number().int(),
  x: z.number().int(),
});

const eventSchema = z
  .object({
    id: z.string(),
    kind: z.string(),
    startTick: z.number().int(),
    durationMin: z.number().int(),
    title: z.string(),
    blurb: z.string(),
    icon: z.string(),
    incomeMul: z.number(),
  })
  .passthrough();

const personSchema = z
  .object({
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
  })
  .passthrough();

const weddingSchema = z
  .object({
    cathedralId: z.string(),
    startTick: z.number().int(),
    endTick: z.number().int(),
    phase: z.union([z.literal("scheduled"), z.literal("active"), z.literal("completed")]),
    guestPersonIds: z.array(z.string()),
  })
  .passthrough();

const memorySchema = z
  .object({
    id: z.string(),
    tick: z.number().int(),
    title: z.string(),
    blurb: z.string().optional(),
    image: z.string(),
    pinned: z.boolean().optional(),
  })
  .passthrough();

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
  return data;
}
