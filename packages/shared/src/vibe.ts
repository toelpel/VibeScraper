import type { PlacedRoom } from "./game-state.js";
import type { RoomKind } from "./rooms.js";

/**
 * Emergent "identity" of a tower, computed from its room mix. Unlike the
 * star rating (which tracks raw tower prestige), the vibe captures *character*.
 * Specific vibes can gate unique rooms or shift tenant archetypes in later
 * phases; for now it's a readable summary the player can steer.
 */
export type Vibe = "neutral" | "corporate" | "luxe" | "bohemian" | "gritty" | "eco";

/** Per-room weighting toward each vibe axis. Positive pushes toward it. */
const WEIGHTS: Record<RoomKind, Partial<Record<Vibe, number>>> = {
  lobby: {},
  office: { corporate: 2 },
  condo: { luxe: 1, bohemian: 1 },
  hotel: { luxe: 2, corporate: 1 },
  restaurant: { luxe: 2, bohemian: 1 },
  shop: { luxe: 1, gritty: 0.5 },
  housekeeping: { gritty: 1 },
  security: { corporate: 1, gritty: 1 },
  cinema: { bohemian: 2 },
  "party-hall": { bohemian: 2, luxe: 1 },
  metro: { gritty: 1, eco: 1 },
  cathedral: { luxe: 1, corporate: 0.5 },
  stairs: { eco: 0.3, gritty: 0.3 },
  "elevator-shaft": { corporate: 0.5 },
  "rooftop-garden": { eco: 3, luxe: 1 },
  coworking: { bohemian: 1, corporate: 1 },
  "data-center": { corporate: 2 },
  "ev-charger": { eco: 1.5 },
  warehouse: { gritty: 1.5, corporate: 0.5 },
  gym: { eco: 1, luxe: 1 },
  cafe: { bohemian: 1.5, luxe: 0.5 },
  library: { bohemian: 1, eco: 0.5 },
  clinic: { corporate: 1, luxe: 0.5 },
  "rooftop-bar": { luxe: 2.5, bohemian: 0.5 },
  "yoga-studio": { eco: 1.5, bohemian: 1, luxe: 0.5 },
  "podcast-studio": { bohemian: 1.5, corporate: 0.5 },
  "art-gallery": { bohemian: 2, luxe: 1.5 },
  // Untergrund — alles was unten passiert hat einen rauen, mysteriösen Zug.
  parking: { gritty: 1, corporate: 0.5 },
  storage: { gritty: 1.5 },
  "boiler-room": { gritty: 2 },
  workshop: { gritty: 1.5, eco: 0.5 },
  laundry: { gritty: 0.5, corporate: 0.5 },
  // Speakeasy ist DAS Bohemian-Highlight: prohibition-vibe, Geheimnis, Klasse.
  speakeasy: { bohemian: 3, luxe: 2 },
  "wine-cellar": { luxe: 2, bohemian: 0.5 },
};

export interface VibeReading {
  vibe: Vibe;
  /** 0..1 — how strongly expressed. Low = "neutral". */
  confidence: number;
  scores: Record<Vibe, number>;
}

const VIBE_LIST: Exclude<Vibe, "neutral">[] = [
  "corporate",
  "luxe",
  "bohemian",
  "gritty",
  "eco",
];

export function computeVibe(rooms: PlacedRoom[]): VibeReading {
  const scores: Record<Vibe, number> = {
    neutral: 0,
    corporate: 0,
    luxe: 0,
    bohemian: 0,
    gritty: 0,
    eco: 0,
  };
  for (const r of rooms) {
    const w = WEIGHTS[r.kind as RoomKind];
    if (!w) continue;
    for (const key of VIBE_LIST) {
      scores[key] += w[key] ?? 0;
    }
  }
  let topKey: Vibe = "neutral";
  let topScore = 0;
  let total = 0;
  for (const key of VIBE_LIST) {
    total += scores[key];
    if (scores[key] > topScore) {
      topScore = scores[key];
      topKey = key;
    }
  }
  const confidence = total === 0 ? 0 : Math.min(1, topScore / Math.max(6, total));
  if (topScore < 2) return { vibe: "neutral", confidence: 0, scores };
  return { vibe: topKey, confidence, scores };
}

export const VIBE_META: Record<Vibe, { label: string; blurb: string; color: string }> = {
  neutral: { label: "Neutral", blurb: "Noch kein klarer Charakter", color: "#9ca0a8" },
  corporate: { label: "Corporate", blurb: "Büros & Effizienz", color: "#7dc5ff" },
  luxe: { label: "Luxe", blurb: "Hotels, Gastro, Glamour", color: "#f5c451" },
  bohemian: { label: "Bohemian", blurb: "Kultur & Nachtleben", color: "#ff8ae0" },
  gritty: { label: "Gritty", blurb: "Robust, roh, realistisch", color: "#a8a8b4" },
  eco: { label: "Eco", blurb: "Grün, effizient, nachhaltig", color: "#9de6a8" },
};
