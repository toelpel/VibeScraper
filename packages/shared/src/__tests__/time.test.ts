import { describe, expect, it } from "vitest";
import {
  DAYS_PER_MONTH,
  DAYS_PER_YEAR,
  dayIndex,
  dayOfMonth,
  dayOfWeek,
  getHoliday,
  getSeason,
  hourOfDay,
  isWeekend,
  monthOfYear,
  seasonRentMultiplier,
  weekdayLabel,
  yearIndex,
} from "../time.js";

const DAY = 24 * 60;

describe("dayOfWeek", () => {
  it("treats tick 0 as Monday", () => {
    expect(dayOfWeek(0)).toBe(0);
    expect(weekdayLabel(0)).toBe("Mo");
    expect(weekdayLabel(0, true)).toBe("Montag");
  });

  it("advances one weekday per sim-day and wraps after seven", () => {
    for (let d = 0; d < 7; d++) {
      expect(dayOfWeek(d * DAY)).toBe(d);
    }
    expect(dayOfWeek(7 * DAY)).toBe(0);
    expect(dayOfWeek(8 * DAY)).toBe(1);
  });

  it("stays within a day regardless of the hour", () => {
    expect(dayOfWeek(DAY - 1)).toBe(0);
    expect(dayOfWeek(DAY)).toBe(1);
  });
});

describe("isWeekend", () => {
  it("covers exactly day 6 and 7 of the sim-week", () => {
    const flags = Array.from({ length: 7 }, (_, d) => isWeekend(d * DAY));
    expect(flags).toEqual([false, false, false, false, false, true, true]);
  });
});

describe("hourOfDay", () => {
  it("maps minutes onto 0..23 and resets at midnight", () => {
    expect(hourOfDay(0)).toBe(0);
    expect(hourOfDay(59)).toBe(0);
    expect(hourOfDay(60)).toBe(1);
    expect(hourOfDay(DAY - 1)).toBe(23);
    expect(hourOfDay(DAY)).toBe(0);
  });
});

describe("calendar", () => {
  it("counts days and years 1-based", () => {
    expect(dayIndex(0)).toBe(1);
    expect(dayIndex(DAY)).toBe(2);
    expect(yearIndex(0)).toBe(1);
    expect(yearIndex(DAYS_PER_YEAR * DAY)).toBe(2);
  });

  it("rolls the month over after 30 days", () => {
    expect(monthOfYear(0)).toBe(0);
    expect(dayOfMonth(0)).toBe(1);
    expect(dayOfMonth((DAYS_PER_MONTH - 1) * DAY)).toBe(30);
    expect(monthOfYear(DAYS_PER_MONTH * DAY)).toBe(1);
    expect(dayOfMonth(DAYS_PER_MONTH * DAY)).toBe(1);
  });

  it("wraps the calendar at the year boundary", () => {
    const nextNewYear = DAYS_PER_YEAR * DAY;
    expect(monthOfYear(nextNewYear)).toBe(0);
    expect(dayOfMonth(nextNewYear)).toBe(1);
  });
});

describe("getSeason", () => {
  it("groups the twelve months into four seasons of three", () => {
    const seasonOfMonth = (m: number) => getSeason(m * DAYS_PER_MONTH * DAY);
    expect([0, 1, 2].map(seasonOfMonth)).toEqual(["spring", "spring", "spring"]);
    expect([3, 4, 5].map(seasonOfMonth)).toEqual(["summer", "summer", "summer"]);
    expect([6, 7, 8].map(seasonOfMonth)).toEqual(["autumn", "autumn", "autumn"]);
    expect([9, 10, 11].map(seasonOfMonth)).toEqual(["winter", "winter", "winter"]);
  });
});

describe("getHoliday", () => {
  const tickForDate = (month: number, day: number) =>
    (month * DAYS_PER_MONTH + (day - 1)) * DAY;

  it("finds New Year on the first day of the calendar", () => {
    expect(getHoliday(0)?.id).toBe("new-year");
  });

  it("finds midsummer and year-end on their anchor dates", () => {
    expect(getHoliday(tickForDate(4, 21))?.id).toBe("midsummer");
    expect(getHoliday(tickForDate(11, 30))?.id).toBe("year-end");
  });

  it("returns null on an ordinary day", () => {
    expect(getHoliday(tickForDate(2, 7))).toBeNull();
  });

  it("recurs in later years", () => {
    expect(getHoliday(DAYS_PER_YEAR * DAY)?.id).toBe("new-year");
  });
});

describe("seasonRentMultiplier", () => {
  it("returns a neutral 1 for kinds without a seasonal swing", () => {
    expect(seasonRentMultiplier("office", "summer")).toBe(1);
    expect(seasonRentMultiplier("condo", "winter")).toBe(1);
  });

  it("swings rooftop-bar hard between summer and winter", () => {
    expect(seasonRentMultiplier("rooftop-bar", "summer")).toBeGreaterThan(1.3);
    expect(seasonRentMultiplier("rooftop-bar", "winter")).toBeLessThan(0.7);
  });

  it("keeps every swing inside the documented gentle band", () => {
    const kinds = [
      "cafe",
      "cinema",
      "library",
      "restaurant",
      "shop",
      "hotel",
      "rooftop-garden",
      "rooftop-bar",
      "yoga-studio",
      "art-gallery",
      "podcast-studio",
    ] as const;
    const seasons = ["spring", "summer", "autumn", "winter"] as const;
    for (const kind of kinds) {
      for (const season of seasons) {
        const mul = seasonRentMultiplier(kind, season);
        expect(mul).toBeGreaterThanOrEqual(0.6);
        expect(mul).toBeLessThanOrEqual(1.45);
      }
    }
  });
});
