import type { PlacedRoom } from "./game-state.js";

/**
 * Vertical-transport routing for commute and happiness models.
 *
 * Goal: estimate one-way trip cost (sim-minutes) from a `home` room to a
 * `work` room without running a per-tenant pathfinder. The model is:
 *
 *   1. Find the cheapest shaft column (any x) whose elevator-shaft cells
 *      cover every floor in [min(home,work)..max(home,work)]. "Cheapest"
 *      means: minimises total horizontal walk `|home.x - shaft.x| + |shaft.x - work.x|`.
 *   2. If no shaft column covers, repeat with stair columns.
 *   3. Otherwise: no vertical transport — model as a slow climb (45 min/floor).
 *
 * Per-floor cost (sim-min):
 *   - elevator, ≤6 ppl/cab:      6 min/floor
 *   - elevator, 6..40 ppl/cab:   linear up to 16 min/floor (queue pressure)
 *   - stairs only:               20 min/floor
 *   - no transport at all:       45 min/floor
 *
 * Horizontal walk: 3 sim-min per cell, paid both for `home → shaft` and
 * `shaft → work`. So a centrally-placed shaft serves a wider area cheaply,
 * while a misplaced one costs detour minutes.
 *
 * Capacity model: load = (tower-wide residents+workers) / (number of shaft
 * columns covering the range). More parallel covering shafts = more cabs.
 */

export type RouteVia = "elevator" | "stairs" | "none" | "same-floor";

export interface ElevatorRoute {
  via: RouteVia;
  /** Per-floor cost in sim-minutes (elevator: includes queue-pressure). */
  perFloor: number;
  /** Vertical leg cost: vDist × perFloor. */
  verticalMinutes: number;
  /** Horizontal walk cells home → shaft → work. */
  walkCells: number;
  /** Horizontal leg cost: walkCells × HORIZONTAL_COST. */
  walkMinutes: number;
  /** Full one-way trip cost in sim-minutes. */
  totalMinutes: number;
  /** People-per-cab estimate using all parallel covering columns. */
  load: number;
  /** Number of distinct shaft columns covering the range (0 for stairs/none). */
  shafts: number;
  /** x-cell of the shaft column actually used (null if none). */
  shaftX: number | null;
}

/**
 * Optional inputs that let the route reflect *runtime* conditions instead of
 * the pure static formula. Pass `queueByShaft` (a snapshot of the
 * person-sim's `getShaftPressure()` results) to make Pendelzeit react when a
 * shaft is actually overloaded — the static `towerPopulation / shafts`
 * estimate is otherwise blind to local queue spikes and the watchdog-
 * triggered cab resets the player just survived.
 */
export interface ElevatorRouteOptions {
  /** Per shaftX cell, current count of `waiting` persons across all floors. */
  queueByShaft?: Map<number, number>;
  /**
   * Extra riders a cab carries before queue pressure starts — the sum of
   * researched `cab-capacity-bonus` tech. Without it the elevator research
   * changed the cab animation but never the commute numbers.
   */
  comfortBonus?: number;
}

/** sim-min per horizontal cell of walking. */
export const HORIZONTAL_COST = 3;

/** People-per-cab threshold where queue pressure starts. */
export const COMFORT_LOAD = 6;

/** sim-min added per excess person beyond comfort load (per floor). */
export const QUEUE_PRESSURE = 0.4;

/** Hard cap on per-floor cost for elevator routes. */
export const MAX_ELEVATOR_PER_FLOOR = 16;

const STAIR_PER_FLOOR = 20;
const NO_TRANSPORT_PER_FLOOR = 45;

/**
 * Sum of residents + workers in the tower. Used to estimate elevator load
 * when no spatial breakdown is available. The weights match the original
 * `corridorPopulation` so behaviour is comparable.
 */
export function towerPopulation(rooms: PlacedRoom[]): number {
  let count = 0;
  for (const r of rooms) {
    switch (r.kind) {
      case "condo":
      case "hotel":
        count += 2;
        break;
      case "office":
      case "coworking":
        count += 3;
        break;
      case "restaurant":
      case "cinema":
      case "party-hall":
        count += 4;
        break;
      case "shop":
      case "cafe":
      case "gym":
      case "library":
      case "clinic":
        count += 2;
        break;
      default:
        break;
    }
  }
  return count;
}

interface PickedColumn {
  x: number;
  walk: number;
}

function pickColumn(
  byX: Map<number, Set<number>>,
  home: PlacedRoom,
  work: PlacedRoom,
  lo: number,
  hi: number,
): { picked: PickedColumn | null; coveringCount: number } {
  let picked: PickedColumn | null = null;
  let coveringCount = 0;
  for (const [x, floors] of byX) {
    let covers = true;
    for (let f = lo; f <= hi; f++) {
      if (!floors.has(f)) {
        covers = false;
        break;
      }
    }
    if (!covers) continue;
    coveringCount++;
    const walk = Math.abs(home.x - x) + Math.abs(x - work.x);
    if (!picked || walk < picked.walk) picked = { x, walk };
  }
  return { picked, coveringCount };
}

export function elevatorRoute(
  home: PlacedRoom,
  work: PlacedRoom,
  rooms: PlacedRoom[],
  options?: ElevatorRouteOptions,
): ElevatorRoute {
  const lo = Math.min(home.floor, work.floor);
  const hi = Math.max(home.floor, work.floor);
  const vDist = hi - lo;

  // Same floor: pure horizontal walk, no shaft needed.
  if (vDist === 0) {
    const walk = Math.abs(home.x - work.x);
    const walkMinutes = walk * HORIZONTAL_COST;
    return {
      via: "same-floor",
      perFloor: 0,
      verticalMinutes: 0,
      walkCells: walk,
      walkMinutes,
      totalMinutes: walkMinutes,
      load: 0,
      shafts: 0,
      shaftX: null,
    };
  }

  // Group transport cells by x-column once.
  const shaftFloors = new Map<number, Set<number>>();
  const stairFloors = new Map<number, Set<number>>();
  for (const r of rooms) {
    if (r.kind === "elevator-shaft") {
      let s = shaftFloors.get(r.x);
      if (!s) {
        s = new Set();
        shaftFloors.set(r.x, s);
      }
      s.add(r.floor);
    } else if (r.kind === "stairs") {
      let s = stairFloors.get(r.x);
      if (!s) {
        s = new Set();
        stairFloors.set(r.x, s);
      }
      s.add(r.floor);
    }
  }

  // Try elevator first.
  const shaftPick = pickColumn(shaftFloors, home, work, lo, hi);
  if (shaftPick.picked) {
    const shafts = Math.max(1, shaftPick.coveringCount);
    const pop = towerPopulation(rooms);
    const staticLoad = pop / shafts;
    // Live queue depth: persons currently `waiting` at this shaft right
    // now. We treat each waiter as one extra person on the cab — a 4-person
    // queue feels exactly like 4 extra cab-load on top of the static
    // estimate. Without this the Pendelzeit chip stays smug at "exzellent"
    // while the player watches a real-time queue snake out of the lobby.
    const liveQueue = options?.queueByShaft?.get(shaftPick.picked.x) ?? 0;
    const load = staticLoad + liveQueue;
    const excess = Math.max(0, load - COMFORT_LOAD - (options?.comfortBonus ?? 0));
    const perFloor = Math.min(MAX_ELEVATOR_PER_FLOOR, 6 + excess * QUEUE_PRESSURE);
    const verticalMinutes = vDist * perFloor;
    const walkMinutes = shaftPick.picked.walk * HORIZONTAL_COST;
    return {
      via: "elevator",
      perFloor,
      verticalMinutes,
      walkCells: shaftPick.picked.walk,
      walkMinutes,
      totalMinutes: verticalMinutes + walkMinutes,
      load,
      shafts,
      shaftX: shaftPick.picked.x,
    };
  }

  // Fallback: stairs.
  const stairPick = pickColumn(stairFloors, home, work, lo, hi);
  if (stairPick.picked) {
    const verticalMinutes = vDist * STAIR_PER_FLOOR;
    const walkMinutes = stairPick.picked.walk * HORIZONTAL_COST;
    return {
      via: "stairs",
      perFloor: STAIR_PER_FLOOR,
      verticalMinutes,
      walkCells: stairPick.picked.walk,
      walkMinutes,
      totalMinutes: verticalMinutes + walkMinutes,
      load: 0,
      shafts: 0,
      shaftX: null,
    };
  }

  // No vertical transport — straight-line walk + slow climb.
  const directWalk = Math.abs(home.x - work.x);
  const verticalMinutes = vDist * NO_TRANSPORT_PER_FLOOR;
  const walkMinutes = directWalk * HORIZONTAL_COST;
  return {
    via: "none",
    perFloor: NO_TRANSPORT_PER_FLOOR,
    verticalMinutes,
    walkCells: directWalk,
    walkMinutes,
    totalMinutes: verticalMinutes + walkMinutes,
    load: 0,
    shafts: 0,
    shaftX: null,
  };
}

/**
 * Human-readable diagnosis of why a route costs what it costs. Used by the
 * happiness debug panel and per-person commute tooltip.
 */
export function diagnoseRoute(route: ElevatorRoute): string {
  switch (route.via) {
    case "elevator": {
      const loadDesc =
        route.load <= COMFORT_LOAD
          ? "entspannt"
          : route.load <= 12
            ? "leicht überlastet"
            : "überlastet";
      const walkDesc =
        route.walkCells === 0 ? "direkt am Schacht" : `${route.walkCells} Zellen Lauf`;
      return `Aufzug · ${loadDesc} · ${walkDesc}`;
    }
    case "stairs":
      return `Treppe · langsam (20 min/Etage)${route.walkCells > 0 ? ` · ${route.walkCells} Zellen Lauf` : ""}`;
    case "none":
      return `Kein Schacht in Reichweite · 45 min/Etage`;
    case "same-floor":
      return route.walkCells === 0 ? "Direkt am Arbeitsplatz" : `Selbe Etage · ${route.walkCells} Zellen Lauf`;
  }
}

/**
 * Find the contiguous shaft-cell run (`elevator-shaft` rooms at column
 * `shaftX`) that contains the given floor, and report its span.
 *
 * Returns null when the (column, floor) doesn't actually contain a shaft
 * cell — the caller passed coordinates of a non-shaft room or the room
 * was just demolished. Used by RoomDetail to label the per-shaft stats
 * (chain low/high floor, length, expected cab count) so the player can
 * tell at a glance "this shaft serves 8 floors, with 2 cabs thanks to
 * Doppelschacht".
 */
export function chainStatsForShaftCell(
  rooms: readonly PlacedRoom[],
  shaftX: number,
  shaftFloor: number,
): { chainLow: number; chainHigh: number; chainLength: number } | null {
  const floors: number[] = [];
  for (const r of rooms) {
    if (r.kind === "elevator-shaft" && r.x === shaftX) floors.push(r.floor);
  }
  if (floors.length === 0) return null;
  floors.sort((a, b) => a - b);
  let runStart = floors[0]!;
  let runEnd = floors[0]!;
  for (let i = 1; i < floors.length; i++) {
    const f = floors[i]!;
    if (f === runEnd + 1) {
      runEnd = f;
    } else {
      if (shaftFloor >= runStart && shaftFloor <= runEnd) {
        return { chainLow: runStart, chainHigh: runEnd, chainLength: runEnd - runStart + 1 };
      }
      runStart = f;
      runEnd = f;
    }
  }
  if (shaftFloor >= runStart && shaftFloor <= runEnd) {
    return { chainLow: runStart, chainHigh: runEnd, chainLength: runEnd - runStart + 1 };
  }
  return null;
}
