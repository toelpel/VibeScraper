import { describe, expect, it } from "vitest";
import {
  ROOM_ECONOMY,
  computeIncomeForTick,
  globalUndergroundMaintMul,
  isActive,
  weekendMultiplier,
} from "../economy.js";
import { ROOM_SPECS, type RoomKind } from "../rooms.js";

const DAY = 24 * 60;
/** Tick at a given hour on the first Monday. */
const monday = (hour: number) => hour * 60;
/** Same hour, but on the first Saturday (day index 5). */
const saturday = (hour: number) => 5 * DAY + hour * 60;

describe("ROOM_ECONOMY", () => {
  it("covers every room kind in ROOM_SPECS", () => {
    for (const kind of Object.keys(ROOM_SPECS) as RoomKind[]) {
      expect(ROOM_ECONOMY[kind], `missing economy for ${kind}`).toBeDefined();
    }
  });

  it("never has negative rent or maintenance", () => {
    for (const [kind, e] of Object.entries(ROOM_ECONOMY)) {
      expect(e.rent, `${kind} rent`).toBeGreaterThanOrEqual(0);
      expect(e.maintenance, `${kind} maintenance`).toBeGreaterThanOrEqual(0);
    }
  });

  it("keeps active-hour windows in a sane range", () => {
    for (const [kind, e] of Object.entries(ROOM_ECONOMY)) {
      const [start, end] = e.activeHours;
      expect(start, `${kind} start`).toBeGreaterThanOrEqual(0);
      expect(start, `${kind} start`).toBeLessThan(24);
      expect(end, `${kind} end`).toBeGreaterThan(start);
      // Windows may wrap past midnight, encoded as end > 24 (e.g. [19, 30]).
      expect(end, `${kind} end`).toBeLessThanOrEqual(30);
    }
  });
});

describe("isActive", () => {
  it("handles a plain daytime window", () => {
    // office: [8, 19]
    expect(isActive("office", 7)).toBe(false);
    expect(isActive("office", 8)).toBe(true);
    expect(isActive("office", 18)).toBe(true);
    expect(isActive("office", 19)).toBe(false);
  });

  it("handles a window that wraps past midnight", () => {
    // speakeasy: [19, 30] — i.e. 19:00 through 05:59.
    expect(isActive("speakeasy", 18)).toBe(false);
    expect(isActive("speakeasy", 19)).toBe(true);
    expect(isActive("speakeasy", 23)).toBe(true);
    expect(isActive("speakeasy", 0)).toBe(true);
    expect(isActive("speakeasy", 5)).toBe(true);
    expect(isActive("speakeasy", 6)).toBe(false);
  });

  it("treats a 24h window as always active", () => {
    for (let h = 0; h < 24; h++) {
      expect(isActive("condo", h), `hour ${h}`).toBe(true);
    }
  });
});

describe("weekendMultiplier", () => {
  it("is neutral on weekdays", () => {
    expect(weekendMultiplier("office", monday(10))).toBe(1);
    expect(weekendMultiplier("party-hall", monday(20))).toBe(1);
  });

  it("drops offices and lifts nightlife on weekends", () => {
    expect(weekendMultiplier("office", saturday(10))).toBeLessThan(1);
    expect(weekendMultiplier("party-hall", saturday(20))).toBeGreaterThan(1);
  });

  it("is neutral for kinds without a weekend modifier", () => {
    expect(weekendMultiplier("condo", saturday(10))).toBe(1);
  });
});

describe("globalUndergroundMaintMul", () => {
  it("is neutral without a boiler room", () => {
    expect(globalUndergroundMaintMul([{ kind: "office" }])).toBe(1);
  });

  it("cuts maintenance by 15% with a boiler room", () => {
    expect(globalUndergroundMaintMul([{ kind: "boiler-room" }])).toBeCloseTo(0.85);
  });

  it("does not stack if the singleton is somehow duplicated", () => {
    const mul = globalUndergroundMaintMul([
      { kind: "boiler-room" },
      { kind: "boiler-room" },
    ]);
    expect(mul).toBeCloseTo(0.85);
  });
});

describe("computeIncomeForTick", () => {
  it("returns zero for an empty tower", () => {
    expect(computeIncomeForTick([], monday(10))).toBe(0);
  });

  it("earns more inside the active window than outside it", () => {
    const rooms = [{ id: "a", kind: "office" as const }];
    const open = computeIncomeForTick(rooms, monday(10));
    const closed = computeIncomeForTick(rooms, monday(3));
    expect(open).toBeGreaterThan(closed);
  });

  it("charges maintenance even for a room that earns nothing", () => {
    // security has rent 0 and maintenance 5 — it must be a net cost.
    expect(computeIncomeForTick([{ id: "s", kind: "security" }], monday(10))).toBeLessThan(0);
  });

  it("scales linearly with identical rooms", () => {
    const one = computeIncomeForTick([{ id: "a", kind: "office" }], monday(10));
    const three = computeIncomeForTick(
      [
        { id: "a", kind: "office" },
        { id: "b", kind: "office" },
        { id: "c", kind: "office" },
      ],
      monday(10),
    );
    expect(three).toBe(one * 3);
  });

  it("applies a per-room synergy multiplier to rent only", () => {
    // `office` carries no seasonal swing, so the delta isolates the synergy.
    const rooms = [{ id: "a", kind: "office" as const }];
    const plain = computeIncomeForTick(rooms, monday(12));
    const synergies = new Map([["a", { rentMul: 2 } as never]]);
    const boosted = computeIncomeForTick(rooms, monday(12), synergies);
    // Rent doubles; maintenance is untouched, so the gain is exactly one rent.
    expect(boosted).toBe(plain + ROOM_ECONOMY.office.rent);
  });

  it("leaves rent seasonal on top of a synergy multiplier", () => {
    // `shop` gains +10% in spring (tick 0 is spring), and the synergy stacks
    // multiplicatively on that — not on the bare base rent.
    const rooms = [{ id: "a", kind: "shop" as const }];
    const synergies = new Map([["a", { rentMul: 2 } as never]]);
    const boosted = computeIncomeForTick(rooms, monday(12), synergies);
    const e = ROOM_ECONOMY.shop;
    expect(boosted).toBe(Math.round(e.rent * 1.1 * 2 - e.maintenance));
  });

  it("lets a boiler room reduce the maintenance bill tower-wide", () => {
    const withoutBoiler = computeIncomeForTick(
      [{ id: "a", kind: "data-center" }],
      monday(12),
    );
    const withBoiler = computeIncomeForTick(
      [
        { id: "a", kind: "data-center" },
        { id: "b", kind: "boiler-room" },
      ],
      monday(12),
    );
    // The boiler itself costs maintenance, but it discounts every room's
    // upkeep — including its own — so compare against the naive sum.
    const naive = withoutBoiler - ROOM_ECONOMY["boiler-room"].maintenance;
    expect(withBoiler).toBeGreaterThan(naive);
  });

  it("returns an integer", () => {
    const value = computeIncomeForTick(
      [
        { id: "a", kind: "restaurant" },
        { id: "b", kind: "stairs" },
      ],
      monday(12),
    );
    expect(Number.isInteger(value)).toBe(true);
  });

  it("is deterministic for the same inputs", () => {
    const rooms = [
      { id: "a", kind: "hotel" as const },
      { id: "b", kind: "cafe" as const },
    ];
    const a = computeIncomeForTick(rooms, saturday(20));
    const b = computeIncomeForTick(rooms, saturday(20));
    expect(a).toBe(b);
  });
});
