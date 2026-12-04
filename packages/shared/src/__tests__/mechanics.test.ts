import { describe, expect, it } from "vitest";
import { computeIncomeForTick, occupancyRentFactor, VACANT_RENT_FACTOR } from "../economy.js";
import { maybeTriggerEvent } from "../events.js";
import { createInitialState, type PlacedRoom } from "../game-state.js";
import { computeRoomFill, syncPersons } from "../persons.js";
import { evaluateProgression } from "../progression.js";
import { hasSupport } from "../rooms.js";
import { computeSynergies, SYNERGY_RENT_CAP } from "../synergies.js";

const room = (kind: PlacedRoom["kind"], floor: number, x: number, n = 0): PlacedRoom => ({
  id: `${kind}-${floor}-${x}-${n}`,
  kind,
  floor,
  x,
});

describe("synergy stacking", () => {
  it("applies a rule once, however many sources are in range", () => {
    const restaurant = room("restaurant", 1, 0);
    const one = computeSynergies([restaurant, room("storage", -1, 0, 1)]);
    const many = computeSynergies([
      restaurant,
      ...Array.from({ length: 20 }, (_, i) => room("storage", -1, i * 2, i)),
    ]);
    const single = one.get(restaurant.id)?.rentMul ?? 1;
    expect(single).toBeGreaterThan(1);
    // Twenty storage rooms used to give ×16.
    expect(many.get(restaurant.id)?.rentMul).toBe(single);
  });

  it("never exceeds the cap", () => {
    const rooms: PlacedRoom[] = [];
    const kinds: PlacedRoom["kind"][] = ["restaurant", "storage", "wine-cellar", "cafe", "shop", "warehouse", "office", "hotel", "laundry", "rooftop-garden", "gym", "speakeasy", "condo", "library"];
    kinds.forEach((k, i) => rooms.push(room(k, k === "storage" || k === "wine-cellar" || k === "laundry" || k === "speakeasy" ? -1 : 1, i * 6)));
    for (const s of computeSynergies(rooms).values()) expect(s.rentMul).toBeLessThanOrEqual(SYNERGY_RENT_CAP);
  });
});

describe("occupancy and rent", () => {
  it("pays a vacant room only a fraction", () => {
    expect(occupancyRentFactor(undefined)).toBe(1);
    expect(occupancyRentFactor(0)).toBe(VACANT_RENT_FACTOR);
    expect(occupancyRentFactor(1)).toBe(1);
    const condo = room("condo", 1, 0);
    const noon = 12 * 60;
    const full = computeIncomeForTick([condo], noon, undefined, undefined, undefined, new Map([[condo.id, 1]]));
    const empty = computeIncomeForTick([condo], noon, undefined, undefined, undefined, new Map([[condo.id, 0]]));
    expect(empty).toBeLessThan(full);
    // No map → legacy behaviour, full rent.
    expect(computeIncomeForTick([condo], noon)).toBe(full);
  });

  it("derives fill from the people actually living and working there", () => {
    const state = createInitialState(7);
    state.rooms.push(room("condo", 1, 1), room("office", 1, 3), room("stairs", 1, 0));
    expect(computeRoomFill(state).get(state.rooms[1]!.id)).toBe(0);
    for (let h = 1; h <= 48; h++) {
      state.tick += 60;
      state.persons = syncPersons(state, state.tick).persons;
    }
    const fill = computeRoomFill(state);
    expect(fill.get(state.rooms[1]!.id)).toBeGreaterThan(0);
    // Stairs neither house nor employ anyone — absent means "always full rent".
    expect(fill.has(state.rooms[3]!.id)).toBe(false);
  });
});

describe("move-out rolls", () => {
  it("are skipped for syncs that are not the hourly one", () => {
    const state = createInitialState(3);
    state.rooms.push(room("condo", 30, 1));
    state.persons = syncPersons(state, state.tick).persons;
    for (const p of state.persons) p.unhappySinceTick = state.tick - 100 * 1440;
    const before = state.persons.length;
    expect(before).toBeGreaterThan(0);
    // However often the player clicks, nobody leaves between hourly syncs.
    for (let i = 0; i < 40; i++) {
      state.tick += 1;
      for (const p of state.persons) { p.happiness = 0; }
      const res = syncPersons(state, state.tick, { rollMoveOuts: false });
      expect(res.events.filter((e) => e.kind === "moveOut")).toEqual([]);
      state.persons = res.persons;
      for (const p of state.persons) p.unhappySinceTick = state.tick - 100 * 1440;
    }
    expect(state.persons.length).toBe(before);
  });
});

describe("star gates", () => {
  it("are cumulative — no skipping 2★", () => {
    const rooms = [room("hotel", 1, 0), room("restaurant", 1, 2)];
    const crowd = Array.from({ length: 400 }, (_, i) => ({ id: `p${i}` })) as never[];
    // Hotel + restaurant + plenty of people, but no office and no condo.
    expect(evaluateProgression(1, rooms, 12 * 60, crowd).stars).toBe(1);
    rooms.push(room("office", 2, 0), room("condo", 2, 2));
    expect(evaluateProgression(1, rooms, 12 * 60, crowd).stars).toBe(3);
  });
});

describe("structural support", () => {
  const lobby = room("lobby", 0, 0);
  it("lets anything stand on the street and hang directly under it", () => {
    expect(hasSupport([lobby], "office", 0, 5)).toBe(true);
    expect(hasSupport([lobby], "parking", -1, 9)).toBe(true);
  });
  it("needs every cell covered on the carrying floor", () => {
    const base = [lobby, room("lobby", 0, 1)];
    expect(hasSupport(base, "office", 1, 0)).toBe(true); // cells 0,1 both covered
    expect(hasSupport(base, "office", 1, 1)).toBe(false); // cell 2 hangs over nothing
    expect(hasSupport(base, "stairs", 2, 0)).toBe(false); // nothing on floor 1
  });
  it("counts tall rooms as carriers on every floor they occupy", () => {
    const cinema = room("cinema", 1, 0); // 5 wide, floors 1–2
    const base = [...[0, 1, 2, 3, 4].map((x) => room("lobby", 0, x, x)), cinema];
    expect(hasSupport(base, "office", 3, 0)).toBe(true);
  });
  it("mirrors underground and never lets a room carry itself", () => {
    const p = room("parking", -1, 0); // 4 wide
    expect(hasSupport([p], "storage", -2, 1)).toBe(true);
    expect(hasSupport([p], "storage", -2, 3)).toBe(false);
    const up = room("office", 1, 0);
    expect(hasSupport([lobby, room("lobby", 0, 1), up], "office", 2, 0, up.id)).toBe(false);
  });
});

describe("event calendar", () => {
  it("differs between seeds and is stable for one seed", () => {
    const rooms = Array.from({ length: 40 }, (_, i) => room("office", 1 + (i % 10), i * 2, i));
    const run = (seed: number) => {
      const out: string[] = [];
      for (let t = 30; t < 60 * 1440; t += 30) {
        const e = maybeTriggerEvent(t, rooms, 2, 0, seed);
        if (e) out.push(`${t}:${e.kind}`);
      }
      return out.join("|");
    };
    expect(run(11)).toBe(run(11));
    expect(run(11)).not.toBe(run(12));
    expect(run(11).length).toBeGreaterThan(0);
  });
});
