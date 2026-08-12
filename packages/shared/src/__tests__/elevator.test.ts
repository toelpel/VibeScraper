import { describe, expect, it } from "vitest";
import {
  COMFORT_LOAD,
  HORIZONTAL_COST,
  MAX_ELEVATOR_PER_FLOOR,
  elevatorRoute,
  towerPopulation,
} from "../elevator.js";
import type { PlacedRoom } from "../game-state.js";

let seq = 0;
const room = (kind: string, floor: number, x: number): PlacedRoom =>
  ({ id: `r${seq++}`, kind, floor, x }) as PlacedRoom;

/** A shaft column at `x` spanning floors `lo..hi` inclusive. */
const shaft = (x: number, lo: number, hi: number): PlacedRoom[] => {
  const cells: PlacedRoom[] = [];
  for (let f = lo; f <= hi; f++) cells.push(room("elevator-shaft", f, x));
  return cells;
};

const stairColumn = (x: number, lo: number, hi: number): PlacedRoom[] => {
  const cells: PlacedRoom[] = [];
  for (let f = lo; f <= hi; f++) cells.push(room("stairs", f, x));
  return cells;
};

describe("towerPopulation", () => {
  it("is zero for a tower of pure infrastructure", () => {
    expect(towerPopulation([room("lobby", 0, 0), ...shaft(1, 0, 3)])).toBe(0);
  });

  it("weighs workplaces heavier than homes", () => {
    expect(towerPopulation([room("office", 1, 0)])).toBeGreaterThan(
      towerPopulation([room("condo", 1, 0)]),
    );
  });

  it("accumulates across rooms", () => {
    const one = towerPopulation([room("office", 1, 0)]);
    const two = towerPopulation([room("office", 1, 0), room("office", 2, 0)]);
    expect(two).toBe(one * 2);
  });
});

describe("elevatorRoute — same floor", () => {
  it("walks horizontally without needing a shaft", () => {
    const home = room("condo", 3, 0);
    const work = room("office", 3, 4);
    const route = elevatorRoute(home, work, [home, work]);
    expect(route.via).toBe("same-floor");
    expect(route.verticalMinutes).toBe(0);
    expect(route.walkCells).toBe(4);
    expect(route.totalMinutes).toBe(4 * HORIZONTAL_COST);
  });

  it("costs nothing when home and work share a cell", () => {
    const here = room("condo", 2, 7);
    expect(elevatorRoute(here, here, [here]).totalMinutes).toBe(0);
  });
});

describe("elevatorRoute — elevator", () => {
  it("uses a shaft that spans both floors", () => {
    const home = room("condo", 0, 0);
    const work = room("office", 4, 0);
    const rooms = [home, work, ...shaft(0, 0, 4)];
    const route = elevatorRoute(home, work, rooms);
    expect(route.via).toBe("elevator");
    expect(route.shaftX).toBe(0);
    expect(route.walkCells).toBe(0);
  });

  it("ignores a shaft that does not cover the full span", () => {
    const home = room("condo", 0, 0);
    const work = room("office", 6, 0);
    // Shaft stops at floor 3 — cannot serve a trip to floor 6.
    const route = elevatorRoute(home, work, [home, work, ...shaft(0, 0, 3)]);
    expect(route.via).not.toBe("elevator");
  });

  it("picks the shaft with the shortest total walk", () => {
    const home = room("condo", 0, 0);
    const work = room("office", 3, 1);
    const rooms = [home, work, ...shaft(0, 0, 3), ...shaft(9, 0, 3)];
    const route = elevatorRoute(home, work, rooms);
    expect(route.shaftX).toBe(0);
  });

  it("charges for walking to a distant shaft", () => {
    const home = room("condo", 0, 0);
    const work = room("office", 2, 0);
    const near = elevatorRoute(home, work, [home, work, ...shaft(0, 0, 2)]);
    const far = elevatorRoute(home, work, [home, work, ...shaft(5, 0, 2)]);
    expect(far.walkCells).toBeGreaterThan(near.walkCells);
    expect(far.totalMinutes).toBeGreaterThan(near.totalMinutes);
  });

  it("scales vertical time with the number of floors travelled", () => {
    const home = room("condo", 0, 0);
    const near = room("office", 1, 0);
    const far = room("office", 5, 0);
    const rooms = [home, near, far, ...shaft(0, 0, 5)];
    const short = elevatorRoute(home, near, rooms);
    const long = elevatorRoute(home, far, rooms);
    expect(long.verticalMinutes).toBe(short.verticalMinutes * 5);
  });

  it("is symmetric between up and down trips", () => {
    const low = room("condo", 0, 0);
    const high = room("office", 5, 0);
    const rooms = [low, high, ...shaft(0, 0, 5)];
    expect(elevatorRoute(low, high, rooms).totalMinutes).toBe(
      elevatorRoute(high, low, rooms).totalMinutes,
    );
  });

  it("stays at the comfort baseline while the tower is quiet", () => {
    const home = room("condo", 0, 0);
    const work = room("office", 2, 0);
    const route = elevatorRoute(home, work, [home, work, ...shaft(0, 0, 2)]);
    expect(route.load).toBeLessThanOrEqual(COMFORT_LOAD);
    expect(route.perFloor).toBe(6);
  });

  it("slows down as the tower population grows", () => {
    const home = room("condo", 0, 0);
    const work = room("office", 3, 0);
    const quiet = [home, work, ...shaft(0, 0, 3)];
    const busy = [
      ...quiet,
      ...Array.from({ length: 30 }, (_, i) => room("office", 1 + (i % 3), 2 + i)),
    ];
    expect(elevatorRoute(home, work, busy).perFloor).toBeGreaterThan(
      elevatorRoute(home, work, quiet).perFloor,
    );
  });

  it("splits load across parallel shafts", () => {
    const home = room("condo", 0, 0);
    const work = room("office", 3, 0);
    const crowd = Array.from({ length: 30 }, (_, i) => room("office", 1 + (i % 3), 4 + i));
    const oneShaft = [home, work, ...crowd, ...shaft(0, 0, 3)];
    const twoShafts = [home, work, ...crowd, ...shaft(0, 0, 3), ...shaft(1, 0, 3)];
    const single = elevatorRoute(home, work, oneShaft);
    const dual = elevatorRoute(home, work, twoShafts);
    expect(dual.shafts).toBe(2);
    expect(dual.load).toBeLessThan(single.load);
  });

  it("counts a live queue on top of the static estimate", () => {
    const home = room("condo", 0, 0);
    const work = room("office", 3, 0);
    const rooms = [home, work, ...shaft(0, 0, 3)];
    const calm = elevatorRoute(home, work, rooms);
    const queued = elevatorRoute(home, work, rooms, {
      queueByShaft: new Map([[0, 12]]),
    });
    expect(queued.load).toBeGreaterThan(calm.load);
    expect(queued.perFloor).toBeGreaterThan(calm.perFloor);
  });

  it("never exceeds the per-floor cap no matter how crowded", () => {
    const home = room("condo", 0, 0);
    const work = room("office", 3, 0);
    const rooms = [home, work, ...shaft(0, 0, 3)];
    const route = elevatorRoute(home, work, rooms, {
      queueByShaft: new Map([[0, 10_000]]),
    });
    expect(route.perFloor).toBeLessThanOrEqual(MAX_ELEVATOR_PER_FLOOR);
  });
});

describe("elevatorRoute — fallbacks", () => {
  it("falls back to stairs when no shaft covers the trip", () => {
    const home = room("condo", 0, 0);
    const work = room("office", 2, 0);
    const route = elevatorRoute(home, work, [home, work, ...stairColumn(0, 0, 2)]);
    expect(route.via).toBe("stairs");
    expect(route.perFloor).toBe(20);
    expect(route.shaftX).toBeNull();
  });

  it("prefers an elevator over stairs when both are available", () => {
    const home = room("condo", 0, 0);
    const work = room("office", 3, 0);
    const rooms = [home, work, ...shaft(0, 0, 3), ...stairColumn(1, 0, 3)];
    expect(elevatorRoute(home, work, rooms).via).toBe("elevator");
  });

  it("punishes a tower with no vertical transport at all", () => {
    const home = room("condo", 0, 0);
    const work = room("office", 2, 0);
    const route = elevatorRoute(home, work, [home, work]);
    expect(route.via).toBe("none");
    expect(route.perFloor).toBe(45);
  });

  it("orders the three transport modes by cost", () => {
    const home = room("condo", 0, 0);
    const work = room("office", 3, 0);
    const lift = elevatorRoute(home, work, [home, work, ...shaft(0, 0, 3)]);
    const stair = elevatorRoute(home, work, [home, work, ...stairColumn(0, 0, 3)]);
    const none = elevatorRoute(home, work, [home, work]);
    expect(lift.totalMinutes).toBeLessThan(stair.totalMinutes);
    expect(stair.totalMinutes).toBeLessThan(none.totalMinutes);
  });
});

describe("elevatorRoute — underground", () => {
  it("routes across the ground line into the basement", () => {
    const home = room("condo", 2, 0);
    const garage = room("parking", -2, 0);
    const rooms = [home, garage, ...shaft(0, -2, 2)];
    const route = elevatorRoute(home, garage, rooms);
    expect(route.via).toBe("elevator");
    // Four floors of travel: 2 → -2.
    expect(route.verticalMinutes).toBe(4 * route.perFloor);
  });

  it("needs the shaft to reach below ground too", () => {
    const home = room("condo", 2, 0);
    const garage = room("parking", -2, 0);
    // Shaft only covers the above-ground part.
    const route = elevatorRoute(home, garage, [home, garage, ...shaft(0, 0, 2)]);
    expect(route.via).toBe("none");
  });
});
