import type { Person, RoomKind } from "@vibescraper/shared";

/**
 * Daily-routine layer used by the person simulation.
 *
 * The goal is for the building to feel inhabited by *people with jobs*: a
 * Barista wakes at 4 AM and is heading home by lunchtime; a DJ sleeps
 * through breakfast and works after midnight; a Programmer:in stops at the
 * café before standing meetings. Each Person carries an `archetype` (e.g.
 * "Barista", "DJ", "Rentner:in") which maps to a *shift pattern* (`day` /
 * `early` / `evening` / `night`) plus behaviour flags (`morningCoffee`,
 * `afternoonBreak`, `multiMeals`). On top of that, the id-hash adds individual
 * variation (lunch hour, bed-time, eveningStyle), and a per-day {@link DayMood}
 * adds rare events (oversleep, work-late, sick day) so two Mondays in a row
 * don't look identical.
 */

export type Activity =
  | "sleep"
  | "work"
  | "eat"
  | "shop"
  | "leisure"
  | "commute"
  | "idle";

/** Room kinds eligible to host each activity. Picker uses nearest match. */
export const ACTIVITY_ROOMS: Record<Activity, RoomKind[]> = {
  sleep: ["condo", "hotel"],
  work: [
    "office",
    "coworking",
    "data-center",
    "housekeeping",
    "security",
    "podcast-studio",
  ],
  eat: ["restaurant", "cafe"],
  shop: ["shop", "art-gallery"],
  leisure: [
    "cinema",
    "party-hall",
    "cathedral",
    "rooftop-garden",
    "rooftop-bar",
    "library",
    "gym",
    "yoga-studio",
    "art-gallery",
    "cafe",
    "restaurant",
  ],
  commute: ["lobby", "metro"],
  idle: [],
};

/**
 * Shift pattern for a person's daily rhythm. Drives the entire shape of the
 * day, not just minor offsets:
 *  - `day`     classic 8-18 office worker, evening leisure
 *  - `early`   barista / cleaner / writer — up at dawn, off by lunch
 *  - `evening` waiter / composer / artist — sleeps in, peaks 16-23
 *  - `night`   DJ / security guard — sleeps through midday, works 22-6
 */
export type Shift = "day" | "early" | "evening" | "night";

/**
 * Per-person routine traits. Lifetime-stable: the same Person always has
 * the same profile across save/load.
 *
 * Fields split into two groups:
 *  - **Archetype-driven** (shift, morningCoffee, afternoonBreak, multiMeals):
 *    these are categorical and tie directly to the person's profession.
 *    Two Baristas both rise at dawn; two Programmers both swing by the café.
 *  - **Individual variation** (wakeOffset, workEndOffset, lunchHour, bedOffset,
 *    morningStyle, eveningStyle): seeded from the person id so two members
 *    of the same archetype still differ in micro-timing and post-work taste.
 */
export interface RoutineProfile {
  shift: Shift;
  archetype: string;
  /** Insert a café detour on the way to work (~50% of weekdays). */
  morningCoffee: boolean;
  /** Take a 15:00-ish coffee break (~40% of weekdays). */
  afternoonBreak: boolean;
  /** Eats more often through the day — retirees, writers. */
  multiMeals: boolean;
  /** -1..+2 hours added to the shift's default wake hour. */
  wakeOffset: number;
  /** -1..+2 hours added to the shift's default work-end hour. */
  workEndOffset: number;
  /** When this person takes their lunch hour (11..13 for day-shift). */
  lunchHour: number;
  /** -1..+2 hours added to default bedtime. */
  bedOffset: number;
  /** What this person does in the hour after waking, before work. */
  morningStyle: "direct" | "eat" | "leisure";
  /** Dominant after-work activity 17-19h (day shift). */
  eveningStyle: "eat" | "shop" | "leisure";
}

/**
 * Day-specific mood. Adds rare variety on top of the static profile so two
 * Mondays in a row don't look identical. Deterministic per (personId, day).
 */
export interface DayMood {
  /** Extra wake-shift today: -1 (early), 0 (normal), +1, +2 (overslept). */
  wakeShift: number;
  /** ~10% of weekdays — push work end ~3h later. */
  workLate: boolean;
  /** ~3% of weekdays — stay home all day, only break for meals. */
  sickDay: boolean;
  /** Roll for the morningCoffee detour today (only matters if profile.morningCoffee). */
  coffeeToday: boolean;
  /** Roll for the afternoon break today (only matters if profile.afternoonBreak). */
  breakToday: boolean;
  /** Extra snack today (only matters if profile.multiMeals). */
  extraMealToday: boolean;
}

interface ArchetypeTraits {
  shift: Shift;
  morningCoffee?: boolean;
  afternoonBreak?: boolean;
  multiMeals?: boolean;
}

/**
 * Maps the German archetype labels (defined in `packages/shared/src/persons.ts`)
 * to their real-world working rhythm. Anything not in this table falls through
 * to a `day` shift.
 */
const ARCHETYPE_TRAITS: Record<string, ArchetypeTraits> = {
  // --- Hospitality & shift work ---
  Barista: { shift: "early" },
  "Kellner:in": { shift: "evening", afternoonBreak: true },
  "Verkäufer:in": { shift: "day" },
  Putzkraft: { shift: "early" },
  Wachpersonal: { shift: "night" },
  "Bibliothekar:in": { shift: "day", afternoonBreak: true, multiMeals: true },
  "Kurator:in": { shift: "day", afternoonBreak: true },
  "Trainer:in": { shift: "early" },

  // --- Office / tech ---
  "Programmer:in": { shift: "day", morningCoffee: true, afternoonBreak: true },
  "Designer:in": { shift: "day", morningCoffee: true },
  "Manager:in": { shift: "day", morningCoffee: true },

  // --- Resident occupations ---
  "Architekt:in": { shift: "day", morningCoffee: true },
  "Komponist:in": { shift: "evening" },
  "Foundler:in": { shift: "day", morningCoffee: true, afternoonBreak: true },
  "Therapeut:in": { shift: "day", afternoonBreak: true },
  "Künstler:in": { shift: "evening" },
  "Forscher:in": { shift: "day", afternoonBreak: true },
  "Rentner:in": { shift: "day", multiMeals: true },
  DJ: { shift: "night" },
  "Schreiber:in": { shift: "early", morningCoffee: true, multiMeals: true },
  "Aktivist:in": { shift: "day" },

  // --- Hotel guests ---
  "Tourist:in": { shift: "day" },
  Geschäftsreisender: { shift: "day", morningCoffee: true },
  Konferenzgast: { shift: "day" },

  // --- Wedding ceremony archetypes (cathedral) ---
  Brautpaar: { shift: "day" },
  Trauzeuge: { shift: "day" },
  "Trauzeugin": { shift: "day" },
  Hochzeitsgast: { shift: "day" },
};

function routineHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function unitFromBits(seed: number, shift: number): number {
  return (((seed >>> shift) & 0x3ff) % 1000) / 1000;
}

export function profileForPerson(person: Person): RoutineProfile {
  const seed = routineHash(person.id);
  const wo = unitFromBits(seed, 0);
  const wakeOffset = wo < 0.18 ? -1 : wo < 0.55 ? 0 : wo < 0.85 ? 1 : 2;
  const we = unitFromBits(seed, 6);
  const workEndOffset = we < 0.20 ? -1 : we < 0.55 ? 0 : we < 0.82 ? 1 : 2;
  const lh = unitFromBits(seed, 12);
  const lunchHour = lh < 0.30 ? 11 : lh < 0.78 ? 12 : 13;
  const bo = unitFromBits(seed, 18);
  const bedOffset = bo < 0.18 ? -1 : bo < 0.55 ? 0 : bo < 0.85 ? 1 : 2;
  const ms = unitFromBits(seed, 4);
  const morningStyle: RoutineProfile["morningStyle"] =
    ms < 0.55 ? "direct" : ms < 0.82 ? "eat" : "leisure";
  const es = unitFromBits(seed, 14);
  const eveningStyle: RoutineProfile["eveningStyle"] =
    es < 0.45 ? "leisure" : es < 0.78 ? "eat" : "shop";

  const traits = ARCHETYPE_TRAITS[person.archetype] ?? { shift: "day" };

  return {
    archetype: person.archetype,
    shift: traits.shift,
    morningCoffee: traits.morningCoffee ?? false,
    afternoonBreak: traits.afternoonBreak ?? false,
    multiMeals: traits.multiMeals ?? false,
    wakeOffset,
    workEndOffset,
    lunchHour,
    bedOffset,
    morningStyle,
    eveningStyle,
  };
}

export function dayMoodForPerson(personId: string, dayIndex: number): DayMood {
  const seed = (routineHash(personId) ^ Math.imul(dayIndex | 0, 0x9e3779b1)) >>> 0;
  const r1 = unitFromBits(seed, 0);
  const r2 = unitFromBits(seed, 8);
  const r3 = unitFromBits(seed, 16);
  const r4 = unitFromBits(seed, 22);
  const r5 = unitFromBits(seed, 2);
  const r6 = unitFromBits(seed, 12);
  const sickDay = r1 < 0.03;
  const workLate = !sickDay && r2 < 0.10;
  const wakeShift =
    r3 < 0.06 ? -1 :
    r3 < 0.86 ? 0 :
    r3 < 0.96 ? 1 :
    2;
  return {
    wakeShift,
    workLate,
    sickDay,
    coffeeToday: r4 < 0.5,
    breakToday: r5 < 0.4,
    extraMealToday: r6 < 0.5,
  };
}

interface ActivityArgs {
  profile: RoutineProfile;
  mood: DayMood;
  hour: number;
  weekend: boolean;
  hasWorkInTower: boolean;
}

/**
 * Pick the activity a person should be doing right now. Branches on shift —
 * each shift defines its own day shape, then individual offsets shift the
 * boundaries by ±1-2h. Notably no shift emits "commute" — in-tower people
 * travel directly home → work → home and only use the lobby as transit.
 */
export function activityFromProfile(args: ActivityArgs): Activity {
  switch (args.profile.shift) {
    case "early":
      return activityShiftEarly(args);
    case "evening":
      return activityShiftEvening(args);
    case "night":
      return activityShiftNight(args);
    case "day":
    default:
      return activityShiftDay(args);
  }
}

/** Shared sick-day routine: stay home, only break for meals. */
function sickDayActivity(profile: RoutineProfile, mood: DayMood, hour: number): Activity {
  const wake = 9 + mood.wakeShift;
  const bed = 22 + profile.bedOffset;
  if (hour < wake) return "sleep";
  if (hour >= bed) return "sleep";
  if (hour === profile.lunchHour) return "eat";
  if (hour === 19) return "eat";
  return "idle";
}

/** Classic 9-to-5 with optional café detours. */
function activityShiftDay(args: ActivityArgs): Activity {
  const { profile, mood, hour, weekend, hasWorkInTower } = args;
  if (mood.sickDay) return sickDayActivity(profile, mood, hour);

  const wake = 7 + profile.wakeOffset + mood.wakeShift;
  const lunch = profile.lunchHour;
  const morningEnd = Math.min(wake + 1, lunch);
  const afternoonEnd = mood.workLate
    ? Math.max(20, 17 + profile.workEndOffset + 3)
    : 17 + profile.workEndOffset;
  const eveningEnd = mood.workLate ? 22 : 19 + profile.workEndOffset;
  const bed = 22 + profile.bedOffset + (mood.workLate ? 1 : 0);

  if (weekend) {
    const wWake = wake + 2;
    if (hour < wWake) return "sleep";
    if (hour < wWake + 1) return "eat";
    if (hour < 13) return profile.eveningStyle === "shop" ? "shop" : "leisure";
    if (hour < 14) return "eat";
    if (hour < 18) return profile.eveningStyle === "shop" ? "shop" : "leisure";
    if (hour < 20) return "eat";
    if (hour < bed + 1) return "leisure";
    return "sleep";
  }

  if (hour < wake) return "sleep";
  if (hour < morningEnd) {
    if (profile.morningStyle === "eat" || (profile.morningCoffee && mood.coffeeToday)) return "eat";
    if (profile.morningStyle === "leisure") return "leisure";
    return hasWorkInTower ? "work" : "leisure";
  }
  // Late-morning coffee break — slips into the workday after the meeting starts.
  if (profile.morningCoffee && mood.coffeeToday && hour === Math.max(morningEnd + 2, 10) && hour < lunch) {
    return "eat";
  }
  if (hour < lunch) return hasWorkInTower ? "work" : "leisure";
  if (hour < lunch + 1) return "eat";
  // Afternoon break ~15:00 (Therapeut:in / Programmer:in / Forscher:in).
  if (profile.afternoonBreak && mood.breakToday && hour === 15 && hour < afternoonEnd) return "eat";
  if (hour < afternoonEnd) return hasWorkInTower ? "work" : "leisure";
  if (hour < eveningEnd) return profile.eveningStyle;
  // Late-evening snack for multi-meal folks (retirees).
  if (profile.multiMeals && mood.extraMealToday && hour === 20) return "eat";
  if (hour < bed) return "leisure";
  return "sleep";
}

/** Pre-dawn riser: barista, cleaner, writer. Off by lunchtime. */
function activityShiftEarly(args: ActivityArgs): Activity {
  const { profile, mood, hour, weekend, hasWorkInTower } = args;
  if (mood.sickDay) return sickDayActivity(profile, mood, hour);

  const wake = 4 + profile.wakeOffset + mood.wakeShift;
  const workStart = wake + 1;
  const workEnd = (mood.workLate ? 14 : 13) + profile.workEndOffset;
  const bed = 21 + profile.bedOffset + (mood.workLate ? 1 : 0);

  if (weekend) {
    const wWake = wake + 3;
    if (hour < wWake) return "sleep";
    if (hour < wWake + 1) return "eat";
    if (hour < 14) return "leisure";
    if (hour < 15) return "eat";
    if (hour < 19) return profile.eveningStyle === "shop" ? "shop" : "leisure";
    if (hour < 20) return "eat";
    if (hour < bed) return profile.eveningStyle;
    return "sleep";
  }

  if (hour < wake) return "sleep";
  if (hour < workStart) return "eat"; // breakfast before the early shift
  // Mid-shift snack for multiMeals folk (a writer pausing for second breakfast).
  if (profile.multiMeals && hour === Math.max(workStart + 4, 9) && hour < workEnd) return "eat";
  if (hour < workEnd) return hasWorkInTower ? "work" : "leisure";
  if (hour < workEnd + 1) return "eat"; // proper lunch right after the shift
  if (hour < workEnd + 4) return "leisure";
  if (hour < workEnd + 5) return profile.eveningStyle;
  if (profile.multiMeals && mood.extraMealToday && hour === 18) return "eat";
  if (hour < bed) return "leisure";
  return "sleep";
}

/** Sleeps in, lazy day, peaks 16-23. Waiter, composer, artist. */
function activityShiftEvening(args: ActivityArgs): Activity {
  const { profile, mood, hour, weekend, hasWorkInTower } = args;
  if (mood.sickDay) return sickDayActivity(profile, mood, hour);

  const wake = 10 + profile.wakeOffset + mood.wakeShift;
  const workStart = 16 + profile.workEndOffset;
  const workEnd = mood.workLate ? 24 : 23 + profile.workEndOffset;
  // Hours 0..lateNightEnd cover the post-shift wind-down before bed.
  const lateNightEnd = 2 + Math.max(0, profile.bedOffset);

  // Early hours after the shift (post-work wind-down).
  if (hour < lateNightEnd) return "leisure";
  if (hour < wake) return "sleep";
  if (hour < wake + 1) return "eat"; // brunch
  if (hour < 14) return profile.eveningStyle === "shop" ? "shop" : "leisure";
  if (hour < 15) return "eat"; // pre-shift meal
  if (hour < workStart) return "leisure";
  // Mid-shift break (waiter pausing between dinner rushes).
  if (profile.afternoonBreak && hour === 20 && hour < workEnd) return "eat";
  if (hour < workEnd) return hasWorkInTower ? "work" : "leisure";
  return "leisure"; // post-shift before bed
}

/** Active at night, sleeps through the day. DJ, security. */
function activityShiftNight(args: ActivityArgs): Activity {
  const { profile, mood, hour, hasWorkInTower } = args;
  if (mood.sickDay) return sickDayActivity(profile, mood, hour);

  // Schedule wraps midnight. Anchors are roughly:
  //   work     22..6  (with a 3 AM mid-shift snack)
  //   eat      6..7
  //   leisure  7..8
  //   sleep    8..16
  //   eat      16..17
  //   leisure  17..19
  //   pre-shift eveningStyle 19..22
  //
  // Per-person offsets shift wake (16) and work-start (22) by ±1-2h.
  const wake = 16 + profile.wakeOffset;
  const preShiftStart = wake + 3;          // ~19
  const shiftStart = 22 + profile.wakeOffset;
  const shiftEnd = 6 + profile.workEndOffset; // 5..8 next morning

  // Working hours wrap across midnight: hour ∈ [shiftStart, 24) ∪ [0, shiftEnd)
  const isWorkingHour =
    (hour >= shiftStart) ||
    (hour < shiftEnd);
  if (isWorkingHour) {
    if (hour === 3) return "eat"; // mid-shift snack
    return hasWorkInTower ? "work" : "leisure";
  }
  if (hour < shiftEnd + 1) return "eat";    // post-shift breakfast
  if (hour < shiftEnd + 2) return "leisure";
  if (hour < wake) return "sleep";
  if (hour < wake + 1) return "eat";        // wake-up dinner
  if (hour < preShiftStart) return "leisure";
  if (hour < shiftStart) return profile.eveningStyle;
  return "leisure";
}

/**
 * Public façade: given a Person and a sim-tick, return the activity they
 * should be performing right now. Encapsulates profile + day-mood lookup
 * + role dispatch (off-tower employee vs. guest vs. resident) so callers
 * outside the renderer (PersonDetail timeline, tooltips, debug overlays)
 * can compute the same answer without re-implementing the whole engine.
 *
 * Returns `{ activity, absent }` — `absent: true` means the person is
 * currently outside the tower (off-tower employee outside their shift).
 * For drawing a 24h schedule timeline, treat `absent` as a distinct
 * "away" state instead of folding it back into `activity`.
 */
export function activityForPersonAt(
  person: Person,
  hour: number,
  simTick: number,
): { activity: Activity; absent: boolean } {
  const profile = profileForPerson(person);
  const dayIndex = Math.floor(simTick / (24 * 60));
  const mood = dayMoodForPerson(person.id, dayIndex);
  const weekend = (((dayIndex % 7) + 7) % 7) >= 5;

  if (person.role === "employee" && person.homeRoomId === null) {
    if (isOffTowerWorkingHour(profile, mood, hour, weekend)) {
      return { activity: "work", absent: false };
    }
    return { activity: "idle", absent: true };
  }
  if (person.role === "guest") {
    const guestWake = 8 + profile.wakeOffset;
    const guestBed = 23 + profile.bedOffset;
    if (hour < guestWake || hour >= guestBed) return { activity: "sleep", absent: false };
    if (hour < guestWake + 1) return { activity: "eat", absent: false };
    if (hour >= profile.lunchHour && hour < profile.lunchHour + 1) {
      return { activity: "eat", absent: false };
    }
    if (hour >= 13 && hour < 17) return { activity: "leisure", absent: false };
    if (hour >= 17 && hour < 19) return { activity: profile.eveningStyle, absent: false };
    if (hour >= 19 && hour < 20) return { activity: "eat", absent: false };
    if (hour >= 20 && hour < 22) return { activity: "leisure", absent: false };
    return { activity: "idle", absent: false };
  }
  const activity = activityFromProfile({
    profile,
    mood,
    hour,
    weekend,
    hasWorkInTower: !!person.workRoomId,
  });
  return { activity, absent: false };
}

/**
 * Whether an off-tower employee is on shift right now (so they should be
 * present in the tower). The shift defines when they enter via the lobby
 * and when they leave it again. Outside this window they're `absent`.
 */
export function isOffTowerWorkingHour(
  profile: RoutineProfile,
  mood: DayMood,
  hour: number,
  weekend: boolean,
): boolean {
  if (mood.sickDay) return false;
  switch (profile.shift) {
    case "early": {
      const start = 5 + profile.wakeOffset + mood.wakeShift;
      const end = (mood.workLate ? 14 : 13) + profile.workEndOffset;
      return hour >= start && hour < end;
    }
    case "evening": {
      const start = 16 + profile.wakeOffset;
      const end = mood.workLate ? 24 : 23 + profile.workEndOffset;
      return hour >= start && hour < end;
    }
    case "night": {
      const start = 22 + profile.wakeOffset;
      const endNext = 6 + profile.workEndOffset;
      return hour >= start || hour < endNext;
    }
    case "day":
    default: {
      if (weekend) {
        const start = 10 + profile.wakeOffset;
        const end = 15 + profile.workEndOffset;
        return hour >= start && hour < end;
      }
      const start = 8 + profile.wakeOffset + mood.wakeShift;
      const end = mood.workLate
        ? Math.max(20, 18 + profile.workEndOffset + 2)
        : 18 + profile.workEndOffset;
      return hour >= start && hour < end;
    }
  }
}
