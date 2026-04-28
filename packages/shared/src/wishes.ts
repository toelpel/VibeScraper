import type { GameState } from "./game-state.js";
import type { Person, Wish } from "./persons.js";
import type { RoomKind } from "./rooms.js";

/**
 * Per-archetype wishlist. When a Person spawns, we consult this table to find
 * an amenity they'd love to see in the tower. The first entry that *isn't yet
 * built* becomes their wish; if all of them already exist, they spawn happy
 * and wishless.
 *
 * Order matters — earlier entries are stronger preferences. A Komponist:in
 * really wants a podcast-studio first, but will settle for a party-hall.
 *
 * Some archetypes intentionally overlap (multiple creatives wanting the
 * art-gallery) which keeps the wish-graph emergent: building one art-gallery
 * fulfils multiple wishes at once and cascades a happiness wave through the
 * tower.
 */
const WISHES_BY_ARCHETYPE: Record<string, RoomKind[]> = {
  // Resident archetypes — taste-driven wishes.
  "Komponist:in": ["podcast-studio", "party-hall", "rooftop-bar", "library"],
  "Künstler:in": ["art-gallery", "yoga-studio", "rooftop-bar"],
  "DJ": ["party-hall", "podcast-studio", "rooftop-bar"],
  "Architekt:in": ["coworking", "art-gallery", "rooftop-garden", "rooftop-bar"],
  "Therapeut:in": ["yoga-studio", "rooftop-garden", "clinic", "library"],
  "Forscher:in": ["data-center", "library", "clinic", "coworking"],
  "Rentner:in": ["library", "rooftop-garden", "clinic", "cafe"],
  "Schreiber:in": ["library", "cafe", "rooftop-garden"],
  "Aktivist:in": ["coworking", "rooftop-garden", "library", "art-gallery"],
  "Foundler:in": ["coworking", "podcast-studio", "gym", "cafe"],

  // Employee archetypes (when they happen to be residents — i.e. spawned with
  // a workplace as a resident-side hire).
  "Programmer:in": ["coworking", "cafe", "gym", "podcast-studio"],
  "Designer:in": ["coworking", "art-gallery", "cafe", "yoga-studio"],
  "Manager:in": ["coworking", "gym", "rooftop-bar"],
  "Barista": ["cafe", "library", "rooftop-bar"],
  "Kellner:in": ["restaurant", "rooftop-bar", "cafe"],
  "Verkäufer:in": ["shop", "art-gallery", "cafe"],
  "Putzkraft": ["housekeeping", "gym"],
  "Wachpersonal": ["security", "gym"],
  "Bibliothekar:in": ["library", "cafe", "art-gallery"],
  "Kurator:in": ["art-gallery", "library", "rooftop-bar"],
  "Trainer:in": ["gym", "yoga-studio", "rooftop-garden"],
};

/**
 * Universal fallback when an archetype has no matching entry above (e.g. a
 * future archetype label, or wedding guests). These are the most broadly
 * appealing rooms — almost everyone benefits from a café or a garden.
 */
const FALLBACK_AMENITIES: RoomKind[] = ["cafe", "gym", "library", "rooftop-garden"];

/**
 * Generate a wish for a freshly spawned person. Returns null if the tower
 * already has every amenity this person could possibly want — they spawn
 * content. The deterministic `rng` (seeded by caller from person.id) ensures
 * two saves with the same input produce the same wishes.
 */
export function generateWish(
  person: Person,
  state: GameState,
  tick: number,
  rng: () => number,
): Wish | null {
  const preferred = WISHES_BY_ARCHETYPE[person.archetype] ?? FALLBACK_AMENITIES;
  const towerKinds = new Set(state.rooms.map((r) => r.kind));
  const candidates = preferred.filter((k) => !towerKinds.has(k));
  if (candidates.length === 0) return null;
  // Bias toward the front of the preference list: 60% pick of [0..2], rest uniform.
  const r = rng();
  let idx: number;
  if (r < 0.6 && candidates.length >= 1) {
    idx = Math.min(candidates.length - 1, Math.floor(rng() * Math.min(3, candidates.length)));
  } else {
    idx = Math.floor(rng() * candidates.length);
  }
  const pick = candidates[idx] ?? candidates[0]!;
  return {
    kind: "amenity",
    amenityKind: pick,
    createdTick: tick,
    satisfiedTick: null,
  };
}

/**
 * Check whether a wish is satisfied right now. Pure function — does not
 * mutate. Caller is responsible for stamping `satisfiedTick` if true.
 */
export function isWishSatisfied(wish: Wish, state: GameState): boolean {
  if (wish.satisfiedTick !== null) return true;
  return state.rooms.some((r) => r.kind === wish.amenityKind);
}

/**
 * Days during which a freshly-satisfied wish keeps boosting the person's
 * happiness. After this window expires, the wish stays on record (so the
 * player can see what they fulfilled) but stops contributing happiness.
 */
export const WISH_GLOW_DAYS = 14;
export const WISH_GLOW_TICKS = WISH_GLOW_DAYS * 1440;

/**
 * Happiness bonus while a wish is freshly satisfied. Tuned to be smaller
 * than commute (±25) and vibe (±12) but visible — about half of vibe-match.
 */
export const WISH_HAPPINESS_BONUS = 6;

/**
 * Compute the wish-driven happiness delta for a person at the given tick.
 * Returns 0 if no wish, wish unsatisfied, or glow expired.
 */
export function wishHappinessDelta(person: Person, tick: number): number {
  const w = person.wish;
  if (!w || w.satisfiedTick === null) return 0;
  if (tick - w.satisfiedTick > WISH_GLOW_TICKS) return 0;
  return WISH_HAPPINESS_BONUS;
}

/**
 * Human-readable label for a wish — used by the news ticker and the detail
 * panel. Centralised so the whole UI uses the same noun for each room.
 */
export function wishLabel(wish: Wish): string {
  return AMENITY_LABEL[wish.amenityKind] ?? wish.amenityKind;
}

const AMENITY_LABEL: Partial<Record<RoomKind, string>> = {
  cafe: "ein Café",
  library: "eine Bibliothek",
  gym: "ein Fitnessstudio",
  clinic: "eine Klinik",
  "rooftop-garden": "einen Dachgarten",
  "rooftop-bar": "eine Rooftop-Bar",
  "yoga-studio": "ein Yoga-Studio",
  "podcast-studio": "ein Podcast-Studio",
  "art-gallery": "eine Art-Galerie",
  coworking: "einen Coworking-Space",
  "data-center": "ein Datacenter",
  cinema: "ein Kino",
  "party-hall": "einen Ballroom",
  restaurant: "ein Restaurant",
  shop: "einen Shop",
  housekeeping: "Housekeeping",
  security: "Security",
};
