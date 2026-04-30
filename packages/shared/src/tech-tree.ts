import type { RoomKind } from "./rooms.js";

/**
 * Tech tree — the player's expressive progression layer.
 *
 * Quests and star milestones earn `techPoints`. Players spend points on
 * `TechNode`s organised into six themed branches. Nodes can:
 *   - unlock a `RoomKind` for building (replaces the old `minStars` gate
 *     for everything except the starter kit)
 *   - apply a passive multiplier (rent, maintenance, build cost)
 *   - apply a happiness bonus to a category or the whole tower
 *   - tweak meta-systems (pet-adoption rate, etc.)
 *
 * The tree is a DAG: a node has zero-or-more `prereqs` (other node ids).
 * A node is researchable iff all its prereqs are already researched and
 * the player has enough tech-points.
 *
 * Categories group rooms for "% rent on Hospitality"-style effects.
 */

export type TechBranch =
  | "commerce"
  | "residential"
  | "hospitality"
  | "tech"
  | "culture"
  | "operations"
  | "underground";

/**
 * Coarse categorization for tech-effect targeting. A room belongs to exactly
 * one category. "transport" is its own thing (elevators, metro) so it can be
 * boosted independently of "operations".
 */
export type RoomCategory =
  | "commerce"
  | "residential"
  | "hospitality"
  | "tech"
  | "culture"
  | "operations"
  | "transport"
  | "any";

export const ROOM_CATEGORY: Readonly<Record<RoomKind, RoomCategory>> = {
  lobby: "operations",
  office: "commerce",
  shop: "commerce",
  cafe: "commerce",
  warehouse: "commerce",
  condo: "residential",
  hotel: "hospitality",
  restaurant: "hospitality",
  "party-hall": "hospitality",
  coworking: "tech",
  "data-center": "tech",
  "ev-charger": "tech",
  cinema: "culture",
  cathedral: "culture",
  library: "culture",
  "rooftop-garden": "culture",
  gym: "culture",
  clinic: "operations",
  housekeeping: "operations",
  security: "operations",
  metro: "transport",
  stairs: "transport",
  "elevator-shaft": "transport",
  "rooftop-bar": "hospitality",
  "yoga-studio": "culture",
  "podcast-studio": "tech",
  "art-gallery": "culture",
  // Untergrund: Kategorisierung erfolgt nach dem stärksten Charakter, nicht
  // nach dem Stockwerk. Tech-Effekte ("alle Hospitality +X%") greifen so
  // konsistent — ein Speakeasy ist Hospitality, egal ob er auf Floor 5
  // wäre, eine Tiefgarage ist transport-relevant.
  parking: "transport",
  storage: "commerce",
  "boiler-room": "operations",
  workshop: "operations",
  laundry: "operations",
  speakeasy: "hospitality",
  "wine-cellar": "hospitality",
};

export type TechEffect =
  /** Adds `room` to the set of buildable rooms. */
  | { kind: "unlock-room"; room: RoomKind }
  /** Multiplies rent for the category. mul=1.10 means +10%. */
  | { kind: "rent-mul"; category: RoomCategory; mul: number }
  /** Multiplies maintenance for the category. mul=0.85 means -15%. */
  | { kind: "maint-mul"; category: RoomCategory; mul: number }
  /** Multiplies build cost for the category. mul=0.80 means -20%. */
  | { kind: "cost-mul"; category: RoomCategory; mul: number }
  /** Flat happiness bonus when person's room (home or work) is in `category`. */
  | { kind: "happiness-bonus"; category: RoomCategory; bonus: number }
  /** Flat happiness bonus tower-wide. */
  | { kind: "happiness-tower"; bonus: number }
  /** Multiplier on the deterministic pet-adoption rate. */
  | { kind: "pet-rate"; mul: number }
  /** Adds to the per-cab capacity (base 8 in `packages/shared/src/constants`). */
  | { kind: "cab-capacity-bonus"; bonus: number }
  /** Multiplies cab travel speed (1.20 = +20% faster between floors). */
  | { kind: "cab-speed-mul"; mul: number }
  /**
   * Adds an extra elevator cab in any contiguous shaft that reaches at
   * least `minChainLength` cells. Stacks: each "cab-extra" effect adds
   * one further cab if its threshold is met. Caller caps total cabs at
   * 4 for visual readability.
   */
  | { kind: "cab-extra"; minChainLength: number };

export interface TechNode {
  id: string;
  branch: TechBranch;
  /** Tier 1..6 — used for vertical layout and visual sorting. */
  tier: 1 | 2 | 3 | 4 | 5 | 6;
  title: string;
  blurb: string;
  /** Tech-point cost. Roots are 2-3, deep nodes 6-16. */
  cost: number;
  prereqs: string[];
  effects: TechEffect[];
  /** Optional emoji glyph for the node card. Falls back to a branch sigil. */
  icon?: string;
}

export const TECH_BRANCH_META: Readonly<Record<TechBranch, { label: string; color: string; blurb: string }>> = {
  commerce: {
    label: "Handel",
    color: "#f5c451",
    blurb: "Retail, Lager, Storefronts. Bringt direkte Mieteinnahmen.",
  },
  residential: {
    label: "Wohnen",
    color: "#e89a7c",
    blurb: "Komfort, Identität, Bewohner-Bindung.",
  },
  hospitality: {
    label: "Gastgewerbe",
    color: "#c587e8",
    blurb: "Hotels, Restaurants, Events. Wochenend-Stark.",
  },
  tech: {
    label: "Technologie",
    color: "#7cd8e8",
    blurb: "Smart-Building, Coworking, Datacenter, EV.",
  },
  culture: {
    label: "Kultur",
    color: "#9de6a8",
    blurb: "Bibliothek, Kino, Garten. Lifestyle und Vibe.",
  },
  operations: {
    label: "Betrieb",
    color: "#9ab1d6",
    blurb: "Service, Sicherheit, Transport. Hält den Tower am Laufen.",
  },
  underground: {
    label: "Untergrund",
    color: "#a07c5c",
    blurb: "Tiefgaragen, Werkstätten, Speakeasies. Eine eigene Welt unter dem Tower.",
  },
};

/**
 * Starter rooms — always available without a tech node. Picked so that the
 * three 1★ quests (3 offices, 2 condos, elevator-shaft column) remain solvable
 * from a fresh start without any research.
 */
export const STARTER_ROOM_KINDS: ReadonlySet<RoomKind> = new Set<RoomKind>([
  "lobby",
  "office",
  "condo",
  "stairs",
  "elevator-shaft",
]);

/**
 * The full tech graph. ~60 nodes across six branches and up to six tiers
 * each. Costs are tuned so:
 *   - A fresh tower with starting points (5) can grab one root node.
 *   - Mid-game (3★, ~5 quests done) the player has ~25-30 TP — enough to
 *     specialise in one branch and dabble in another.
 *   - Endgame (5★, all quests) yields ~60-80 TP — enough to fully clear
 *     two branches and partially complete the rest.
 *
 * Each node carries an emoji glyph rendered inside its card. The icons are
 * picked for legibility at small sizes (16px) and to telegraph what the
 * research thematically *does* before you read the title.
 */
export const TECH_NODES: readonly TechNode[] = [
  // ─────────────── COMMERCE — gold/retail ───────────────
  {
    id: "com-shop", branch: "commerce", tier: 1, icon: "🏪",
    title: "Storefront-Konzept",
    blurb: "Erschliesst klassischen Einzelhandel.",
    cost: 2, prereqs: [],
    effects: [{ kind: "unlock-room", room: "shop" }],
  },
  {
    id: "com-cafe", branch: "commerce", tier: 2, icon: "☕",
    title: "Quartiergastro",
    blurb: "Café um die Ecke. Frühstück, Lunch, Tagesgeschäft.",
    cost: 2, prereqs: ["com-shop"],
    effects: [{ kind: "unlock-room", room: "cafe" }],
  },
  {
    id: "com-warehouse", branch: "commerce", tier: 2, icon: "📦",
    title: "Lagerhaltung",
    blurb: "Lager unterstützen Shops und Restaurants logistisch.",
    cost: 3, prereqs: ["com-shop"],
    effects: [{ kind: "unlock-room", room: "warehouse" }],
  },
  {
    id: "com-popup", branch: "commerce", tier: 3, icon: "✨",
    title: "Pop-Up-Stores",
    blurb: "Kurzlebige Konzepte zünden FOMO: +10% Miete im Handel.",
    cost: 4, prereqs: ["com-cafe"],
    effects: [{ kind: "rent-mul", category: "commerce", mul: 1.10 }],
  },
  {
    id: "com-rent", branch: "commerce", tier: 3, icon: "💎",
    title: "Premium-Brand",
    blurb: "Vermarktung als Top-Adresse: +12% Miete im Handel.",
    cost: 5, prereqs: ["com-warehouse"],
    effects: [{ kind: "rent-mul", category: "commerce", mul: 1.12 }],
  },
  {
    id: "com-cost", branch: "commerce", tier: 4, icon: "🛒",
    title: "Großeinkauf",
    blurb: "Konzern-Konditionen: −15% Baukosten im Handel.",
    cost: 5, prereqs: ["com-rent"],
    effects: [{ kind: "cost-mul", category: "commerce", mul: 0.85 }],
  },
  {
    id: "com-vibe", branch: "commerce", tier: 4, icon: "🎀",
    title: "Brand-Loyalty",
    blurb: "Wiederkehrer und Fans: +6 Happiness im Handel.",
    cost: 4, prereqs: ["com-popup"],
    effects: [{ kind: "happiness-bonus", category: "commerce", bonus: 6 }],
  },
  {
    id: "com-luxury", branch: "commerce", tier: 5, icon: "👑",
    title: "Luxus-Quartier",
    blurb: "Exklusive Sortimente, hohe Marge: +18% Miete Handel.",
    cost: 8, prereqs: ["com-rent", "com-vibe"],
    effects: [{ kind: "rent-mul", category: "commerce", mul: 1.18 }],
  },
  {
    id: "com-mall", branch: "commerce", tier: 5, icon: "🏬",
    title: "Mall-Konzept",
    blurb: "Vertikale Mall — alles unter einem Dach: −15% Wartung Handel.",
    cost: 7, prereqs: ["com-cost"],
    effects: [{ kind: "maint-mul", category: "commerce", mul: 0.85 }],
  },
  {
    id: "com-empire", branch: "commerce", tier: 6, icon: "🏛️",
    title: "Konzern-Zentrale",
    blurb: "Hauptsitz im eigenen Tower: +25% Miete Handel und +4 Tower-Happiness.",
    cost: 14, prereqs: ["com-luxury", "com-mall"],
    effects: [
      { kind: "rent-mul", category: "commerce", mul: 1.25 },
      { kind: "happiness-tower", bonus: 4 },
    ],
  },

  // ─────────────── RESIDENTIAL — coral/community ───────────────
  {
    id: "res-comfy", branch: "residential", tier: 1, icon: "🛋️",
    title: "Wohnkomfort",
    blurb: "Bessere Schalldämmung, sanftes Licht: +6 Happiness Wohnen.",
    cost: 2, prereqs: [],
    effects: [{ kind: "happiness-bonus", category: "residential", bonus: 6 }],
  },
  {
    id: "res-pet", branch: "residential", tier: 2, icon: "🐾",
    title: "Haustier-freundlich",
    blurb: "Hundezone, Katzenklappen, Pet-Concierge: +50% Haustier-Quote.",
    cost: 3, prereqs: ["res-comfy"],
    effects: [{ kind: "pet-rate", mul: 1.5 }],
  },
  {
    id: "res-cost", branch: "residential", tier: 2, icon: "🧱",
    title: "Modulbauweise",
    blurb: "Vorgefertigte Einheiten: −20% Baukosten Wohnen.",
    cost: 4, prereqs: ["res-comfy"],
    effects: [{ kind: "cost-mul", category: "residential", mul: 0.8 }],
  },
  {
    id: "res-soundproof", branch: "residential", tier: 3, icon: "🎧",
    title: "Akustik-Optimierung",
    blurb: "Schwere Vorhänge, Decken-Diffusoren: +6 Happiness Wohnen.",
    cost: 4, prereqs: ["res-cost"],
    effects: [{ kind: "happiness-bonus", category: "residential", bonus: 6 }],
  },
  {
    id: "res-rent", branch: "residential", tier: 3, icon: "🏙️",
    title: "Premium-Adressen",
    blurb: "Concierge, Tiefgarage, Skyline-View: +15% Miete Wohnen.",
    cost: 5, prereqs: ["res-pet"],
    effects: [{ kind: "rent-mul", category: "residential", mul: 1.15 }],
  },
  {
    id: "res-balcony", branch: "residential", tier: 4, icon: "🌿",
    title: "Loggia & Balkone",
    blurb: "Outdoor-Erweiterung pro Wohnung: +12% Miete Wohnen.",
    cost: 6, prereqs: ["res-rent"],
    effects: [{ kind: "rent-mul", category: "residential", mul: 1.12 }],
  },
  {
    id: "res-community", branch: "residential", tier: 4, icon: "🤝",
    title: "Nachbarschaft",
    blurb: "Co-Living-Lounges, Quartiers-Slack: +5 Tower-Happiness.",
    cost: 5, prereqs: ["res-soundproof"],
    effects: [{ kind: "happiness-tower", bonus: 5 }],
  },
  {
    id: "res-luxury", branch: "residential", tier: 5, icon: "🛁",
    title: "Penthouse-Standard",
    blurb: "Wellness im Bad, Smart-Home: +18% Miete Wohnen.",
    cost: 9, prereqs: ["res-balcony"],
    effects: [{ kind: "rent-mul", category: "residential", mul: 1.18 }],
  },
  {
    id: "res-empire", branch: "residential", tier: 6, icon: "🏯",
    title: "Wohn-Imperium",
    blurb: "Skybridge-Suite-Welt: +25% Miete Wohnen, +8 Happiness Wohnen.",
    cost: 12, prereqs: ["res-luxury", "res-community"],
    effects: [
      { kind: "rent-mul", category: "residential", mul: 1.25 },
      { kind: "happiness-bonus", category: "residential", bonus: 8 },
    ],
  },

  // ─────────────── HOSPITALITY — purple/luxury ───────────────
  {
    id: "hos-rest", branch: "hospitality", tier: 1, icon: "🍽️",
    title: "Tafel & Service",
    blurb: "Erschliesst Restaurants. Fine Dining im Tower.",
    cost: 3, prereqs: [],
    effects: [{ kind: "unlock-room", room: "restaurant" }],
  },
  {
    id: "hos-hotel", branch: "hospitality", tier: 2, icon: "🛎️",
    title: "Boutique Hotel",
    blurb: "Übernachtungsbetrieb für Gäste und Reisende.",
    cost: 4, prereqs: ["hos-rest"],
    effects: [{ kind: "unlock-room", room: "hotel" }],
  },
  {
    id: "hos-vibe", branch: "hospitality", tier: 2, icon: "💞",
    title: "Stammgäste",
    blurb: "Loyale Wiederkehrer: +8 Happiness im Gastgewerbe.",
    cost: 4, prereqs: ["hos-rest"],
    effects: [{ kind: "happiness-bonus", category: "hospitality", bonus: 8 }],
  },
  {
    id: "hos-loyalty", branch: "hospitality", tier: 3, icon: "🎟️",
    title: "Loyalty-Programm",
    blurb: "Punktekarte, VIP-Lounge: +15% Miete Gastgewerbe.",
    cost: 5, prereqs: ["hos-hotel"],
    effects: [{ kind: "rent-mul", category: "hospitality", mul: 1.15 }],
  },
  {
    id: "hos-cost", branch: "hospitality", tier: 3, icon: "🧾",
    title: "Zentral-Procurement",
    blurb: "Single-Sourcing für Hotels und Restaurants: −15% Baukosten.",
    cost: 5, prereqs: ["hos-vibe"],
    effects: [{ kind: "cost-mul", category: "hospitality", mul: 0.85 }],
  },
  {
    id: "hos-michelin", branch: "hospitality", tier: 4, icon: "⭐",
    title: "Michelin-Adresse",
    blurb: "Stern-Küche bringt Reservierungen aus der ganzen Stadt: +12% Miete.",
    cost: 6, prereqs: ["hos-loyalty"],
    effects: [{ kind: "rent-mul", category: "hospitality", mul: 1.12 }],
  },
  {
    id: "hos-party", branch: "hospitality", tier: 4, icon: "🎉",
    title: "Eventhalle",
    blurb: "Erschliesst die Ballroom — Hochzeiten, Galas, Premieren.",
    cost: 7, prereqs: ["hos-hotel"],
    effects: [{ kind: "unlock-room", room: "party-hall" }],
  },
  {
    id: "hos-celeb", branch: "hospitality", tier: 5, icon: "📸",
    title: "Celebrity-Programm",
    blurb: "VIP-Concierge zieht Stars an: +12 Happiness Gastgewerbe.",
    cost: 8, prereqs: ["hos-party"],
    effects: [{ kind: "happiness-bonus", category: "hospitality", bonus: 12 }],
  },
  {
    id: "hos-skybar", branch: "hospitality", tier: 4, icon: "🍸",
    title: "Sky-Bar-Lizenz",
    blurb: "Erschliesst die Rooftop-Bar — sundown drinks mit Aussicht.",
    cost: 7, prereqs: ["hos-loyalty"],
    effects: [{ kind: "unlock-room", room: "rooftop-bar" }],
  },
  {
    id: "hos-spa", branch: "hospitality", tier: 5, icon: "💆",
    title: "Spa & Wellness",
    blurb: "Saunalandschaft, Yoga-Deck: +6 Tower-Happiness.",
    cost: 7, prereqs: ["hos-cost", "hos-loyalty"],
    effects: [{ kind: "happiness-tower", bonus: 6 }],
  },
  {
    id: "hos-empire", branch: "hospitality", tier: 6, icon: "🌃",
    title: "Hospitality-Imperium",
    blurb: "Globale Marke mit eigener Lounge-Etage: +25% Miete Gastgewerbe.",
    cost: 14, prereqs: ["hos-michelin", "hos-celeb"],
    effects: [
      { kind: "rent-mul", category: "hospitality", mul: 1.25 },
      { kind: "happiness-tower", bonus: 4 },
    ],
  },

  // ─────────────── TECH — cyan/innovation ───────────────
  {
    id: "tech-cowork", branch: "tech", tier: 1, icon: "💻",
    title: "Coworking-Welle",
    blurb: "Erschliesst flexible Arbeitsplätze.",
    cost: 3, prereqs: [],
    effects: [{ kind: "unlock-room", room: "coworking" }],
  },
  {
    id: "tech-ev", branch: "tech", tier: 2, icon: "🔌",
    title: "E-Mobility",
    blurb: "EV-Schnellladesäulen für Bewohner und Gäste.",
    cost: 3, prereqs: ["tech-cowork"],
    effects: [{ kind: "unlock-room", room: "ev-charger" }],
  },
  {
    id: "tech-elev", branch: "tech", tier: 2, icon: "🛗",
    title: "Hochleistungsaufzug",
    blurb: "Direktantrieb, Magnetschiene: −25% Aufzugskosten, +2 Plätze pro Kabine.",
    cost: 4, prereqs: ["tech-cowork"],
    effects: [
      { kind: "cost-mul", category: "transport", mul: 0.75 },
      { kind: "cab-capacity-bonus", bonus: 2 },
    ],
  },
  {
    id: "tech-fast-elev", branch: "tech", tier: 3, icon: "⚡",
    title: "Smart-Lift-Routing",
    blurb: "ML-Routing für Aufzug-Cluster: −20% Wartung Transport, +20% Kabinen-Geschwindigkeit.",
    cost: 5, prereqs: ["tech-elev"],
    effects: [
      { kind: "maint-mul", category: "transport", mul: 0.8 },
      { kind: "cab-speed-mul", mul: 1.2 },
    ],
  },
  {
    id: "tech-double-shaft", branch: "tech", tier: 4, icon: "🚪",
    title: "Doppelschacht",
    blurb: "Zweite Kabine in Schächten ab 4 Etagen — halbiert die Wartezeit am Berufsverkehr.",
    cost: 8, prereqs: ["tech-fast-elev"],
    effects: [{ kind: "cab-extra", minChainLength: 4 }],
  },
  {
    id: "tech-triple-shaft", branch: "tech", tier: 5, icon: "🏢",
    title: "Drei-Cab-Bündel",
    blurb: "Dritte Kabine in Schächten ab 8 Etagen — Stoßzeit im Hochhaus läuft flüssig.",
    cost: 12, prereqs: ["tech-double-shaft"],
    effects: [{ kind: "cab-extra", minChainLength: 8 }],
  },
  {
    id: "tech-quad-shaft", branch: "tech", tier: 6, icon: "🚄",
    title: "Express-Bündel",
    blurb: "Vierte Kabine in Schächten ab 14 Etagen, +2 Plätze, +10% Geschwindigkeit.",
    cost: 16, prereqs: ["tech-triple-shaft"],
    effects: [
      { kind: "cab-extra", minChainLength: 14 },
      { kind: "cab-capacity-bonus", bonus: 2 },
      { kind: "cab-speed-mul", mul: 1.1 },
    ],
  },
  {
    id: "tech-data", branch: "tech", tier: 3, icon: "🖥️",
    title: "Server-Farm",
    blurb: "Datacenter-Räume für Cloud-Workloads.",
    cost: 6, prereqs: ["tech-ev"],
    effects: [{ kind: "unlock-room", room: "data-center" }],
  },
  {
    id: "tech-iot", branch: "tech", tier: 4, icon: "📡",
    title: "IoT-Sensorik",
    blurb: "Tausende Sensoren für Gebäudezustand: −12% Wartung Tower-weit.",
    cost: 6, prereqs: ["tech-data"],
    effects: [{ kind: "maint-mul", category: "any", mul: 0.88 }],
  },
  {
    id: "tech-smart", branch: "tech", tier: 4, icon: "🤖",
    title: "Smart-Building",
    blurb: "KI-gesteuerte HVAC, prädiktive Wartung: −15% Wartung Tower-weit.",
    cost: 8, prereqs: ["tech-data", "tech-fast-elev"],
    effects: [{ kind: "maint-mul", category: "any", mul: 0.85 }],
  },
  {
    id: "tech-ai", branch: "tech", tier: 5, icon: "🧠",
    title: "AI-Companies",
    blurb: "Top-Tier-Tech-Tenants ziehen ein: +20% Miete Tech.",
    cost: 9, prereqs: ["tech-iot"],
    effects: [{ kind: "rent-mul", category: "tech", mul: 1.2 }],
  },
  {
    id: "tech-startup", branch: "tech", tier: 5, icon: "🚀",
    title: "Startup-Hub",
    blurb: "Inkubator-Räume, Demo-Days: +12 Happiness im Tech.",
    cost: 7, prereqs: ["tech-fast-elev"],
    effects: [{ kind: "happiness-bonus", category: "tech", bonus: 12 }],
  },
  {
    id: "tech-podcast", branch: "tech", tier: 3, icon: "🎙️",
    title: "Creator-Studio",
    blurb: "Erschliesst Podcast-Studios — schalldicht, Sponsor-tauglich.",
    cost: 4, prereqs: ["tech-cowork"],
    effects: [{ kind: "unlock-room", room: "podcast-studio" }],
  },
  {
    id: "tech-empire", branch: "tech", tier: 6, icon: "🛰️",
    title: "Tech-Imperium",
    blurb: "Eigenes Data-Backbone, Drohnen-Pads: +25% Miete Tech, −10% Wartung Tower.",
    cost: 14, prereqs: ["tech-ai", "tech-smart"],
    effects: [
      { kind: "rent-mul", category: "tech", mul: 1.25 },
      { kind: "maint-mul", category: "any", mul: 0.9 },
    ],
  },

  // ─────────────── CULTURE — sage/lifestyle ───────────────
  {
    id: "cul-garden", branch: "culture", tier: 1, icon: "🌱",
    title: "Dachbegrünung",
    blurb: "Erschliesst Rooftop-Gärten. Eco-Vibe auf höchster Etage.",
    cost: 2, prereqs: [],
    effects: [{ kind: "unlock-room", room: "rooftop-garden" }],
  },
  {
    id: "cul-gym", branch: "culture", tier: 2, icon: "🏋️",
    title: "Fitness-First",
    blurb: "Erschliesst die Fitness-Etage. Gesund auch bei Vollauslastung.",
    cost: 3, prereqs: ["cul-garden"],
    effects: [{ kind: "unlock-room", room: "gym" }],
  },
  {
    id: "cul-lib", branch: "culture", tier: 2, icon: "📚",
    title: "Bibliothek",
    blurb: "Erschliesst die Bibliothek — leise, charmant, klug.",
    cost: 4, prereqs: ["cul-garden"],
    effects: [{ kind: "unlock-room", room: "library" }],
  },
  {
    id: "cul-eco", branch: "culture", tier: 3, icon: "♻️",
    title: "Eco-Identität",
    blurb: "Tower bekommt grüne Cert: +5 Tower-Happiness.",
    cost: 5, prereqs: ["cul-garden"],
    effects: [{ kind: "happiness-tower", bonus: 5 }],
  },
  {
    id: "cul-fitness-pro", branch: "culture", tier: 3, icon: "🧘",
    title: "Wellness-Programm",
    blurb: "Yoga, Pilates, Meditation: +8 Happiness in Kultur.",
    cost: 4, prereqs: ["cul-gym"],
    effects: [{ kind: "happiness-bonus", category: "culture", bonus: 8 }],
  },
  {
    id: "cul-yoga", branch: "culture", tier: 2, icon: "🪷",
    title: "Yoga & Mindfulness",
    blurb: "Erschliesst Yoga-Studios — sanfte Energie, ruhige Etagen.",
    cost: 3, prereqs: ["cul-garden"],
    effects: [{ kind: "unlock-room", room: "yoga-studio" }],
  },
  {
    id: "cul-gallery", branch: "culture", tier: 4, icon: "🖼️",
    title: "Galerien-Quartier",
    blurb: "Erschliesst Art-Galleries — Vernissagen, Kuratoren, Cachet.",
    cost: 6, prereqs: ["cul-rent"],
    effects: [{ kind: "unlock-room", room: "art-gallery" }],
  },
  {
    id: "cul-rent", branch: "culture", tier: 3, icon: "🎨",
    title: "Kreativ-Miete",
    blurb: "Galerien, Studios, Creators-Spaces: +12% Miete Kultur.",
    cost: 5, prereqs: ["cul-lib"],
    effects: [{ kind: "rent-mul", category: "culture", mul: 1.12 }],
  },
  {
    id: "cul-cinema", branch: "culture", tier: 4, icon: "🎬",
    title: "Lichtspielhaus",
    blurb: "Erschliesst Kinos. Premieren, Popcorn, Patina.",
    cost: 7, prereqs: ["cul-gym", "cul-lib"],
    effects: [{ kind: "unlock-room", room: "cinema" }],
  },
  {
    id: "cul-festival", branch: "culture", tier: 4, icon: "🎪",
    title: "Festival-Kultur",
    blurb: "Saisonale Events, Open-Mics: +12 Happiness Kultur.",
    cost: 6, prereqs: ["cul-fitness-pro"],
    effects: [{ kind: "happiness-bonus", category: "culture", bonus: 12 }],
  },
  {
    id: "cul-art", branch: "culture", tier: 5, icon: "🖼️",
    title: "Kunst-Quartier",
    blurb: "Permanent-Sammlung im Tower: +18% Miete Kultur.",
    cost: 8, prereqs: ["cul-cinema", "cul-rent"],
    effects: [{ kind: "rent-mul", category: "culture", mul: 1.18 }],
  },
  {
    id: "cul-cathedral", branch: "culture", tier: 5, icon: "⛪",
    title: "Sakralarchitektur",
    blurb: "Erschliesst die Kathedrale. Endspiel, Hochzeit, Triumph.",
    cost: 10, prereqs: ["cul-cinema"],
    effects: [{ kind: "unlock-room", room: "cathedral" }],
  },
  {
    id: "cul-empire", branch: "culture", tier: 6, icon: "🌟",
    title: "Kultur-Triumph",
    blurb: "Tower wird Wahrzeichen: +20% Miete Kultur, +6 Tower-Happiness.",
    cost: 16, prereqs: ["cul-art", "cul-cathedral"],
    effects: [
      { kind: "rent-mul", category: "culture", mul: 1.2 },
      { kind: "happiness-tower", bonus: 6 },
    ],
  },

  // ─────────────── OPERATIONS — steel-blue/backbone ───────────────
  {
    id: "ops-house", branch: "operations", tier: 1, icon: "🧹",
    title: "Housekeeping-Crew",
    blurb: "Erschliesst Housekeeping. Sauberkeit hält Mieten stabil.",
    cost: 2, prereqs: [],
    effects: [{ kind: "unlock-room", room: "housekeeping" }],
  },
  {
    id: "ops-sec", branch: "operations", tier: 2, icon: "🛡️",
    title: "Security-Team",
    blurb: "Erschliesst Security. Lobby-Wache, Streifengänge.",
    cost: 3, prereqs: ["ops-house"],
    effects: [{ kind: "unlock-room", room: "security" }],
  },
  {
    id: "ops-clinic", branch: "operations", tier: 3, icon: "🩺",
    title: "Hauseigene Klinik",
    blurb: "Erschliesst die Klinik. Medizinische Versorgung im Haus.",
    cost: 4, prereqs: ["ops-sec"],
    effects: [{ kind: "unlock-room", room: "clinic" }],
  },
  {
    id: "ops-maint", branch: "operations", tier: 3, icon: "🔧",
    title: "Wartungsoptimierung",
    blurb: "Schicht-Pläne, Sammelbestellungen: −15% Wartung Tower-weit.",
    cost: 5, prereqs: ["ops-sec"],
    effects: [{ kind: "maint-mul", category: "any", mul: 0.85 }],
  },
  {
    id: "ops-shift", branch: "operations", tier: 4, icon: "📋",
    title: "Shift-Excellence",
    blurb: "Premium-Schichtmodell, Cross-Training: −10% Wartung Tower-weit.",
    cost: 5, prereqs: ["ops-maint"],
    effects: [{ kind: "maint-mul", category: "any", mul: 0.9 }],
  },
  {
    id: "ops-emergency", branch: "operations", tier: 4, icon: "🚑",
    title: "Notfall-Protokoll",
    blurb: "Defibrillatoren, Notfall-Kommando: +6 Happiness Operations.",
    cost: 6, prereqs: ["ops-clinic"],
    effects: [{ kind: "happiness-bonus", category: "operations", bonus: 6 }],
  },
  {
    id: "ops-metro", branch: "operations", tier: 4, icon: "🚇",
    title: "Metro-Anschluss",
    blurb: "Erschliesst die Metro-Station. U-Bahn unter dem Tower.",
    cost: 8, prereqs: ["ops-sec"],
    effects: [{ kind: "unlock-room", room: "metro" }],
  },
  {
    id: "ops-vip", branch: "operations", tier: 5, icon: "🎩",
    title: "Concierge-Excellence",
    blurb: "24/7 Concierge, VIP-Service: +5 Tower-Happiness.",
    cost: 7, prereqs: ["ops-shift"],
    effects: [{ kind: "happiness-tower", bonus: 5 }],
  },
  {
    id: "ops-master", branch: "operations", tier: 6, icon: "🏗️",
    title: "Operations-Mastery",
    blurb: "Vollständig automatisierter Tower-Betrieb: −20% Wartung, +6 Tower-Happiness.",
    cost: 12, prereqs: ["ops-shift", "ops-emergency"],
    effects: [
      { kind: "maint-mul", category: "any", mul: 0.8 },
      { kind: "happiness-tower", bonus: 6 },
    ],
  },

  // ─────────────── UNTERGRUND — bronze/copper, eine eigene Welt ───────────────
  {
    id: "und-foundation", branch: "underground", tier: 1, icon: "⛏️",
    title: "Tiefbau-Lizenz",
    blurb: "Erschliesst den Untergrund: Tiefgarage und Lager-Untergrund werden baubar.",
    cost: 2, prereqs: [],
    effects: [
      { kind: "unlock-room", room: "parking" },
      { kind: "unlock-room", room: "storage" },
    ],
  },
  {
    id: "und-cellar", branch: "underground", tier: 2, icon: "🍷",
    title: "Weinkeller",
    blurb: "Kühle Gewölbe, edle Tropfen — boostet Restaurants & Bars tower-weit.",
    cost: 3, prereqs: ["und-foundation"],
    effects: [{ kind: "unlock-room", room: "wine-cellar" }],
  },
  {
    id: "und-boiler", branch: "underground", tier: 2, icon: "🔥",
    title: "Heizungsraum",
    blurb: "Zentralheizung mit Boiler — −15% Wartung tower-weit (Singleton, Untergrund-only).",
    cost: 4, prereqs: ["und-foundation"],
    effects: [{ kind: "unlock-room", room: "boiler-room" }],
  },
  {
    id: "und-laundry", branch: "underground", tier: 3, icon: "🧺",
    title: "Hauswäscherei",
    blurb: "Zentrale Wäscherei — versorgt Hotel, Yoga & Gym mit frischer Wäsche.",
    cost: 4, prereqs: ["und-foundation"],
    effects: [{ kind: "unlock-room", room: "laundry" }],
  },
  {
    id: "und-workshop", branch: "underground", tier: 3, icon: "🔧",
    title: "Werkstatt",
    blurb: "Wartungstechnik im Haus — Datacenter, Charger & Aufzüge laufen runder.",
    cost: 5, prereqs: ["und-boiler"],
    effects: [{ kind: "unlock-room", room: "workshop" }],
  },
  {
    id: "und-speakeasy", branch: "underground", tier: 4, icon: "🍸",
    title: "Speakeasy",
    blurb: "Geheime Bar, Prohibition-Vibe. Höchste Mieten im Spiel — und +6% Hospitality.",
    cost: 6, prereqs: ["und-cellar"],
    effects: [
      { kind: "unlock-room", room: "speakeasy" },
      { kind: "rent-mul", category: "hospitality", mul: 1.06 },
    ],
  },
  {
    id: "und-deeper", branch: "underground", tier: 4, icon: "🛗",
    title: "Tieferer Aushub",
    blurb: "Effizientere Aushubtechnik: −15% Baukosten für ALLE Untergrund-Räume.",
    cost: 6, prereqs: ["und-workshop", "und-laundry"],
    effects: [
      // Baukosten-Mul wird über die Untergrund-Räume (alle Kategorien gemischt)
      // gestreut. Wir wenden hier nicht costMul auf "any" an, weil das auch
      // oberirdisch wirken würde — stattdessen targetiert auf die zwei
      // Hauptkategorien der Untergrund-Räume: operations + transport.
      { kind: "cost-mul", category: "operations", mul: 0.85 },
      { kind: "cost-mul", category: "transport", mul: 0.85 },
    ],
  },
  {
    id: "und-master", branch: "underground", tier: 5, icon: "🏛️",
    title: "Untergrund-Imperium",
    blurb: "Der Untergrund wird zum Magneten: +12% Hospitality-Miete, +5 Tower-Happiness.",
    cost: 12, prereqs: ["und-speakeasy", "und-deeper"],
    effects: [
      { kind: "rent-mul", category: "hospitality", mul: 1.12 },
      { kind: "happiness-tower", bonus: 5 },
    ],
  },
];

const TECH_BY_ID = new Map<string, TechNode>(TECH_NODES.map((n) => [n.id, n]));

export function getTechNode(id: string): TechNode | null {
  return TECH_BY_ID.get(id) ?? null;
}

export interface TechModifiers {
  /** Category → multiplier; 1.0 if not present. */
  rentMul: Map<RoomCategory, number>;
  maintMul: Map<RoomCategory, number>;
  costMul: Map<RoomCategory, number>;
  happinessBonus: Map<RoomCategory, number>;
  happinessTower: number;
  petRateMul: number;
  unlockedRooms: Set<RoomKind>;
  /** Sum of `cab-capacity-bonus` effects — added to the base cab capacity. */
  cabCapacityBonus: number;
  /** Product of `cab-speed-mul` effects — multiplies base cab travel speed. */
  cabSpeedMul: number;
  /**
   * Min-chain-length thresholds from each `cab-extra` effect researched.
   * Each entry adds one extra cab to any shaft that reaches that length.
   * E.g. `[6, 12]` means: shafts ≥ 6 cells get a 2nd cab; shafts ≥ 12
   * get a 3rd cab too. Order doesn't matter — `cabsForChain` walks the
   * whole array.
   */
  cabExtras: number[];
}

export function emptyTechModifiers(): TechModifiers {
  return {
    rentMul: new Map(),
    maintMul: new Map(),
    costMul: new Map(),
    happinessBonus: new Map(),
    happinessTower: 0,
    petRateMul: 1,
    unlockedRooms: new Set(),
    cabCapacityBonus: 0,
    cabSpeedMul: 1,
    cabExtras: [],
  };
}

/**
 * Reduce a list of researched node IDs into aggregated modifiers. Multiple
 * multipliers on the same category compose multiplicatively (so two "+10%"
 * nodes give 1.21×, not 1.20×).
 */
export function computeTechModifiers(unlockedNodes: readonly string[]): TechModifiers {
  const mods = emptyTechModifiers();
  for (const id of unlockedNodes) {
    const node = TECH_BY_ID.get(id);
    if (!node) continue;
    for (const e of node.effects) {
      switch (e.kind) {
        case "unlock-room":
          mods.unlockedRooms.add(e.room);
          break;
        case "rent-mul":
          mods.rentMul.set(e.category, (mods.rentMul.get(e.category) ?? 1) * e.mul);
          break;
        case "maint-mul":
          mods.maintMul.set(e.category, (mods.maintMul.get(e.category) ?? 1) * e.mul);
          break;
        case "cost-mul":
          mods.costMul.set(e.category, (mods.costMul.get(e.category) ?? 1) * e.mul);
          break;
        case "happiness-bonus":
          mods.happinessBonus.set(
            e.category,
            (mods.happinessBonus.get(e.category) ?? 0) + e.bonus,
          );
          break;
        case "happiness-tower":
          mods.happinessTower += e.bonus;
          break;
        case "pet-rate":
          mods.petRateMul *= e.mul;
          break;
        case "cab-capacity-bonus":
          mods.cabCapacityBonus += e.bonus;
          break;
        case "cab-speed-mul":
          mods.cabSpeedMul *= e.mul;
          break;
        case "cab-extra":
          mods.cabExtras.push(e.minChainLength);
          break;
      }
    }
  }
  return mods;
}

/**
 * Number of cabs to install in a single contiguous elevator-shaft chain.
 * Always at least 1 (the base cab); each researched `cab-extra` whose
 * `minChainLength` is met adds another. Capped at 4 because the cab
 * renderer side-by-sides them in a 32-pixel cell — beyond 4 each cab
 * would be < 6px wide and unreadable.
 */
export function cabsForChain(chainLength: number, mods: TechModifiers): number {
  let count = 1;
  for (const min of mods.cabExtras) {
    if (chainLength >= min) count++;
  }
  return Math.min(count, 4);
}

/**
 * Effective passengers-per-cab capacity given the player's tech.
 * Imported by RoomDetail (display) and person-sim (gameplay) — kept here
 * so both stay in sync.
 */
export function effectiveCabCapacity(baseCapacity: number, mods: TechModifiers): number {
  return baseCapacity + mods.cabCapacityBonus;
}

/** Effective cab travel speed multiplier (1.0 = base, 1.32 with full tech). */
export function effectiveCabSpeedMul(mods: TechModifiers): number {
  return mods.cabSpeedMul;
}

/** "Any" multipliers stack on top of the per-category ones. */
function categoryMul(map: Map<RoomCategory, number>, cat: RoomCategory): number {
  return (map.get(cat) ?? 1) * (map.get("any") ?? 1);
}

function categoryAdd(map: Map<RoomCategory, number>, cat: RoomCategory): number {
  return (map.get(cat) ?? 0) + (map.get("any") ?? 0);
}

export function rentMulFor(mods: TechModifiers, kind: RoomKind): number {
  return categoryMul(mods.rentMul, ROOM_CATEGORY[kind]);
}

export function maintMulFor(mods: TechModifiers, kind: RoomKind): number {
  return categoryMul(mods.maintMul, ROOM_CATEGORY[kind]);
}

export function costMulFor(mods: TechModifiers, kind: RoomKind): number {
  return categoryMul(mods.costMul, ROOM_CATEGORY[kind]);
}

export function happinessBonusFor(mods: TechModifiers, kind: RoomKind): number {
  return categoryAdd(mods.happinessBonus, ROOM_CATEGORY[kind]) + mods.happinessTower;
}

/**
 * Is this room kind buildable given the current research state? Starter
 * rooms are always available; everything else needs an unlock node.
 */
export function isRoomUnlocked(unlockedNodes: readonly string[], kind: RoomKind): boolean {
  if (STARTER_ROOM_KINDS.has(kind)) return true;
  const mods = computeTechModifiers(unlockedNodes);
  return mods.unlockedRooms.has(kind);
}

export type TechResearchError =
  | "unknown-node"
  | "already-researched"
  | "missing-prereq"
  | "insufficient-points";

export interface TechResearchResult {
  ok: boolean;
  error?: TechResearchError;
  newUnlocked?: string[];
  newPoints?: number;
}

/**
 * Pure, immutable research op. Caller passes current state pieces; receives
 * either ok+new arrays or an error code. The store applies the result.
 */
export function researchNode(
  nodeId: string,
  unlockedNodes: readonly string[],
  techPoints: number,
): TechResearchResult {
  const node = TECH_BY_ID.get(nodeId);
  if (!node) return { ok: false, error: "unknown-node" };
  if (unlockedNodes.includes(nodeId)) return { ok: false, error: "already-researched" };
  for (const p of node.prereqs) {
    if (!unlockedNodes.includes(p)) return { ok: false, error: "missing-prereq" };
  }
  if (techPoints < node.cost) return { ok: false, error: "insufficient-points" };
  return {
    ok: true,
    newUnlocked: [...unlockedNodes, nodeId],
    newPoints: techPoints - node.cost,
  };
}

/**
 * Tech-point reward awarded when a quest of given cash reward is completed.
 * Bands are coarse so the rule is legible: small quests pay 1 TP, medium 2,
 * large 3, huge 4. (Briefly bumped to 2/3/4/6 in 2026-04 to fight perceived
 * TP scarcity — turned out to be too generous; reverted to original bands.
 * The new ladder-quests added in that same pass stayed, so the player still
 * has more "next TP" goals than before, just at the original per-quest rate.)
 */
export function questTechReward(cashReward: number): number {
  if (cashReward >= 400_000) return 4;
  if (cashReward >= 250_000) return 3;
  if (cashReward >= 150_000) return 2;
  return 1;
}

/**
 * Tech-point reward when achieving a new star tier. Bigger jumps for later
 * stars so the player keeps getting fresh research budget.
 */
export function starTechReward(stars: number): number {
  return Math.max(0, (stars - 1) * 4);
}

/** Initial tech-point budget so a fresh tower can grab one root node. */
export const STARTING_TECH_POINTS = 5;
