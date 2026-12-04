import { describe, expect, it } from "vitest";
import { ACHIEVEMENTS, earnedAchievements, getAchievement } from "../achievements.js";
import { createInitialState, NEW_TOWER_START_TICK } from "../game-state.js";
import { createFounderState, FOUNDERS } from "../scenarios.js";

describe("achievements", () => {
  it("has unique ids", () => {
    const ids = ACHIEVEMENTS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("awards nothing to a brand-new tower", () => {
    // Anything earned by a lone lobby would toast on the first tick of every
    // player's very first game.
    expect(earnedAchievements(createInitialState(1))).toEqual([]);
    for (const f of FOUNDERS) expect(earnedAchievements(createFounderState(f, 1)), f.id).toEqual([]);
  });

  it("awards star tiers cumulatively", () => {
    const state = createInitialState(1);
    state.stars = 3;
    const earned = earnedAchievements(state);
    expect(earned).toContain("stars-2");
    expect(earned).toContain("stars-3");
    expect(earned).not.toContain("stars-4");
  });

  it("gives Treppenhaus-Held only without an elevator", () => {
    const state = createInitialState(1);
    state.stars = 2;
    expect(earnedAchievements(state)).toContain("stairs-only");
    state.rooms.push({ id: "elevator-shaft-1", kind: "elevator-shaft", floor: 1, x: 0 });
    expect(earnedAchievements(state)).not.toContain("stairs-only");
  });

  it("bounds Blitzstart by days played, not by the calendar tick", () => {
    const state = createInitialState(1);
    state.stars = 3;
    state.tick = NEW_TOWER_START_TICK + 40 * 1440;
    expect(earnedAchievements(state)).toContain("speed-3");
    state.tick += 1;
    expect(earnedAchievements(state)).not.toContain("speed-3");
  });

  it("ties Eisern to the founder, not just the star count", () => {
    const plain = createInitialState(1);
    plain.stars = 3;
    expect(earnedAchievements(plain)).not.toContain("iron-will");
    const iron = createFounderState(FOUNDERS.find((f) => f.id === "eisern")!, 1);
    iron.stars = 3;
    expect(earnedAchievements(iron)).toContain("iron-will");
  });

  it("needs a real tower for a vibe achievement", () => {
    const state = createInitialState(1);
    for (let i = 0; i < 8; i++) state.rooms.push({ id: `office-${i}`, kind: "office", floor: 1, x: i * 2 });
    // Clearly corporate — but still a 1★ sketch.
    expect(earnedAchievements(state)).not.toContain("vibe-corporate");
    state.stars = 2;
    expect(earnedAchievements(state)).toContain("vibe-corporate");
    expect(getAchievement("vibe-corporate")?.group).toBe("Charakter");
  });
});
