import { computeCommute } from "./commute.js";
import type { GameState, TowerStars } from "./game-state.js";
import type { RoomKind } from "./rooms.js";
import { totalOccupancyFromState } from "./tenants.js";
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
  /**
   * Own at least one of EVERY listed kind. ("any-of-rooms" with count 2 was
   * used for "ein Restaurant und einen Shop" — two shops satisfied it.)
   */
  | { kind: "all-of-rooms"; rooms: RoomKind[] }
  | { kind: "commute-under"; minutes: number }
  | { kind: "wedding-completed" }
  /** Place a specific room during a specific season. */
  | { kind: "room-in-season"; room: RoomKind; season: Season }
  /** Own ≥ count of a room while it's currently a specific season. */
  | { kind: "room-count-in-season"; room: RoomKind; count: number; season: Season }
  /** Own at least one of every listed room on a specific calendar date (month/day). */
  | { kind: "rooms-on-date"; rooms: RoomKind[]; month: number; day: number }
  /**
   * People in the tower right now — the same head count the star gates,
   * the PulseBar and the scenarios use (`totalOccupancy`: residents,
   * guests, employees plus current visitors). Evergreen filler — never
   * blocks on tech, scales with the tower's natural growth.
   */
  | { kind: "persons-count"; count: number }
  /**
   * Total placed rooms across every kind (incl. lobbies/stairs). Evergreen
   * filler that rewards tower size without demanding any specific unlock.
   */
  | { kind: "total-room-count"; count: number }
  /**
   * Number of researched tech nodes. Tutorial-style nudge to actually
   * engage with the tech tree — pairs well with starter TP rewards so the
   * player notices the "spend → unlock → bigger tower" loop.
   */
  | { kind: "nodes-researched"; count: number };

export interface Quest {
  id: string;
  title: string;
  blurb: string;
  reward: number;
  /** Minimum stars to show this quest to the player. */
  minStars: TowerStars;
  condition: QuestCondition;
}

/**
 * The catalog is grouped by minStars so the player always sees a *band* of
 * achievable goals at every tier. Counts per band:
 *
 *   1★ — 9 quests, ~13 TP, ~$1.0M cash. All conditions use ONLY starter
 *        rooms (lobby/office/condo/stairs/elevator-shaft) so a fresh tower
 *        can clear them without spending TP. Several are sequels (3 → 6
 *        offices, 2 → 5 condos, 4 → 8 verticals) so the panel never empties
 *        the way it did pre-overhaul.
 *   2★ — 11 quests, mid-tier curated + evergreens.
 *   3★ — 7 quests, late-mid expansion + tech-engagement nudge.
 *   4★ — 4 quests, endgame stretch goals.
 *   5★ — 1 quest (the cathedral wedding).
 *
 * Reward sizing follows `questTechReward` bands (≥150k → 2 TP, ≥250k → 3
 * TP, ≥400k → 4 TP). Most filler intentionally lands in the 1-TP band
 * (<150k) so the catalog adds breadth, not flood.
 */
export const QUESTS: Quest[] = [
  // ───────────────────────── 1★ — Onboarding ─────────────────────────
  // Sequels and complements so the panel keeps refilling as the player
  // expands. Vertical-transport quests accept stairs OR elevator-shaft —
  // forcing one or the other was the chief complaint that triggered this
  // overhaul.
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
    reward: 150_000,
    minStars: 1,
    condition: { kind: "room-count", room: "condo", count: 2 },
  },
  {
    id: "move-people",
    title: "Vertikaler Verkehr",
    blurb: "Verbaue 4 Treppen oder Aufzugschächte — wie du willst.",
    reward: 150_000,
    minStars: 1,
    condition: { kind: "any-of-rooms", rooms: ["stairs", "elevator-shaft"], count: 4 },
  },
  {
    id: "office-row",
    title: "Bürozeile",
    blurb: "Bau die Belegschaft aus — 6 Büros gleichzeitig offen.",
    reward: 80_000,
    minStars: 1,
    condition: { kind: "room-count", room: "office", count: 6 },
  },
  {
    id: "condo-row",
    title: "Wohnzeile",
    blurb: "5 Condos halten den Wohnanteil im Tower gesund.",
    reward: 80_000,
    minStars: 1,
    condition: { kind: "room-count", room: "condo", count: 5 },
  },
  {
    id: "evergreen-stairs",
    title: "Hochhaus",
    blurb: "8 Treppen oder Aufzugschächte — der Tower wächst in die Höhe.",
    reward: 80_000,
    minStars: 1,
    condition: { kind: "any-of-rooms", rooms: ["stairs", "elevator-shaft"], count: 8 },
  },
  {
    id: "early-skyline",
    title: "Erste Silhouette",
    blurb: "Platziere insgesamt 15 Räume — die Skyline wird sichtbar.",
    reward: 150_000,
    minStars: 1,
    condition: { kind: "total-room-count", count: 15 },
  },
  {
    id: "first-population",
    title: "Erste Belegschaft",
    blurb: "20 Menschen sind gleichzeitig im Tower.",
    reward: 80_000,
    minStars: 1,
    condition: { kind: "persons-count", count: 20 },
  },
  {
    id: "first-research",
    title: "Erste Forschung",
    blurb: "Erforsche deinen ersten Tech-Knoten — deine Tech-Punkte wollen ausgegeben werden.",
    reward: 80_000,
    minStars: 1,
    condition: { kind: "nodes-researched", count: 1 },
  },
  {
    id: "research-3-nodes",
    title: "Forschungs-Drang",
    blurb: "Erforsche 3 Tech-Knoten — der Pfad nimmt Form an.",
    reward: 100_000,
    minStars: 1,
    condition: { kind: "nodes-researched", count: 3 },
  },
  {
    id: "first-50-people",
    title: "Bewohner-Stadt",
    blurb: "50 Menschen sind gleichzeitig im Tower.",
    reward: 150_000,
    minStars: 1,
    condition: { kind: "persons-count", count: 50 },
  },

  // ───────────────────────── 2★ — Etablierung ─────────────────────────
  {
    id: "first-million",
    title: "Erste Million",
    blurb: "Erwirtschafte $1M in der Kasse — solider Cashflow.",
    reward: 200_000,
    minStars: 2,
    condition: { kind: "cash-above", amount: 1_000_000 },
  },
  {
    id: "food-and-retail",
    title: "Versorgung",
    blurb: "Bau mindestens ein Restaurant und einen Shop.",
    reward: 180_000,
    minStars: 2,
    condition: { kind: "all-of-rooms", rooms: ["restaurant", "shop"] },
  },
  {
    id: "reach-3-stars",
    title: "Etabliert",
    blurb: "Erreiche 3 Sterne.",
    reward: 400_000,
    minStars: 2,
    condition: { kind: "stars-reached", stars: 3 },
  },
  {
    id: "eco-pivot",
    title: "Grüne Wende",
    blurb: "Platziere einen Rooftop-Garten und einen EV-Charger.",
    reward: 250_000,
    minStars: 2,
    condition: { kind: "all-of-rooms", rooms: ["rooftop-garden", "ev-charger"] },
  },
  {
    id: "commute-30min",
    title: "Smooth Commute",
    blurb: "Halte die Ø Pendelzeit unter 30 min — exzellent.",
    reward: 200_000,
    minStars: 2,
    condition: { kind: "commute-under", minutes: 30 },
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
    blurb: "30 Menschen sind gleichzeitig im Tower.",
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

  // ───────────────────────── 3★ — Spezialisierung ─────────────────────────
  {
    id: "millionaire",
    title: "Zweite Million",
    blurb: "Erreiche $2M in der Kasse — der Tower trägt sich von selbst.",
    reward: 300_000,
    minStars: 3,
    condition: { kind: "cash-above", amount: 2_000_000 },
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
    id: "festive-rooftop",
    title: "Rooftop im Sommer",
    blurb: "Eröffne eine Rooftop-Bar während des Sommers.",
    reward: 250_000,
    minStars: 3,
    condition: { kind: "room-in-season", room: "rooftop-bar", season: "summer" },
  },
  {
    id: "hotel-duo",
    title: "Hotelbetrieb",
    blurb: "Halte 2 Hotels gleichzeitig offen — Gäste-Geschäft läuft.",
    reward: 200_000,
    minStars: 3,
    condition: { kind: "room-count", room: "hotel", count: 2 },
  },
  {
    id: "tech-specialist",
    title: "Spezialisierung",
    blurb: "Erforsche 5 Tech-Knoten — wähle deine Identität.",
    reward: 150_000,
    minStars: 3,
    condition: { kind: "nodes-researched", count: 5 },
  },
  {
    id: "tech-pioneer",
    title: "Forschungs-Pionier",
    blurb: "Erforsche 10 Tech-Knoten — strategisch breit aufgestellt.",
    reward: 250_000,
    minStars: 3,
    condition: { kind: "nodes-researched", count: 10 },
  },
  {
    id: "five-million",
    title: "Fünfte Million",
    blurb: "$5M in der Kasse — der Tower wirft konstant Profit ab.",
    reward: 400_000,
    minStars: 3,
    condition: { kind: "cash-above", amount: 5_000_000 },
  },
  {
    id: "first-100-people",
    title: "Hundertschaft",
    blurb: "100 Menschen gleichzeitig im Tower.",
    reward: 250_000,
    minStars: 3,
    condition: { kind: "persons-count", count: 100 },
  },
  {
    id: "evergreen-tower-size-45",
    title: "Wachsendes Quartier",
    blurb: "Platziere insgesamt 45 Räume.",
    reward: 200_000,
    minStars: 3,
    condition: { kind: "total-room-count", count: 45 },
  },
  {
    id: "evergreen-population-75",
    title: "Vibrierende Skyline",
    blurb: "75 Menschen gleichzeitig im Tower.",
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
  {
    id: "evergreen-condo-cluster-16",
    title: "Wohnkomplex",
    blurb: "Halte 16 Condos gleichzeitig offen.",
    reward: 180_000,
    minStars: 3,
    condition: { kind: "room-count", room: "condo", count: 16 },
  },

  // ───────────────────────── 4★ — Imperium ─────────────────────────
  {
    id: "shadow-night-peak",
    title: "Schattennacht-Peak",
    blurb: "Habe an der Schattennacht (30. Falllaub) ein Kino und einen Ballroom offen.",
    reward: 300_000,
    minStars: 4,
    condition: { kind: "rooms-on-date", rooms: ["cinema", "party-hall"], month: 8, day: 30 },
  },
  {
    id: "evergreen-tower-size-60",
    title: "Stadt im Tower",
    blurb: "Platziere insgesamt 60 Räume.",
    reward: 180_000,
    minStars: 4,
    condition: { kind: "total-room-count", count: 60 },
  },
  {
    id: "evergreen-population-150",
    title: "Metropole vertikal",
    blurb: "150 Menschen gleichzeitig im Tower.",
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
  {
    id: "tech-master",
    title: "Forschungs-Meisterschaft",
    blurb: "Erforsche 20 Tech-Knoten — ein gutes Viertel des Tech-Trees.",
    reward: 500_000,
    minStars: 4,
    condition: { kind: "nodes-researched", count: 20 },
  },
  {
    id: "ten-million",
    title: "Zehnte Million",
    blurb: "$10M in der Kasse — der Tower ist eine Marke.",
    reward: 600_000,
    minStars: 4,
    condition: { kind: "cash-above", amount: 10_000_000 },
  },

  // ───────────────────────── 5★ — Krönung ─────────────────────────
  {
    id: "host-wedding",
    title: "Hochzeit ausrichten",
    blurb: "Setze in deiner Cathedral eine Hochzeit an und feiere mit der Stadt.",
    reward: 1_000_000,
    minStars: 5,
    condition: { kind: "wedding-completed" },
  },
];

export function isQuestComplete(quest: Quest, state: GameState): boolean {
  const c = quest.condition;
  switch (c.kind) {
    case "room-count":
      return state.rooms.filter((r) => r.kind === c.room).length >= c.count;
    case "any-of-rooms":
      return state.rooms.filter((r) => c.rooms.includes(r.kind)).length >= c.count;
    case "all-of-rooms":
      return c.rooms.every((kind) => state.rooms.some((r) => r.kind === kind));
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
      return totalOccupancyFromState(state).people >= c.count;
    case "total-room-count":
      return state.rooms.length >= c.count;
    case "nodes-researched":
      return (state.unlockedNodes ?? []).length >= c.count;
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
    case "all-of-rooms":
      return c.rooms.filter((kind) => state.rooms.some((r) => r.kind === kind)).length / c.rooms.length;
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
      return Math.min(1, totalOccupancyFromState(state).people / c.count);
    case "total-room-count":
      return Math.min(1, state.rooms.length / c.count);
    case "nodes-researched":
      return Math.min(1, (state.unlockedNodes ?? []).length / c.count);
  }
}
