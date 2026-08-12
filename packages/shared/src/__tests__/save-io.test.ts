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
