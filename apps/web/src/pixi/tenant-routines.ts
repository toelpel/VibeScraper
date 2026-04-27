import type { RoomKind } from "@vibescraper/shared";

/**
 * Daily-routine layer used by the tenant-avatars renderer.
 *
 * Each avatar has a *role* (where they "live" or "work") and an *activity*
 * derived from the current sim-hour. The goal is for the building to feel
 * inhabited: residents wake up in condos, commute to office floors during
 * the day, hit shops/restaurants in the evening, and return home at night.
 */

export type AvatarRole = "resident" | "worker" | "visitor";

export type Activity =
  | "sleep"
  | "work"
  | "eat"
  | "shop"
  | "leisure"
  | "commute"
  | "idle";

/** Room kinds eligible to host each activity. Order is preference-rough. */
export const ACTIVITY_ROOMS: Record<Activity, RoomKind[]> = {
  sleep: ["condo", "hotel"],
  work: [
    "office",
    "coworking",
    "data-center",
    "housekeeping",
    "security",
  ],
  eat: ["restaurant"],
  shop: ["shop", "rooftop-garden"],
  leisure: [
    "cinema",
    "party-hall",
    "cathedral",
    "rooftop-garden",
    "restaurant",
  ],
  commute: ["lobby", "metro"],
  idle: [],
};

/**
 * For a given sim-hour (0..23), what activities should this role prefer?
 *
 * Residents follow the classic "wake → work → unwind → sleep" arc on weekdays.
 * On weekends (`weekend=true`) they sleep in, brunch, then float between
 * shopping, leisure, and home — no commute, no work shifts.
 * Workers (people whose home is a service room — housekeeping/security)
 * still show up on weekends but with a softer schedule.
 * Visitors (hotel guests etc.) ignore the weekday/weekend split.
 */
export function preferredActivity(
  role: AvatarRole,
  hour: number,
  weekend = false,
): Activity {
  if (role === "resident") {
    if (weekend) {
      // Weekend: sleep in until 9, brunch, leisurely day, late night out.
      if (hour < 9) return "sleep";
      if (hour < 11) return "eat";
      if (hour < 14) return "shop";
      if (hour < 17) return "leisure";
      if (hour < 19) return "eat";
      if (hour < 24) return "leisure";
      return "sleep";
    }
    if (hour < 6) return "sleep";
    if (hour < 8) return "commute";
    if (hour < 12) return "work";
    if (hour < 13) return "eat";
    if (hour < 17) return "work";
    if (hour < 19) return "commute";
    if (hour < 22) return "leisure";
    return "sleep";
  }
  if (role === "worker") {
    if (weekend) {
      // Skeleton crew on weekends — late start, early finish.
      if (hour < 9) return "sleep";
      if (hour < 11) return "commute";
      if (hour < 14) return "work";
      if (hour < 15) return "eat";
      if (hour < 18) return "work";
      if (hour < 21) return "leisure";
      return "sleep";
    }
    if (hour < 6) return "sleep";
    if (hour < 8) return "commute";
    if (hour < 12) return "work";
    if (hour < 13) return "eat";
    if (hour < 18) return "work";
    if (hour < 20) return "leisure";
    return "sleep";
  }
  // visitor
  if (hour < 10 || hour > 22) return "idle";
  if (hour < 12) return "shop";
  if (hour < 14) return "eat";
  if (hour < 18) return "shop";
  return "leisure";
}

/**
 * Classify a freshly-spawned avatar into a role based on the kind of room
 * they were born into. Residents are anyone living in a Condo/Hotel; workers
 * are people whose "home" is a service room they tend.
 */
export function roleForHomeKind(kind: RoomKind): AvatarRole {
  if (kind === "condo" || kind === "hotel") return "resident";
  return "worker";
}

/**
 * Given the current activity and the live room set (already filtered to
 * non-transport kinds), pick the best room id to migrate to. Returns null
 * if no room of any matching kind exists.
 *
 * `homeRoomId` is preferred when sleeping so residents return to *their*
 * apartment, not a random condo across the tower.
 */
export function pickActivityRoom(
  activity: Activity,
  rooms: { id: string; kind: RoomKind }[],
  homeRoomId: string | null,
  rng: () => number,
): string | null {
  const eligible = ACTIVITY_ROOMS[activity];
  if (eligible.length === 0) return null;
  if (activity === "sleep" && homeRoomId) {
    if (rooms.some((r) => r.id === homeRoomId)) return homeRoomId;
  }
  // Iterate kinds in preference order — first non-empty wins, then random within.
  for (const k of eligible) {
    const matches = rooms.filter((r) => r.kind === k);
    if (matches.length === 0) continue;
    const pick = matches[Math.floor(rng() * matches.length)];
    return pick ? pick.id : null;
  }
  return null;
}
