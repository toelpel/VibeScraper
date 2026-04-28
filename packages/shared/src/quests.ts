import { computeCommute } from "./commute.js";
import type { GameState, TowerStars } from "./game-state.js";
import type { RoomKind } from "./rooms.js";
import { dayOfMonth, getSeason, monthOfYear, type Season } from "./time.js";

/**
 * Quests are optional goals the player can pursue for cash rewards. They're
 * curated (not procedural) so each one can be tuned for pacing. Progress is
 * derived from `GameState` on demand — we don't track incremental counters,
 * just the "completed" set so saves stay small and deterministic.
 */
export type QuestCondition =
  | { kind: "room-count"; room: RoomKind; count: number }
  | { kind: "stars-reached"; stars: TowerStars }
  | { kind: "cash-above"; amount: number }
  | { kind: "any-of-rooms"; rooms: RoomKind[]; count: number }
  | { kind: "commute-under"; minutes: number }
  | { kind: "wedding-completed" }
  /** Place a specific room during a specific season. */
  | { kind: "room-in-season"; room: RoomKind; season: Season }
  /** Own ≥ count of a room while it's currently a specific season. */
  | { kind: "room-count-in-season"; room: RoomKind; count: number; season: Season }
  /** Own at least one of every listed room on a specific calendar date (month/day). */
  | { kind: "rooms-on-date"; rooms: RoomKind[]; month: number; day: number }
  /**
   * Total simulated population (state.persons.length). Evergreen filler — never
   * blocks on tech, scales with the tower's natural growth.
   */
  | { kind: "persons-count"; count: number }
  /**
   * Total placed rooms across every kind (incl. lobbies/stairs). Evergreen
   * filler that rewards tower size without demanding any specific unlock.
   */
  | { kind: "total-room-count"; count: number };

export interface Quest {
  id: string;
  title: string;
  blurb: string;
  reward: number;
  /** Minimum stars to show this quest to the player. */
  minStars: TowerStars;
  condition: QuestCondition;
}

export const QUESTS: Quest[] = [
  {
    id: "first-office",
    title: "Erste Mieter",
    blurb: "Platziere 3 Büros.",
    reward: 150_000,
    minStars: 1,
    condition: { kind: "room-count", room: "office", count: 3 },
  },
  {
    id: "home-sweet-home",
    title: "Zuhause",
    blurb: "Platziere 2 Condos.",
    reward: 120_000,
    minStars: 1,
    condition: { kind: "room-count", room: "condo", count: 2 },
  },
  {
    id: "move-people",
    title: "Vertikaler Verkehr",
    blurb: "Platziere eine durchgehende Aufzugsäule über 4 Etagen.",
    reward: 200_000,
    minStars: 1,
    condition: { kind: "room-count", room: "elevator-shaft", count: 4 },
  },
  {
    id: "food-and-retail",
    title: "Versorgung",
    blurb: "Bau mindestens ein Restaurant und einen Shop.",
    reward: 180_000,
    minStars: 2,
    condition: { kind: "any-of-rooms", rooms: ["restaurant", "shop"], count: 2 },
  },
  {
    id: "reach-3-stars",
    title: "Etabliert",
    blurb: "Erreiche 3 Sterne.",
    reward: 500_000,
    minStars: 2,
    condition: { kind: "stars-reached", stars: 3 },
  },
  {
    id: "eco-pivot",
    title: "Grüne Wende",
    blurb: "Platziere einen Rooftop-Garten und einen EV-Charger.",
    reward: 250_000,
    minStars: 2,
    condition: { kind: "any-of-rooms", rooms: ["rooftop-garden", "ev-charger"], count: 2 },
  },
  {
    id: "datacenter-boom",
    title: "Digital hoch hinaus",
    blurb: "Baue ein Datacenter.",
    reward: 400_000,
    minStars: 3,
    condition: { kind: "room-count", room: "data-center", count: 1 },
  },
  {
    id: "millionaire",
    title: "Erste Million",
    blurb: "Erreiche 2 Mio. $ Kasse.",
    reward: 300_000,
    minStars: 1,
    condition: { kind: "cash-above", amount: 2_000_000 },
  },
  {
    id: "commute-30min",
    title: "Smooth Commute",
    blurb: "Halte die Ø Pendelzeit unter 30 min — exzellent.",
    reward: 350_000,
    minStars: 2,
    condition: { kind: "commute-under", minutes: 30 },
  },
  {
    id: "host-wedding",
    title: "Hochzeit ausrichten",
    blurb: "Setze in deiner Cathedral eine Hochzeit an und feiere mit der Stadt.",
    reward: 1_000_000,
    minStars: 5,
    condition: { kind: "wedding-completed" },
  },
  // ---------- Saisonale Quests (Phase 3 · Seasons-and-Calendar) ----------
  // Engine uses `state.tick` snapshots, so these complete the moment the
  // condition is true on the periodic quest re-eval. They reward both cash
  // and tech-points like the rest of the catalog.
  {
    id: "festive-rooftop",
    title: "Rooftop im Sommer",
    blurb: "Eröffne eine Rooftop-Bar während des Sommers.",
    reward: 250_000,
    minStars: 3,
    condition: { kind: "room-in-season", room: "rooftop-bar", season: "summer" },
  },
  {
    id: "winter-warmth",
    title: "Winter-Wärme",
    blurb: "Halte 2 Cafés warm, solange Winter herrscht.",
    reward: 200_000,
    minStars: 2,
    condition: { kind: "room-count-in-season", room: "cafe", count: 2, season: "winter" },
  },
  {
    id: "shadow-night-peak",
    title: "Schattennacht-Peak",
    blurb: "Habe an Schattennacht (Monat 8 / Tag 30) ein Kino und eine Party-Hall offen.",
    reward: 300_000,
    minStars: 4,
    condition: { kind: "rooms-on-date", rooms: ["cinema", "party-hall"], month: 8, day: 30 },
  },
  // ---------- Evergreen filler (Phase 3.3 · anti-soft-lock) ----------
  // Always-doable goals that don't depend on tech-locked rooms. Keep the
  // player moving (and earning small TP) even if the curated catalog is
  // gated behind unlocks they can't currently afford. Rewards are kept
  // intentionally small — each pays 1–2 TP — so they're a safety net,
  // not a shortcut around the tech tree.
  {
    id: "evergreen-stairs",
    title: "Treppensteiger",
    blurb: "Verbaue 4 Treppen für die ersten Etagen.",
    reward: 80_000,
    minStars: 1,
    condition: { kind: "room-count", room: "stairs", count: 4 },
  },
  {
    id: "evergreen-office-district",
    title: "Bürobezirk",
    blurb: "Halte 8 Büros gleichzeitig offen.",
    reward: 140_000,
    minStars: 2,
    condition: { kind: "room-count", room: "office", count: 8 },
  },
  {
    id: "evergreen-condo-cluster",
    title: "Wachstums-Schritt",
    blurb: "Halte 8 Condos gleichzeitig offen.",
    reward: 140_000,
    minStars: 2,
    condition: { kind: "room-count", room: "condo", count: 8 },
  },
  {
    id: "evergreen-population-30",
    title: "Bewohner-Boom",
    blurb: "30 Personen leben oder arbeiten gleichzeitig im Turm.",
    reward: 120_000,
    minStars: 2,
    condition: { kind: "persons-count", count: 30 },
  },
  {
    id: "evergreen-tower-size-30",
    title: "Vertikales Quartier",
    blurb: "Platziere insgesamt 30 Räume (jegliche Art).",
    reward: 150_000,
    minStars: 2,
    condition: { kind: "total-room-count", count: 30 },
  },
  {
    id: "evergreen-population-75",
    title: "Vibrierende Skyline",
    blurb: "75 Personen gleichzeitig im Turm.",
    reward: 180_000,
    minStars: 3,
    condition: { kind: "persons-count", count: 75 },
  },
  {
    id: "evergreen-commute-22",
    title: "Pendel-Profi",
    blurb: "Halte die Ø Pendelzeit unter 22 min — nahezu perfekt.",
    reward: 200_000,
    minStars: 3,
    condition: { kind: "commute-under", minutes: 22 },
  },
  // Late-game evergreens. Higher thresholds so an already-developed tower
  // doesn't immediately grandfather the entire pool. Same conservative
  // payout band — the grandfather safety net protects against retro-flood.
  {
    id: "evergreen-condo-cluster-16",
    title: "Wohnkomplex",
    blurb: "Halte 16 Condos gleichzeitig offen.",
    reward: 180_000,
    minStars: 3,
    condition: { kind: "room-count", room: "condo", count: 16 },
  },
  {
    id: "evergreen-tower-size-60",
    title: "Stadt im Turm",
    blurb: "Platziere insgesamt 60 Räume.",
    reward: 180_000,
    minStars: 4,
    condition: { kind: "total-room-count", count: 60 },
  },
  {
    id: "evergreen-population-150",
    title: "Metropole vertikal",
    blurb: "150 Personen gleichzeitig im Turm.",
    reward: 200_000,
    minStars: 4,
    condition: { kind: "persons-count", count: 150 },
  },
  {
    id: "evergreen-commute-18",
    title: "Pendel-Meisterklasse",
    blurb: "Halte die Ø Pendelzeit unter 18 min — Weltklasse.",
    reward: 250_000,
    minStars: 4,
    condition: { kind: "commute-under", minutes: 18 },
  },
];

export function isQuestComplete(quest: Quest, state: GameState): boolean {
  const c = quest.condition;
  switch (c.kind) {
    case "room-count":
      return state.rooms.filter((r) => r.kind === c.room).length >= c.count;
    case "any-of-rooms":
      return state.rooms.filter((r) => c.rooms.includes(r.kind)).length >= c.count;
    case "stars-reached":
      return state.stars >= c.stars;
    case "cash-above":
      return state.cash >= c.amount;
    case "commute-under": {
      const commute = computeCommute(state.rooms, state.persons);
      if (commute.sampleSize === 0) return false;
      return commute.averageMinutes <= c.minutes;
    }
    case "wedding-completed":
      return (state.completedAt ?? null) !== null;
    case "room-in-season": {
      // Snapshot check: at least one matching room AND it's currently the
      // expected season. The quest only credits while the calendar window is
      // still open, so the player has to time the build right.
      if (getSeason(state.tick) !== c.season) return false;
      return state.rooms.some((r) => r.kind === c.room);
    }
    case "room-count-in-season": {
      if (getSeason(state.tick) !== c.season) return false;
      return state.rooms.filter((r) => r.kind === c.room).length >= c.count;
    }
    case "rooms-on-date": {
      if (monthOfYear(state.tick) !== c.month || dayOfMonth(state.tick) !== c.day) return false;
      // Must own at least one of every listed kind.
      return c.rooms.every((kind) => state.rooms.some((r) => r.kind === kind));
    }
    case "persons-count":
      return (state.persons ?? []).length >= c.count;
    case "total-room-count":
      return state.rooms.length >= c.count;
  }
}

/** Progress in range 0..1 — used for progress bars. */
export function questProgress(quest: Quest, state: GameState): number {
  const c = quest.condition;
  switch (c.kind) {
    case "room-count":
      return Math.min(1, state.rooms.filter((r) => r.kind === c.room).length / c.count);
    case "any-of-rooms":
      return Math.min(1, state.rooms.filter((r) => c.rooms.includes(r.kind)).length / c.count);
    case "stars-reached":
      return Math.min(1, state.stars / c.stars);
    case "cash-above":
      return Math.min(1, state.cash / c.amount);
    case "commute-under": {
      const commute = computeCommute(state.rooms, state.persons);
      if (commute.sampleSize === 0) return 0;
      // Progress grows as commute approaches (and stays under) target.
      return Math.max(0, Math.min(1, c.minutes / Math.max(0.1, commute.averageMinutes)));
    }
    case "wedding-completed": {
      // Three coarse steps: cathedral built (0.33) → wedding scheduled (0.66) → completed (1).
      if ((state.completedAt ?? null) !== null) return 1;
      if (state.wedding && state.wedding.phase === "active") return 0.85;
      if (state.wedding) return 0.66;
      const hasCathedral = state.rooms.some((r) => r.kind === "cathedral");
      return hasCathedral ? 0.33 : 0;
    }
    case "room-in-season": {
      const haveRoom = state.rooms.some((r) => r.kind === c.room);
      const inSeason = getSeason(state.tick) === c.season;
      // Two steps: room built (0.5) → season-window matches (1.0).
      if (haveRoom && inSeason) return 1;
      if (haveRoom || inSeason) return 0.5;
      return 0;
    }
    case "room-count-in-season": {
      const inSeason = getSeason(state.tick) === c.season;
      const haveCount = state.rooms.filter((r) => r.kind === c.room).length;
      const buildProgress = Math.min(1, haveCount / c.count);
      // Half the bar is "have the rooms", half is "season is right".
      return inSeason ? buildProgress : buildProgress * 0.5;
    }
    case "rooms-on-date": {
      const haveAll = c.rooms.every((kind) => state.rooms.some((r) => r.kind === kind));
      const onDate = monthOfYear(state.tick) === c.month && dayOfMonth(state.tick) === c.day;
      if (haveAll && onDate) return 1;
      if (haveAll) return 0.6;
      const partialOwn = c.rooms.filter((kind) => state.rooms.some((r) => r.kind === kind)).length / c.rooms.length;
      return partialOwn * 0.6;
    }
    case "persons-count":
      return Math.min(1, (state.persons ?? []).length / c.count);
    case "total-room-count":
      return Math.min(1, state.rooms.length / c.count);
  }
}
