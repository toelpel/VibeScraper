import { computeCommute } from "./commute.js";
import type { GameState, TowerStars } from "./game-state.js";
import type { RoomKind } from "./rooms.js";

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
  | { kind: "wedding-completed" };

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
  }
}
