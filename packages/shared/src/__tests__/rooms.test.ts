import { describe, expect, it } from "vitest";
import { EXCAVATION_COST_PER_FLOOR, GROUND_FLOOR, MIN_FLOOR } from "../constants.js";
import { ROOM_SPECS, excavationMultiplier, isLegalFloor, type RoomKind } from "../rooms.js";

const ALL_KINDS = Object.keys(ROOM_SPECS) as RoomKind[];

describe("ROOM_SPECS", () => {
  it("gives every room a positive footprint and cost", () => {
    for (const kind of ALL_KINDS) {
      const spec = ROOM_SPECS[kind];
      expect(spec.width, `${kind} width`).toBeGreaterThan(0);
      expect(spec.cost, `${kind} cost`).toBeGreaterThanOrEqual(0);
    }
  });

  it("never marks a room both underground-only and underground-forbidden", () => {
    for (const kind of ALL_KINDS) {
      const spec = ROOM_SPECS[kind];
      expect(
        spec.requiresUnderground && spec.forbidsUnderground,
        `${kind} has contradictory floor rules`,
      ).toBeFalsy();
    }
  });
});

describe("excavationMultiplier", () => {
  it("is neutral at and above ground level", () => {
    expect(excavationMultiplier(GROUND_FLOOR)).toBe(1);
    expect(excavationMultiplier(1)).toBe(1);
    expect(excavationMultiplier(40)).toBe(1);
  });

  it("adds a fixed surcharge per floor below ground", () => {
    expect(excavationMultiplier(-1)).toBeCloseTo(1 + EXCAVATION_COST_PER_FLOOR);
    expect(excavationMultiplier(-2)).toBeCloseTo(1 + 2 * EXCAVATION_COST_PER_FLOOR);
  });

  it("caps at the deepest buildable floor", () => {
    // MIN_FLOOR is the deepest the player can dig, so this is the worst case.
    expect(excavationMultiplier(MIN_FLOOR)).toBeCloseTo(2);
  });

  it("grows monotonically with depth", () => {
    for (let f = -1; f > MIN_FLOOR; f--) {
      expect(excavationMultiplier(f - 1)).toBeGreaterThan(excavationMultiplier(f));
    }
  });
});

describe("isLegalFloor", () => {
  const undergroundOnly = ALL_KINDS.filter((k) => ROOM_SPECS[k].requiresUnderground);

  it("has at least one underground-only kind to check", () => {
    expect(undergroundOnly.length).toBeGreaterThan(0);
  });

  it("keeps underground-only rooms out of the above-ground tower", () => {
    for (const kind of undergroundOnly) {
      expect(isLegalFloor(kind, 0), `${kind} at ground`).toBe(false);
      expect(isLegalFloor(kind, 5), `${kind} at floor 5`).toBe(false);
      expect(isLegalFloor(kind, -1), `${kind} at floor -1`).toBe(true);
    }
  });

  it("allows an ordinary room above ground", () => {
    expect(isLegalFloor("office", 3)).toBe(true);
    expect(isLegalFloor("condo", 0)).toBe(true);
  });

  it("honours forbidsUnderground", () => {
    const forbidden = ALL_KINDS.filter((k) => ROOM_SPECS[k].forbidsUnderground);
    for (const kind of forbidden) {
      expect(isLegalFloor(kind, -1), `${kind} at floor -1`).toBe(false);
    }
  });
});
