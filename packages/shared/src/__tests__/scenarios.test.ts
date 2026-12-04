import { describe, expect, it } from "vitest";
import { SAVE_SCHEMA_VERSION } from "../constants.js";
import { createInitialState } from "../game-state.js";
import { hasSupport, ROOM_SPECS } from "../rooms.js";
import { loadGameState } from "../save-io.js";
import {
  applyScenarioIncome,
  computeTowerScore,
  createFounderState,
  createScenarioState,
  dailyChallenge,
  evaluateScenario,
  FOUNDERS,
  generateChallenge,
  getScenario,
  objectiveProgress,
  plotBounds,
  resolveScenarioDef,
  scenarioDaysLeft,
  scenarioMedal,
  scenarioPlacementError,
  SCENARIOS,
  type ScenarioDef,
} from "../scenarios.js";
import { getTechNode } from "../tech-tree.js";

const DAY = 24 * 60;

describe("scenario catalog", () => {
  it("has unique ids and coherent medal thresholds", () => {
    const ids = SCENARIOS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of SCENARIOS) {
      expect(s.medals.goldDays).toBeLessThan(s.medals.silverDays);
      if (s.rules.timeLimitDays !== undefined) {
        // A silver medal that can only be earned after the deadline is a lie.
        expect(s.medals.silverDays).toBeLessThanOrEqual(s.rules.timeLimitDays);
      }
      expect(s.objectives.length).toBeGreaterThan(0);
    }
  });

  it("never starts with an objective already met", () => {
    // A goal that shows a green tick on day one teaches the player nothing
    // and makes the tracker look broken.
    for (const s of SCENARIOS) {
      const state = createScenarioState(s, 1);
      for (const o of s.objectives) {
        expect(objectiveProgress(o, state).done, `${s.id}: ${o.kind}`).toBe(false);
      }
    }
  });

  it("only references tech nodes that exist", () => {
    for (const s of SCENARIOS) {
      for (const id of s.startingNodes ?? []) expect(getTechNode(id), `${s.id}: ${id}`).toBeDefined();
    }
  });

  it("never requires a room kind its own rules ban", () => {
    for (const s of SCENARIOS) {
      const banned = new Set(s.rules.bannedKinds ?? []);
      for (const o of s.objectives) {
        if (o.kind === "rooms") expect(banned.has(o.roomKind), s.id).toBe(false);
        // 2★ and up need an office and a condo — banning either makes a
        // star objective unwinnable.
        if (o.kind === "stars" && o.target >= 2) {
          expect(banned.has("office"), s.id).toBe(false);
          expect(banned.has("condo"), s.id).toBe(false);
        }
      }
    }
  });

  it("places starting rooms without overlaps and inside the scenario's own plot", () => {
    for (const s of SCENARIOS) {
      const state = createScenarioState(s, 1);
      const cells = new Set<string>();
      for (const r of state.rooms) {
        const spec = ROOM_SPECS[r.kind];
        if (r.id !== "lobby-0") {
          expect(scenarioPlacementError(s.rules, r.kind, r.floor, r.x), `${s.id}: ${r.id}`).toBeNull();
          // An inherited tower must obey the same structural rule the player does.
          expect(hasSupport(state.rooms, r.kind, r.floor, r.x, r.id), `${s.id}: ${r.id} floats`).toBe(true);
        }
        for (let dx = 0; dx < spec.width; dx++) {
          for (let dy = 0; dy < spec.height; dy++) {
            const key = `${r.floor + dy}:${r.x + dx}`;
            expect(cells.has(key), `${s.id}: overlap at ${key}`).toBe(false);
            cells.add(key);
          }
        }
      }
    }
  });
});

describe("createScenarioState", () => {
  it("applies the rules and freezes them into the save", () => {
    const def = getScenario("wochenend-imperium")!;
    const state = createScenarioState(def, 42);
    expect(state.cash).toBe(900_000);
    expect(state.techPoints).toBe(12);
    expect(state.unlockedNodes).toEqual(["com-shop", "hos-rest"]);
    expect(state.scenario?.status).toBe("running");
    expect(state.scenario?.startTick).toBe(state.tick);
    // A copy, not a reference — rebalancing the catalog later must not
    // change a run that is already underway.
    expect(state.scenario?.rules).not.toBe(def.rules);
    expect(state.scenario?.rules).toEqual(def.rules);
  });

  it("survives a save round-trip", () => {
    const state = createScenarioState(getScenario("fussabdruck")!, 7);
    const loaded = loadGameState(JSON.parse(JSON.stringify(state)));
    expect(loaded.scenario).toEqual(state.scenario);
  });

  it("migrates a v7 sandbox save to a null scenario", () => {
    const v7 = { ...createInitialState(1), schemaVersion: 7 } as Record<string, unknown>;
    delete v7.scenario;
    const loaded = loadGameState(JSON.parse(JSON.stringify(v7)));
    expect(loaded.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    expect(loaded.scenario).toBeNull();
  });
});

describe("placement rules", () => {
  it("centres a width-limited plot on the lobby", () => {
    expect(plotBounds(8)).toEqual({ min: -4, max: 4 });
    const rules = { maxWidth: 8 };
    expect(scenarioPlacementError(rules, "office", 1, -4)).toBeNull();
    expect(scenarioPlacementError(rules, "office", 1, 2)).toBeNull(); // cells 2,3
    expect(scenarioPlacementError(rules, "office", 1, 3)).not.toBeNull(); // cell 4 is outside
    expect(scenarioPlacementError(rules, "office", 1, -5)).not.toBeNull();
  });

  it("counts a tall room's top floor against the height cap", () => {
    const rules = { maxFloor: 3 };
    expect(scenarioPlacementError(rules, "office", 3, 0)).toBeNull();
    expect(scenarioPlacementError(rules, "office", 4, 0)).not.toBeNull();
    // Cinema is two floors tall: floor 3 would reach floor 4.
    expect(scenarioPlacementError(rules, "cinema", 3, 0)).not.toBeNull();
    expect(scenarioPlacementError(rules, "cinema", 2, 0)).toBeNull();
  });

  it("enforces bans and the underground rule, and is a no-op without rules", () => {
    expect(scenarioPlacementError({ bannedKinds: ["office"] }, "office", 1, 0)).not.toBeNull();
    expect(scenarioPlacementError({ bannedKinds: ["office"] }, "condo", 1, 0)).toBeNull();
    expect(scenarioPlacementError({ noUnderground: true }, "stairs", -1, 0)).not.toBeNull();
    expect(scenarioPlacementError(undefined, "office", 99, 99)).toBeNull();
  });

  it("scales only a surplus", () => {
    expect(applyScenarioIncome(100, { incomeMul: 2 })).toBe(200);
    expect(applyScenarioIncome(-100, { incomeMul: 2 })).toBe(-100);
    expect(applyScenarioIncome(100, undefined)).toBe(100);
  });
});

describe("verdict", () => {
  // A fixture rather than a catalog entry: rebalancing a real scenario must
  // not break the tests of the verdict logic.
  const def: ScenarioDef = {
    id: "fixture",
    title: "Fixture",
    icon: "🧪",
    tagline: "",
    intro: [],
    epilogue: "",
    difficulty: 1,
    rules: { timeLimitDays: 30 },
    objectives: [
      { kind: "stars", target: 2 },
      { kind: "cash", target: 500_000 },
    ],
    medals: { goldDays: 14, silverDays: 21 },
  };

  it("keeps running while goals are open and time remains", () => {
    const state = createScenarioState(def, 1);
    expect(evaluateScenario(state)).toBe("running");
    expect(scenarioDaysLeft(state.scenario!, state.tick)).toBe(30);
  });

  it("wins once every objective is met, and awards medals by speed", () => {
    const state = createScenarioState(def, 1);
    state.stars = 2;
    state.cash = 500_000;
    state.tick += 10 * DAY;
    expect(evaluateScenario(state)).toBe("won");
    state.scenario!.status = "won";
    state.scenario!.endTick = state.tick;
    expect(scenarioMedal(state.scenario!)).toBe("gold");
    state.scenario!.endTick = state.scenario!.startTick + 18 * DAY;
    expect(scenarioMedal(state.scenario!)).toBe("silver");
    state.scenario!.endTick = state.scenario!.startTick + 29 * DAY;
    expect(scenarioMedal(state.scenario!)).toBe("bronze");
  });

  it("loses at the deadline — but a win on the deadline tick still counts", () => {
    const state = createScenarioState(def, 1);
    state.tick += 30 * DAY;
    expect(evaluateScenario(state)).toBe("lost");
    state.stars = 2;
    state.cash = 500_000;
    expect(evaluateScenario(state)).toBe("won");
  });

  it("never revisits a decided run", () => {
    const state = createScenarioState(def, 1);
    state.scenario!.status = "lost";
    state.stars = 2;
    state.cash = 9_999_999;
    expect(evaluateScenario(state)).toBe("lost");
    expect(scenarioMedal(state.scenario!)).toBeNull();
  });

  it("returns null for a sandbox tower", () => {
    expect(evaluateScenario(createInitialState(1))).toBeNull();
  });

  it("reports floors 1-based, matching the UI", () => {
    const state = createInitialState(1);
    state.rooms.push({ id: "office-1", kind: "office", floor: 4, x: 0 });
    const p = objectiveProgress({ kind: "floors", target: 5 }, state);
    expect(p.done).toBe(true);
    expect(p.readout).toBe("5 / 5");
  });
});

describe("resolveScenarioDef", () => {
  it("finds catalog, daily and generated scenarios by their saved id", () => {
    expect(resolveScenarioDef("erbschaft")?.id).toBe("erbschaft");
    expect(resolveScenarioDef("daily-2026-12-04")).toEqual(dailyChallenge("2026-12-04"));
    expect(resolveScenarioDef(generateChallenge(4711).id)).toEqual(generateChallenge(4711));
    expect(resolveScenarioDef("founder-erbin")).toBeUndefined();
  });

  it("marks inherited rooms so they refund nothing", () => {
    const state = createScenarioState(getScenario("erbschaft")!, 1);
    expect(state.scenario?.seededRoomIds?.length).toBe(state.rooms.length - 1);
    expect(createScenarioState(getScenario("fussabdruck")!, 1).scenario?.seededRoomIds).toBeUndefined();
  });
});

describe("founders", () => {
  it("keeps Klassisch a plain sandbox save", () => {
    const state = createFounderState(FOUNDERS[0]!, 3);
    expect(state.scenario ?? null).toBeNull();
    expect({ ...state, seenQuests: [] }).toEqual(createInitialState(3));
    // Fresh towers have seen the whole catalog — nothing gets grandfathered.
    expect(state.seenQuests?.length).toBeGreaterThan(10);
  });

  it("applies the trade-off and never ends the run", () => {
    const erbin = FOUNDERS.find((f) => f.id === "erbin")!;
    const state = createFounderState(erbin, 3);
    expect(state.cash).toBe(1_600_000);
    expect(state.scenario?.rules.incomeMul).toBe(0.9);
    // `[].every()` is true — without the guard an objective-less tower
    // would be "won" on its first tick.
    state.stars = 5;
    expect(evaluateScenario(state)).toBe("running");
  });

  it("gives every founder a real trade-off", () => {
    for (const f of FOUNDERS.slice(1)) {
      expect(Object.keys(f.rules).length, f.id).toBeGreaterThanOrEqual(2);
    }
  });
});

describe("generated challenges", () => {
  it("is deterministic per seed and differs between seeds", () => {
    expect(generateChallenge(1234)).toEqual(generateChallenge(1234));
    const titles = new Set(Array.from({ length: 40 }, (_, i) => generateChallenge(i + 1).tagline));
    expect(titles.size).toBeGreaterThan(10);
  });

  it("gives everyone the same daily", () => {
    expect(dailyChallenge("2026-12-04")).toEqual(dailyChallenge("2026-12-04"));
    expect(dailyChallenge("2026-12-04").id).toBe("daily-2026-12-04");
    expect(dailyChallenge("2026-12-05").id).not.toBe(dailyChallenge("2026-12-04").id);
  });

  it("never generates a contradictory or unwinnable challenge", () => {
    for (let seed = 1; seed <= 500; seed++) {
      const c = generateChallenge(seed);
      const banned = new Set(c.rules.bannedKinds ?? []);
      expect(banned.has("office") || banned.has("condo"), `seed ${seed}`).toBe(false);
      expect(c.medals.goldDays).toBeLessThan(c.medals.silverDays);
      expect(c.medals.silverDays).toBeLessThanOrEqual(c.rules.timeLimitDays!);
      const dayOne = createScenarioState(c, seed);
      for (const o of c.objectives) {
        expect(objectiveProgress(o, dayOne).done, `seed ${seed}: ${o.kind}`).toBe(false);
        if (o.kind === "floors" && c.rules.maxFloor !== undefined) {
          expect(o.target, `seed ${seed}`).toBeLessThanOrEqual(c.rules.maxFloor + 1);
        }
        if (o.kind === "rooms") expect(banned.has(o.roomKind), `seed ${seed}`).toBe(false);
      }
    }
  });
});

describe("tower score", () => {
  it("grows with progress and caps the cash contribution", () => {
    const fresh = computeTowerScore(createInitialState(1));
    const rich = createInitialState(1);
    rich.cash = 1e12;
    const richScore = computeTowerScore(rich);
    expect(richScore.parts.find((p) => p.label === "Kasse")!.points).toBe(1500);
    const starred = createInitialState(1);
    starred.stars = 5;
    starred.completedAt = 123;
    expect(computeTowerScore(starred).total).toBeGreaterThan(fresh.total + 5000);
    expect(fresh.grade).toBe("D");
  });
});
