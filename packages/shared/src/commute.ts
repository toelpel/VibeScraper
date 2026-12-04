import { elevatorRoute, type ElevatorRouteOptions } from "./elevator.js";
import type { PlacedRoom } from "./game-state.js";
import type { Person } from "./persons.js";
import type { RoomKind } from "./rooms.js";

/**
 * Tower-wide commute statistics for the HUD.
 *
 * If named persons exist (Phase 2.7+), we use their *actual* home/work
 * assignments — the value the player sees matches what each tenant feels.
 * Otherwise we fall back to a "best-case" pairing: every home picks the
 * cheapest reachable work. This keeps the HUD informative even before any
 * persons have been spawned (i.e. when a save is loaded mid-build).
 */

export type CommuteGrade = "excellent" | "good" | "ok" | "bad" | "terrible";

export interface CommuteStats {
  averageMinutes: number;
  sampleSize: number;
  grade: CommuteGrade;
}

const HOME_KINDS: RoomKind[] = ["condo", "hotel"];
const WORK_KINDS: RoomKind[] = ["office", "restaurant", "shop", "coworking", "data-center"];

export function computeCommute(
  rooms: PlacedRoom[],
  persons?: Person[],
  options?: ElevatorRouteOptions,
): CommuteStats {
  // Prefer the actual assignments stored on each Person.
  if (persons && persons.length > 0) {
    let total = 0;
    let count = 0;
    for (const p of persons) {
      if (!p.homeRoomId || !p.workRoomId) continue;
      const home = rooms.find((r) => r.id === p.homeRoomId);
      const work = rooms.find((r) => r.id === p.workRoomId);
      if (!home || !work) continue;
      total += elevatorRoute(home, work, rooms, options).totalMinutes;
      count++;
    }
    if (count > 0) {
      const averageMinutes = total / count;
      return { averageMinutes, sampleSize: count, grade: gradeFor(averageMinutes) };
    }
  }

  // Fallback: best-case pairing per home room.
  const homes = rooms.filter((r) => HOME_KINDS.includes(r.kind));
  const works = rooms.filter((r) => WORK_KINDS.includes(r.kind));
  if (homes.length === 0 || works.length === 0) {
    return { averageMinutes: 0, sampleSize: 0, grade: "excellent" };
  }
  let total = 0;
  for (const home of homes) {
    let best = Infinity;
    for (const work of works) {
      const candidate = elevatorRoute(home, work, rooms, options).totalMinutes;
      if (candidate < best) best = candidate;
    }
    if (best < Infinity) total += best;
  }
  const averageMinutes = total / homes.length;
  return {
    averageMinutes,
    sampleSize: homes.length,
    grade: gradeFor(averageMinutes),
  };
}

/**
 * Grade bands follow the happiness model (`happiness.ts`): the commute
 * bonus runs out at 60 min and the penalty starts there, so "gut" must end
 * at 60 — it used to run to 70, calling a commute "gut" that was already
 * costing happiness while the hint panel called it "kritisch".
 */
export function gradeFor(min: number): CommuteGrade {
  if (min < 30) return "excellent";
  if (min < 60) return "good";
  if (min < 90) return "ok";
  if (min < 120) return "bad";
  return "terrible";
}

/** Short German label for a commute grade — used in HUD chips. */
export function gradeLabel(grade: CommuteGrade): string {
  switch (grade) {
    case "excellent": return "exzellent";
    case "good": return "gut";
    case "ok": return "okay";
    case "bad": return "lang";
    case "terrible": return "katastrophal";
  }
}

/**
 * Format a sim-minute commute value as a compact, unambiguous string.
 *   < 1 min  → "<1 min"
 *   < 60 min → "42 min"
 *   ≥ 60 min → "1h 15"
 *
 * Sim-minutes match the day/night clock, so "1h 15" reads as in-world time.
 */
export function formatCommute(min: number): string {
  if (min <= 0) return "—";
  const rounded = Math.round(min);
  if (rounded < 1) return "<1 min";
  if (rounded < 60) return `${rounded} min`;
  const hh = Math.floor(rounded / 60);
  const mm = rounded % 60;
  return `${hh}h ${mm.toString().padStart(2, "0")}`;
}
