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

/**
 * The sim calendar has a simple 30-day month, 12-month year — abstract
 * enough to side-step real-world calendars while still giving every sim-tag
 * a sense of "where in the year are we?". Seasons map to month groups.
 *
 * Day 1 (tick 0) is Spring · Month 0 · Day 1.
 */
export const DAYS_PER_MONTH = 30;
export const MONTHS_PER_YEAR = 12;
export const DAYS_PER_YEAR = DAYS_PER_MONTH * MONTHS_PER_YEAR;

export type Season = "spring" | "summer" | "autumn" | "winter";

/** Month 0..11 (Spring start = month 0). */
export function monthOfYear(tick: number): number {
  const day = Math.floor(tick / MINUTES_PER_DAY);
  const dayInYear = ((day % DAYS_PER_YEAR) + DAYS_PER_YEAR) % DAYS_PER_YEAR;
  return Math.floor(dayInYear / DAYS_PER_MONTH);
}

/** Day of month, 1..30. */
export function dayOfMonth(tick: number): number {
  const day = Math.floor(tick / MINUTES_PER_DAY);
  const dayInYear = ((day % DAYS_PER_YEAR) + DAYS_PER_YEAR) % DAYS_PER_YEAR;
  return (dayInYear % DAYS_PER_MONTH) + 1;
}

/** Year index since start, 1-based. */
export function yearIndex(tick: number): number {
  const day = Math.floor(tick / MINUTES_PER_DAY);
  return Math.floor(day / DAYS_PER_YEAR) + 1;
}

/**
 * Season grouped by month. Months 0–2 = Spring, 3–5 = Summer, 6–8 = Autumn,
 * 9–11 = Winter.
 */
export function getSeason(tick: number): Season {
  const m = monthOfYear(tick);
  if (m < 3) return "spring";
  if (m < 6) return "summer";
  if (m < 9) return "autumn";
  return "winter";
}

export const SEASON_LABELS_DE: Record<Season, string> = {
  spring: "Frühling",
  summer: "Sommer",
  autumn: "Herbst",
  winter: "Winter",
};

export const SEASON_ICONS: Record<Season, string> = {
  spring: "🌸",
  summer: "☀️",
  autumn: "🍂",
  winter: "❄️",
};

export const MONTH_LABELS_DE: ReadonlyArray<string> = [
  "Erstmond",      // 0 — spring start
  "Blütemond",     // 1
  "Wonnemond",     // 2
  "Sommerlicht",   // 3 — summer start
  "Hochsommer",    // 4
  "Erntemond",     // 5
  "Goldener",      // 6 — autumn start
  "Nebelmond",     // 7
  "Falllaub",      // 8
  "Schneetanz",    // 9 — winter start
  "Stillemond",    // 10
  "Lichtfest",     // 11
];

/** Curated holidays — sparse anchors that add seasonal flavor. */
export type HolidayId =
  | "new-year"        // Month 0 / Day 1 — Spring kickoff (the year resets here)
  | "spring-bloom"    // Month 1 / Day 15
  | "midsummer"       // Month 4 / Day 21 — Summer solstice
  | "harvest-fest"    // Month 7 / Day 14
  | "shadow-night"    // Month 8 / Day 30 — Halloween-equivalent
  | "lights-week"     // Month 11 / Day 24 — Winter lights
  | "year-end";       // Month 11 / Day 30 — Silvester

export interface Holiday {
  id: HolidayId;
  /** Short German label for the news ticker / clock HUD. */
  label: string;
  emoji: string;
  /** Vibe blurb for Toasts / event surfaces. */
  blurb: string;
}

const HOLIDAY_BY_DATE: Record<string, Holiday> = {
  "0:1":  { id: "new-year",     label: "Neujahr",        emoji: "🎆", blurb: "Die Stadt feiert den Jahreswechsel — Bars und Party-Halls sind voll." },
  "1:15": { id: "spring-bloom", label: "Blütentag",      emoji: "🌸", blurb: "Frische Knospen überall — Gärten und Cafés ziehen Spaziergänger an." },
  "4:21": { id: "midsummer",    label: "Mittsommer",     emoji: "🌞", blurb: "Längster Tag — Rooftops und Bars werden gestürmt." },
  "7:14": { id: "harvest-fest", label: "Erntefest",      emoji: "🌾", blurb: "Restaurants und Märkte verzeichnen Spitzenumsätze." },
  "8:30": { id: "shadow-night", label: "Schattennacht",  emoji: "🎃", blurb: "Geisterstunde — Kinos und Party-Halls bersten vor Besuchern." },
  "11:24": { id: "lights-week", label: "Lichterfest",    emoji: "🕯️", blurb: "Warme Lichter überall — Cafés und Hotels blühen auf." },
  "11:30": { id: "year-end",    label: "Silvester",      emoji: "🎇", blurb: "Mitternacht naht — Feuerwerk über der ganzen Skyline." },
};

export function getHoliday(tick: number): Holiday | null {
  const m = monthOfYear(tick);
  const d = dayOfMonth(tick);
  return HOLIDAY_BY_DATE[`${m}:${d}`] ?? null;
}

/**
 * Per-season rent multiplier per room kind — applied on top of the
 * weekday/weekend modifier in `economy.ts`. Returns 1 when a kind has no
 * seasonal swing. Tuned for *gentle* swing (5–25%) so a single season
 * doesn't make a room kind feel useless or godlike.
 */
export function seasonRentMultiplier(
  kind: string,
  season: Season,
): number {
  if (season === "summer") {
    if (kind === "rooftop-garden" || kind === "cafe") return 1.25;
    if (kind === "rooftop-bar") return 1.40; // peak season for sky-bars
    if (kind === "yoga-studio") return 1.15; // outdoor savasana terrace
    if (kind === "restaurant" || kind === "shop") return 1.10;
    if (kind === "cinema") return 0.85; // who wants to be in a dark room?
  } else if (season === "winter") {
    if (kind === "cafe" || kind === "cinema" || kind === "library") return 1.20;
    if (kind === "art-gallery") return 1.15; // indoor cultural retreat
    if (kind === "podcast-studio") return 1.10; // long evenings, new shows
    if (kind === "yoga-studio") return 1.10; // hot yoga / mindfulness
    if (kind === "restaurant" || kind === "hotel") return 1.10;
    if (kind === "rooftop-garden") return 0.70;
    if (kind === "rooftop-bar") return 0.65; // closed-ish in winter
  } else if (season === "autumn") {
    if (kind === "cafe" || kind === "library") return 1.15;
    if (kind === "art-gallery") return 1.10; // gallery-walk season
    if (kind === "podcast-studio") return 1.05;
    if (kind === "shop") return 1.10;
  } else if (season === "spring") {
    if (kind === "rooftop-garden" || kind === "shop") return 1.10;
    if (kind === "rooftop-bar") return 1.15;
    if (kind === "yoga-studio") return 1.10;
  }
  return 1;
}
