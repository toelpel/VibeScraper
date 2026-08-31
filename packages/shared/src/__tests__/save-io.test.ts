import { describe, expect, it } from "vitest";
import { SAVE_SCHEMA_VERSION } from "../constants.js";
import { SaveMigrationError, loadGameState } from "../save-io.js";

/**
 * Minimal well-formed save at a given schema version. Everything the schema
 * marks optional is deliberately left out so the migrations have to fill it.
 */
function rawSave(schemaVersion: number, extra: Record<string, unknown> = {}) {
  return {
    schemaVersion,
    seed: 1234,
    tick: 5000,
    stars: 3,
    cash: 250_000,
    rooms: [
      { id: "r1", kind: "lobby", floor: 0, x: 0 },
      { id: "r2", kind: "office", floor: 1, x: 0 },
    ],
    ...extra,
  };
}

describe("loadGameState — validation", () => {
  it("rejects a save from a newer schema than this client knows", () => {
    expect(() => loadGameState(rawSave(SAVE_SCHEMA_VERSION + 1))).toThrow(
      SaveMigrationError,
    );
  });

  it("rejects structurally invalid input", () => {
    expect(() => loadGameState({ schemaVersion: 1 })).toThrow(SaveMigrationError);
    expect(() => loadGameState(null)).toThrow(SaveMigrationError);
    expect(() => loadGameState({ ...rawSave(1), stars: 9 })).toThrow(
      SaveMigrationError,
    );
  });

  it("accepts a current-version save unchanged", () => {
    const state = loadGameState(
      rawSave(SAVE_SCHEMA_VERSION, {
        persons: [],
        techPoints: 12,
        unlockedNodes: ["com-basics"],
      }),
    );
    expect(state.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    expect(state.techPoints).toBe(12);
    expect(state.unlockedNodes).toEqual(["com-basics"]);
  });
});

describe("loadGameState — migration chain", () => {
  it("lifts a v1 save all the way to the current version", () => {
    const state = loadGameState(rawSave(1));
    expect(state.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
  });

  it("fills every field the chain is responsible for", () => {
    const state = loadGameState(rawSave(1));
    expect(state.persons).toEqual([]);
    expect(state.unlockedNodes).toEqual([]);
    expect(state.wedding).toBeNull();
    expect(state.completedAt).toBeNull();
    expect(state.memories).toEqual([]);
    expect(Array.isArray(state.seenQuests)).toBe(true);
  });

  it("grants v2→v3 catch-up tech-points from stars and quests", () => {
    // 5 base + 2 per completed quest + 4 per star above the first.
    const state = loadGameState(
      rawSave(2, { stars: 3, completedQuests: ["first-office", "move-people"] }),
    );
    expect(state.techPoints).toBe(5 + 2 * 2 + 4 * 2);
    expect(state.starTechRewardsClaimed).toEqual([1, 2, 3]);
  });

  it("does not hand out catch-up points twice on an already-migrated save", () => {
    const once = loadGameState(rawSave(2, { completedQuests: ["first-office"] }));
    const twice = loadGameState({ ...once, schemaVersion: SAVE_SCHEMA_VERSION });
    expect(twice.techPoints).toBe(once.techPoints);
  });

  it("backfills seenQuests with the frozen v5 baseline, not the live catalog", () => {
    const state = loadGameState(rawSave(5));
    // The baseline is a frozen snapshot; quests added after v6 must NOT be in
    // it, otherwise they would retroactively pay out for legacy saves.
    expect(state.seenQuests).toContain("first-office");
    expect(state.seenQuests).toContain("shadow-night-peak");
    expect(state.seenQuests).toHaveLength(13);
  });

  it("preserves an existing seenQuests list instead of overwriting it", () => {
    const state = loadGameState(rawSave(5, { seenQuests: ["only-this-one"] }));
    expect(state.seenQuests).toEqual(["only-this-one"]);
  });

  it("carries player-owned data through untouched", () => {
    const state = loadGameState(rawSave(1, { cash: 999, tick: 4242, seed: 77 }));
    expect(state.cash).toBe(999);
    expect(state.tick).toBe(4242);
    expect(state.seed).toBe(77);
    expect(state.rooms).toHaveLength(2);
    expect(state.rooms[0]).toMatchObject({ id: "r1", kind: "lobby", floor: 0, x: 0 });
  });

  it("keeps underground rooms intact across the v6→v7 bump", () => {
    const state = loadGameState(
      rawSave(6, {
        rooms: [{ id: "u1", kind: "speakeasy", floor: -2, x: 3 }],
      }),
    );
    expect(state.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    expect(state.rooms[0]).toMatchObject({ kind: "speakeasy", floor: -2 });
  });

  it("is idempotent — re-loading a migrated save changes nothing", () => {
    const first = loadGameState(rawSave(1));
    const second = loadGameState(first);
    expect(second).toEqual(first);
  });
});

/**
 * The nested schemas are deliberately permissive: a save written by a *newer*
 * build carries fields this client has never heard of, and dropping them here
 * would silently destroy the player's data the moment an older tab autosaves
 * over it. That forward-compatibility is load-bearing and invisible — the
 * schema reads the same whether it strips or keeps — so it gets its own test.
 * A zod bump that quietly changes the behaviour must turn this suite red.
 */
describe("loadGameState — forward compatibility with newer builds", () => {
  const FUTURE = { futureField: "keep-me", futureNested: { a: 1 } };

  it("keeps unknown fields on events", () => {
    const state = loadGameState(
      rawSave(SAVE_SCHEMA_VERSION, {
        events: [
          {
            id: "e1",
            kind: "fire",
            startTick: 10,
            durationMin: 90,
            title: "Feuer",
            blurb: "…",
            icon: "🔥",
            incomeMul: 0.55,
            ...FUTURE,
          },
        ],
      }),
    );
    expect(state.events?.[0]).toMatchObject(FUTURE);
  });

  it("keeps unknown fields on persons", () => {
    const state = loadGameState(
      rawSave(SAVE_SCHEMA_VERSION, {
        persons: [
          {
            id: "p1",
            name: "Mara B.",
            archetype: "artist",
            homeRoomId: "r2",
            workRoomId: null,
            role: "resident",
            lifeStage: "adult",
            arrivedTick: 100,
            leavesTick: null,
            hasPet: true,
            color: 0xf5c451,
            bestFriendId: null,
            ...FUTURE,
          },
        ],
      }),
    );
    expect(state.persons?.[0]).toMatchObject(FUTURE);
  });

  it("keeps unknown fields on wedding and memories", () => {
    const state = loadGameState(
      rawSave(SAVE_SCHEMA_VERSION, {
        wedding: {
          cathedralId: "c1",
          startTick: 1,
          endTick: 2,
          phase: "completed",
          guestPersonIds: [],
          ...FUTURE,
        },
        memories: [
          { id: "m1", tick: 3, title: "Hochzeit", image: "data:,", ...FUTURE },
        ],
      }),
    );
    expect(state.wedding).toMatchObject(FUTURE);
    expect(state.memories?.[0]).toMatchObject(FUTURE);
  });

  it("still strips unknown fields at the top level", () => {
    // Only the nested schemas passthrough. The top level stays strict, so a
    // stray key cannot smuggle itself into GameState and confuse the sim.
    const state = loadGameState(rawSave(SAVE_SCHEMA_VERSION, FUTURE));
    expect(state).not.toHaveProperty("futureField");
  });

  it("survives a full round-trip through the migration chain", () => {
    // The migrations spread state objects around; an unknown field must come
    // out the far end of a v1 save intact, not just out of the parse step.
    const state = loadGameState(
      rawSave(1, {
        events: [
          {
            id: "e1",
            kind: "vip",
            startTick: 1,
            durationMin: 60,
            title: "VIP",
            blurb: "…",
            icon: "⭐",
            incomeMul: 1.2,
            ...FUTURE,
          },
        ],
      }),
    );
    expect(state.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    expect(state.events?.[0]).toMatchObject(FUTURE);
  });
});
