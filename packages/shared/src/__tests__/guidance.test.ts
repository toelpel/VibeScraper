import { describe, expect, it } from "vitest";
import { gradeFor } from "../commute.js";
import { computeDemand } from "../demand.js";
import { ROOM_ECONOMY } from "../economy.js";
import { describeEventEffect, type WorldEvent } from "../events.js";
import { floorLabel, floorShort } from "../floor-label.js";
import { createInitialState } from "../game-state.js";
import { isQuestComplete, questProgress, QUESTS } from "../quests.js";

describe("floorLabel", () => {
  it("names the ground floor, upper floors 1-based and basements", () => {
    expect(floorLabel(0)).toBe("EG");
    expect(floorLabel(1)).toBe("Etage 2");
    // Index 9 is what the goal "Etage 10 erreichen" asks for.
    expect(floorLabel(9)).toBe("Etage 10");
    expect(floorLabel(-1)).toBe("U1");
    expect(floorLabel(-4)).toBe("U4");
    expect(floorShort(0)).toBe("EG");
    expect(floorShort(4)).toBe("5");
    expect(floorShort(-2)).toBe("U2");
  });
});

describe("all-of-rooms quests", () => {
  const versorgung = QUESTS.find((q) => q.id === "food-and-retail")!;
  const wende = QUESTS.find((q) => q.id === "eco-pivot")!;

  it("is not satisfied by two rooms of the same kind", () => {
    const state = createInitialState(1);
    state.rooms.push({ id: "shop-1", kind: "shop", floor: 1, x: 0 }, { id: "shop-2", kind: "shop", floor: 1, x: 2 });
    expect(isQuestComplete(versorgung, state)).toBe(false);
    expect(questProgress(versorgung, state)).toBe(0.5);
    state.rooms.push({ id: "restaurant-1", kind: "restaurant", floor: 2, x: 0 });
    expect(isQuestComplete(versorgung, state)).toBe(true);
    expect(questProgress(versorgung, state)).toBe(1);
  });

  it("needs both a garden and a charger for Grüne Wende", () => {
    const state = createInitialState(1);
    state.rooms.push({ id: "ev-1", kind: "ev-charger", floor: 1, x: 0 }, { id: "ev-2", kind: "ev-charger", floor: 1, x: 1 });
    expect(isQuestComplete(wende, state)).toBe(false);
    state.rooms.push({ id: "g-1", kind: "rooftop-garden", floor: 2, x: 0 });
    expect(isQuestComplete(wende, state)).toBe(true);
  });
});

describe("first hints", () => {
  it("leads with Büro, then Condo, on an empty plot — not with an elevator", () => {
    const tips = computeDemand(createInitialState(1));
    expect(tips.map((t) => t.id)).toEqual(["first-office", "first-condo"]);
  });

  it("keeps each first step until it is actually done", () => {
    const state = createInitialState(1);
    state.rooms.push({ id: "office-1", kind: "office", floor: 1, x: 0 });
    const ids = computeDemand(state).map((t) => t.id);
    expect(ids).not.toContain("first-office");
    expect(ids).toContain("first-condo");
    // A room above the ground floor without stairs or a shaft.
    expect(ids).toContain("need-transport");
  });

  it("quotes the net income from ROOM_ECONOMY", () => {
    const office = computeDemand(createInitialState(1)).find((t) => t.id === "first-office")!;
    const e = ROOM_ECONOMY.office;
    expect(office.expectedGain).toBe(`+$${e.rent - e.maintenance}/min`);
  });

  it("never suggests building a room the tech tree has not unlocked", () => {
    const state = createInitialState(1);
    state.rooms.push(
      { id: "office-1", kind: "office", floor: 0, x: 1 },
      { id: "condo-1", kind: "condo", floor: 0, x: 3 },
    );
    state.persons = Array.from({ length: 12 }, (_, i) => ({
      id: `p${i}`, name: "A B", archetype: "x", homeRoomId: "condo-1", workRoomId: null,
      role: "resident" as const, lifeStage: "adult" as const, arrivedTick: 0, leavesTick: null,
      hasPet: false, color: 0, bestFriendId: null,
    }));
    const tips = computeDemand(state);
    for (const t of tips) {
      if (t.suggestedRoomKind) expect(["office", "condo", "stairs", "elevator-shaft", "lobby"]).toContain(t.suggestedRoomKind);
    }
    // Exactly one research pointer instead of a wall of locked suggestions.
    const locked = tips.filter((t) => t.techNodeId);
    expect(locked).toHaveLength(1);
    expect(locked[0]!.body).toContain("Tech-Tree");
  });
});

describe("commute grades", () => {
  it("stop calling a commute good where happiness starts to drop", () => {
    expect(gradeFor(29)).toBe("excellent");
    expect(gradeFor(59)).toBe("good");
    expect(gradeFor(60)).toBe("ok");
    expect(gradeFor(90)).toBe("bad");
    expect(gradeFor(120)).toBe("terrible");
  });
});

describe("event chips", () => {
  it("show the room effect combined with the tower-wide one", () => {
    const e = {
      id: "e", kind: "inspector", startTick: 0, durationMin: 60, title: "", blurb: "", icon: "",
      incomeMul: 0.78, roomMul: { office: 0.7 }, severity: "negative",
    } as unknown as WorldEvent;
    const labels = describeEventEffect(e).map((c) => c.label);
    // 0.78 × 0.7 = 0.546 → −45 %, not the bare −30 % of the room factor.
    expect(labels).toContain("-45 % Büros");
  });
});
