import type { RoomKind } from "@vibescraper/shared";

/**
 * Lit-window accent color per room kind (CSS hex). Mirrored from
 * `apps/web/src/pixi/room-renderer.ts` `WINDOW_COLOR` so the mobile
 * build-card carousel can theme each preview consistently with the
 * tower facade.
 */
export const ROOM_ACCENT: Record<RoomKind, string> = {
  lobby: "#ffd79a",
  office: "#cfe4ff",
  condo: "#ffbf85",
  hotel: "#ffd097",
  restaurant: "#ffb06a",
  shop: "#ffdfa0",
  housekeeping: "#c8e8e4",
  security: "#b8c0f0",
  cinema: "#ff8ac0",
  "party-hall": "#ffaae0",
  metro: "#7ad3ff",
  cathedral: "#ffe8a0",
  stairs: "#e8dac0",
  "elevator-shaft": "#ffd079",
  "rooftop-garden": "#9de6a8",
  coworking: "#bfa0ff",
  "data-center": "#6aa8ff",
  "ev-charger": "#9de6a8",
  warehouse: "#c4b078",
  gym: "#6ad8c4",
  cafe: "#ffb878",
  library: "#c8a878",
  clinic: "#b8e0d4",
  "rooftop-bar": "#ff8a8a",
  "yoga-studio": "#c4e0a8",
  "podcast-studio": "#a8a0e8",
  "art-gallery": "#ffe0a8",
  // Untergrund: warme bernsteinige Töne — kein Tageslicht, dafür Glühbirnen.
  parking: "#f0b878",        // warm sodium-lamp gelb
  storage: "#f5cf8a",        // industriell warm
  "boiler-room": "#ff8c50",  // tiefer Ofen-Glut
  workshop: "#ffc068",       // Funken/Glühlampe
  laundry: "#cce8ff",        // kühlere Leuchtstoffröhre
  speakeasy: "#ff7878",      // tiefes rotes Bar-Licht
  "wine-cellar": "#ffa050",  // warmes Kerzen-/Lagerlicht
};

/**
 * Body / floor color per room kind — the dark base under the accent. Most
 * rooms inherit a generic dark; only a few have bespoke wood / stone /
 * neon variants. Falls back to `#161a2c`.
 */
export const ROOM_BODY: Partial<Record<RoomKind, string>> = {
  lobby: "#1a1e30",
  "elevator-shaft": "#0a0e18",
  stairs: "#0d1220",
  cathedral: "#1a1530",
  "rooftop-garden": "#152018",
  "data-center": "#0a1422",
  cinema: "#14101e",
  "party-hall": "#1c1024",
  "rooftop-bar": "#1a1024",
  "yoga-studio": "#16221a",
  "podcast-studio": "#0c0c14",
  "art-gallery": "#1c1c20",
};


/**
 * German labels + categories + descriptions for every room kind. Shared
 * between the desktop BuildMenu and the mobile build sheet so the two
 * never drift apart.
 */
export const ROOM_DISPLAY: Record<RoomKind, { label: string; desc: string; category: string }> = {
  lobby: { label: "Lobby", desc: "Eingang, Basis des Towers", category: "Basis" },
  "elevator-shaft": { label: "Aufzug", desc: "Vertikaler Transport", category: "Transport" },
  stairs: { label: "Treppe", desc: "Günstig, langsam", category: "Transport" },
  office: { label: "Büro", desc: "Einnahme durch Miete", category: "Gewerbe" },
  condo: { label: "Condo", desc: "Wohnen auf Niveau", category: "Wohnen" },
  shop: { label: "Shop", desc: "Zieht Kundschaft", category: "Gewerbe" },
  restaurant: { label: "Restaurant", desc: "Gastronomie", category: "Gewerbe" },
  housekeeping: { label: "Housekeeping", desc: "Service", category: "Service" },
  security: { label: "Security", desc: "Sicherheit", category: "Service" },
  hotel: { label: "Hotel", desc: "Übernachtung", category: "Wohnen" },
  cinema: { label: "Kino", desc: "Entertainment, 5 Zellen × 2 Etagen", category: "Entertainment" },
  "party-hall": { label: "Ballroom", desc: "Grosse Events, 5 Zellen × 2 Etagen", category: "Entertainment" },
  metro: { label: "Metro", desc: "Station (oberirdisch), bringt Pendler", category: "Transport" },
  cathedral: { label: "Cathedral", desc: "Für den 5. Stern — und die Hochzeit", category: "Special" },
  "rooftop-garden": { label: "Rooftop-Garten", desc: "Grüne Oase, Eco-Charakter", category: "Amenities" },
  coworking: { label: "Coworking", desc: "Flexibles Arbeiten, Community", category: "Gewerbe" },
  "data-center": { label: "Datacenter", desc: "Server und Cooling", category: "Gewerbe" },
  "ev-charger": { label: "EV-Charger", desc: "Schnellladen für Autos", category: "Transport" },
  warehouse: { label: "Lager", desc: "Versorgt Shops und Gastronomie in der Nähe", category: "Service" },
  gym: { label: "Fitness", desc: "Hebt das Glück der Bewohner", category: "Amenities" },
  cafe: { label: "Café", desc: "Tagesgastro, beliebt bei Bewohnern", category: "Gewerbe" },
  library: { label: "Bibliothek", desc: "Kultur-Anker, leise, charmant", category: "Amenities" },
  clinic: { label: "Klinik", desc: "Medizinische Versorgung, Bewohner-Plus", category: "Service" },
  "rooftop-bar": { label: "Rooftop-Bar", desc: "Bar mit Aussicht — abends rappelvoll", category: "Entertainment" },
  "yoga-studio": { label: "Yoga-Studio", desc: "Sanfte Energie, ruhige Etagen", category: "Amenities" },
  "podcast-studio": { label: "Podcast-Studio", desc: "Schalldicht, Sponsor-tauglich", category: "Gewerbe" },
  "art-gallery": { label: "Art-Galerie", desc: "Vernissagen, Kuratoren, Cachet", category: "Amenities" },
  // Untergrund — alles `Untergrund`-Kategorie, damit das Build-Menü gruppiert.
  parking: { label: "Tiefgarage", desc: "Stellplätze, +Glück für Pendler", category: "Untergrund" },
  storage: { label: "Kellerlager", desc: "Versorgt Gewerbe im ganzen Tower", category: "Untergrund" },
  "boiler-room": { label: "Heizungsraum", desc: "−15 % Wartung im ganzen Tower (nur 1×)", category: "Untergrund" },
  workshop: { label: "Werkstatt", desc: "Wartet Tech-Räume", category: "Untergrund" },
  laundry: { label: "Wäscherei", desc: "Boostet Hotel & Wellness", category: "Untergrund" },
  speakeasy: { label: "Speakeasy", desc: "Geheime Bar — höchste Miete pro Zelle, nur abends", category: "Untergrund" },
  "wine-cellar": { label: "Weinkeller", desc: "Boostet Restaurants & Bars", category: "Untergrund" },
};

export const ROOM_ICON: Record<RoomKind, string> = {
  lobby: "🏛",
  office: "💼",
  condo: "🏠",
  hotel: "🏨",
  restaurant: "🍽",
  cafe: "☕",
  shop: "🛍",
  cinema: "🎬",
  "party-hall": "🎉",
  housekeeping: "🧺",
  security: "🛡",
  gym: "🏋",
  library: "📚",
  clinic: "🏥",
  "rooftop-garden": "🌿",
  coworking: "💻",
  "data-center": "🖥",
  "ev-charger": "⚡",
  warehouse: "📦",
  stairs: "🪜",
  "elevator-shaft": "🛗",
  metro: "🚇",
  cathedral: "⛪",
  "rooftop-bar": "🍸",
  "yoga-studio": "🪷",
  "podcast-studio": "🎙",
  "art-gallery": "🖼",
  // Untergrund
  parking: "🅿",
  storage: "📦",
  "boiler-room": "🔥",
  workshop: "🔧",
  laundry: "🧺",
  speakeasy: "🥃",
  "wine-cellar": "🍷",
};

export const ROOM_SHORT: Record<RoomKind, string> = {
  lobby: "Lobby",
  office: "Büro",
  condo: "Condo",
  hotel: "Hotel",
  restaurant: "Restaurant",
  shop: "Shop",
  housekeeping: "Housekeeping",
  security: "Security",
  cinema: "Kino",
  "party-hall": "Ballroom",
  metro: "Metro",
  cathedral: "Cathedral",
  stairs: "Treppe",
  "elevator-shaft": "Aufzug",
  "rooftop-garden": "Garten",
  coworking: "Coworking",
  "data-center": "Datacenter",
  "ev-charger": "EV-Charger",
  warehouse: "Lager",
  gym: "Fitness",
  cafe: "Café",
  library: "Bibliothek",
  clinic: "Klinik",
  "rooftop-bar": "Rooftop-Bar",
  "yoga-studio": "Yoga",
  "podcast-studio": "Podcast",
  "art-gallery": "Galerie",
  // Untergrund
  parking: "Tiefgarage",
  storage: "Kellerlager",
  "boiler-room": "Heizung",
  workshop: "Werkstatt",
  laundry: "Wäscherei",
  speakeasy: "Speakeasy",
  "wine-cellar": "Weinkeller",
};
