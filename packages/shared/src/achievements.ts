import { NEW_TOWER_START_TICK, type GameState } from "./game-state.js";
import { ROOM_SPECS } from "./rooms.js";
import { totalOccupancyFromState } from "./tenants.js";
import { computeVibe, type Vibe } from "./vibe.js";

/**
 * Achievements — long-term goals that outlive a single tower. Each one is a
 * pure predicate over a {@link GameState}; the web app evaluates them while
 * playing and remembers what has been earned across all towers.
 *
 * Several are deliberately mutually exclusive within one run (the five
 * vibe towers, "Treppenhaus-Held") — that is the point: they are reasons
 * to start another tower and build it differently.
 */
export interface AchievementDef {
  id: string;
  title: string;
  /** How to earn it — shown even while locked. */
  blurb: string;
  icon: string;
  group: "Aufstieg" | "Charakter" | "Baukunst" | "Meisterschaft";
  check: (state: GameState) => boolean;
}

const DAY = 24 * 60;

function people(state: GameState): number {
  return totalOccupancyFromState(state).people;
}

function has(state: GameState, kind: string): boolean {
  return state.rooms.some((r) => r.kind === kind);
}

function topFloor(state: GameState): number {
  let top = 0;
  for (const r of state.rooms) top = Math.max(top, r.floor + ROOM_SPECS[r.kind].height - 1);
  return top;
}

function daysPlayed(state: GameState): number {
  // Scenario towers and sandbox towers both start at NEW_TOWER_START_TICK.
  return (state.tick - NEW_TOWER_START_TICK) / DAY;
}

/** A clearly expressed vibe on a tower that is more than a sketch. */
function vibeTower(vibe: Exclude<Vibe, "neutral">): (state: GameState) => boolean {
  return (state) => {
    if (state.stars < 2) return false;
    const reading = computeVibe(state.rooms);
    return reading.vibe === vibe && reading.confidence >= 0.45;
  };
}

function meanResidentHappiness(state: GameState): { mean: number; count: number } {
  let sum = 0;
  let count = 0;
  for (const p of state.persons ?? []) {
    if (p.role !== "resident" || p.happiness === undefined) continue;
    sum += p.happiness;
    count++;
  }
  return { mean: count === 0 ? 0 : sum / count, count };
}

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  // ── Aufstieg ──
  { id: "grundstein", group: "Aufstieg", icon: "🧱", title: "Grundstein", blurb: "Baue 10 Räume.", check: (s) => s.rooms.length >= 10 },
  { id: "stars-2", group: "Aufstieg", icon: "⭐", title: "Auf der Karte", blurb: "Erreiche 2 Sterne.", check: (s) => s.stars >= 2 },
  { id: "stars-3", group: "Aufstieg", icon: "🌟", title: "Lokalprominenz", blurb: "Erreiche 3 Sterne.", check: (s) => s.stars >= 3 },
  { id: "stars-4", group: "Aufstieg", icon: "✨", title: "Wahrzeichen", blurb: "Erreiche 4 Sterne.", check: (s) => s.stars >= 4 },
  { id: "stars-5", group: "Aufstieg", icon: "👑", title: "Vertikal-Imperium", blurb: "Erreiche 5 Sterne.", check: (s) => s.stars >= 5 },
  { id: "wedding", group: "Aufstieg", icon: "💍", title: "Ja, ich will", blurb: "Feiere eine Hochzeit in der Kathedrale.", check: (s) => (s.completedAt ?? null) !== null },
  { id: "crowd-100", group: "Aufstieg", icon: "👥", title: "Volles Haus", blurb: "100 Menschen gleichzeitig im Tower.", check: (s) => people(s) >= 100 },
  { id: "crowd-500", group: "Aufstieg", icon: "🏙️", title: "Kleinstadt", blurb: "500 Menschen gleichzeitig im Tower.", check: (s) => people(s) >= 500 },

  // ── Charakter ── (one per vibe: five different towers)
  { id: "vibe-corporate", group: "Charakter", icon: "💼", title: "Glas & Stahl", blurb: "Ein 2★-Tower mit klarem Corporate-Charakter.", check: vibeTower("corporate") },
  { id: "vibe-luxe", group: "Charakter", icon: "🥂", title: "Erste Adresse", blurb: "Ein 2★-Tower mit klarem Luxe-Charakter.", check: vibeTower("luxe") },
  { id: "vibe-bohemian", group: "Charakter", icon: "🎨", title: "Künstlerkolonie", blurb: "Ein 2★-Tower mit klarem Bohemian-Charakter.", check: vibeTower("bohemian") },
  { id: "vibe-gritty", group: "Charakter", icon: "🔧", title: "Rauer Charme", blurb: "Ein 2★-Tower mit klarem Gritty-Charakter.", check: vibeTower("gritty") },
  { id: "vibe-eco", group: "Charakter", icon: "🌿", title: "Grüne Lunge", blurb: "Ein 2★-Tower mit klarem Eco-Charakter.", check: vibeTower("eco") },
  {
    id: "happy-tower", group: "Charakter", icon: "😊", title: "Hausgemeinschaft",
    blurb: "20+ Bewohner mit Ø Zufriedenheit von 80.",
    check: (s) => {
      const h = meanResidentHappiness(s);
      return h.count >= 20 && h.mean >= 80;
    },
  },

  // ── Baukunst ──
  { id: "skyline-20", group: "Baukunst", icon: "🗼", title: "Wolkenkratzer", blurb: "Baue bis Etage 20.", check: (s) => topFloor(s) + 1 >= 20 },
  { id: "deep-4", group: "Baukunst", icon: "⛏️", title: "Ganz unten", blurb: "Baue auf der tiefsten Untergrund-Etage.", check: (s) => s.rooms.some((r) => r.floor <= -4) },
  { id: "speakeasy", group: "Baukunst", icon: "🍸", title: "Psst …", blurb: "Eröffne ein Speakeasy.", check: (s) => has(s, "speakeasy") },
  { id: "collector", group: "Baukunst", icon: "🗂️", title: "Sammler", blurb: "20 verschiedene Raumtypen in einem Tower.", check: (s) => new Set(s.rooms.map((r) => r.kind)).size >= 20 },
  {
    id: "stairs-only", group: "Baukunst", icon: "🪜", title: "Treppenhaus-Held",
    blurb: "Erreiche 2 Sterne ohne einen einzigen Aufzug.",
    check: (s) => s.stars >= 2 && !has(s, "elevator-shaft"),
  },

  // ── Meisterschaft ──
  { id: "research-20", group: "Meisterschaft", icon: "⚛️", title: "Forschergeist", blurb: "Erforsche 20 Tech-Knoten.", check: (s) => (s.unlockedNodes?.length ?? 0) >= 20 },
  { id: "research-45", group: "Meisterschaft", icon: "🧠", title: "Universalgenie", blurb: "Erforsche 45 Tech-Knoten.", check: (s) => (s.unlockedNodes?.length ?? 0) >= 45 },
  { id: "cash-5m", group: "Meisterschaft", icon: "💰", title: "Fünf Millionen", blurb: "$5M in der Kasse.", check: (s) => s.cash >= 5_000_000 },
  { id: "speed-3", group: "Meisterschaft", icon: "⏱️", title: "Blitzstart", blurb: "3 Sterne innerhalb der ersten 40 Tage.", check: (s) => s.stars >= 3 && daysPlayed(s) <= 40 },
  {
    id: "iron-will", group: "Meisterschaft", icon: "🔥", title: "Eisern",
    blurb: "3 Sterne als «Eiserner Wille».",
    check: (s) => s.stars >= 3 && s.scenario?.id === "founder-eisern",
  },
];

/** IDs of every achievement the given tower currently satisfies. */
export function earnedAchievements(state: GameState): string[] {
  const out: string[] = [];
  for (const a of ACHIEVEMENTS) {
    if (a.check(state)) out.push(a.id);
  }
  return out;
}

export function getAchievement(id: string): AchievementDef | undefined {
  return ACHIEVEMENTS.find((a) => a.id === id);
}
