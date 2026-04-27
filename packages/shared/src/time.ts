/**
 * Calendar helpers for the sim-clock.
 *
 * The sim runs in discrete minutes (one per tick), starting at tick 0 = Day 1
 * 00:00. We treat Day 1 as a Monday so the first sim-week is Mo–So. Day 6 and
 * Day 7 are the weekend.
 *
 * These helpers are used by the economy (weekend modifiers), the clock HUD
 * (weekday label), and the persons module (weekday vs weekend routines).
 */

const MINUTES_PER_DAY = 24 * 60;

export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** 0 = Monday, 6 = Sunday. */
export function dayOfWeek(tick: number): DayOfWeek {
  const day = Math.floor(tick / MINUTES_PER_DAY);
  return ((day % 7) + 7) % 7 as DayOfWeek;
}

export function isWeekend(tick: number): boolean {
  const d = dayOfWeek(tick);
  return d === 5 || d === 6;
}

export const WEEKDAY_LABELS_DE: Record<DayOfWeek, string> = {
  0: "Mo",
  1: "Di",
  2: "Mi",
  3: "Do",
  4: "Fr",
  5: "Sa",
  6: "So",
};

export const WEEKDAY_LABELS_DE_LONG: Record<DayOfWeek, string> = {
  0: "Montag",
  1: "Dienstag",
  2: "Mittwoch",
  3: "Donnerstag",
  4: "Freitag",
  5: "Samstag",
  6: "Sonntag",
};

export function weekdayLabel(tick: number, long = false): string {
  const d = dayOfWeek(tick);
  return long ? WEEKDAY_LABELS_DE_LONG[d] : WEEKDAY_LABELS_DE[d];
}

/** Hour of day, 0..23. */
export function hourOfDay(tick: number): number {
  return Math.floor((tick % MINUTES_PER_DAY) / 60);
}

/** Day index since start, 1-based (Day 1 = first day). */
export function dayIndex(tick: number): number {
  return Math.floor(tick / MINUTES_PER_DAY) + 1;
}
