import type { PlacedRoom } from "./game-state.js";
import type { RoomKind } from "./rooms.js";
import { ROOM_SPECS } from "./rooms.js";

/**
 * Adjacency-driven synergies — placing certain room kinds near each other
 * grants bonuses (or sometimes penalties). This is the layout-strategy
 * lever: it should always be tempting to redesign your floor plan.
 *
 * Range semantics:
 *  - `withinFloors`: |a.floor - b.floor| <= N (0 = same floor only)
 *  - `withinCells`: gap between rooms ≤ N cells. A "gap" is the number of
 *    empty cells between rooms on the same floor. 0 = directly adjacent.
 *  - Use `withinFloors: 99` / `withinCells: 99` for "anywhere in the tower".
 *
 * Rules are grouped into thematic *chains* so the UI can present them as
 * coherent strategies ("Tech-Campus", "Hospitality-Cluster", …) rather than
 * a wall of unrelated bonuses.
 */
export type SynergyChain =
  | "logistics"
  | "tech"
  | "hospitality"
  | "entertainment"
  | "transport"
  | "wellness"
  | "service"
  | "noise"
  | "underground";

export interface SynergyChainMeta {
  label: string;
  color: string;
  /** Short tagline for tooltips. */
  blurb: string;
}

export const CHAIN_META: Record<SynergyChain, SynergyChainMeta> = {
  logistics: {
    label: "Logistik",
    color: "#f5c451",
    blurb: "Lager versorgt Gewerbe in der Nähe",
  },
  tech: {
    label: "Tech-Campus",
    color: "#7ad6f5",
    blurb: "Büros, Coworking, Daten und Kaffee als Cluster",
  },
  hospitality: {
    label: "Hospitality",
    color: "#f5a07a",
    blurb: "Hotel + Service-Räume + Gastro = volle Buchung",
  },
  entertainment: {
    label: "Entertainment",
    color: "#d56af5",
    blurb: "Kino, Ballroom, Restaurant = Abendprogramm",
  },
  transport: {
    label: "Transport",
    color: "#9de6a8",
    blurb: "Metro hebt Gewerbe und Hotel im ganzen Tower",
  },
  wellness: {
    label: "Wellness",
    color: "#a0e8c5",
    blurb: "Wohnen + Grün, Sport, Kultur = Zufriedenheit",
  },
  service: {
    label: "Service",
    color: "#cfd1da",
    blurb: "Sicherheit, Putzdienst, Ladeinfrastruktur",
  },
  noise: {
    label: "Lärm & Konkurrenz",
    color: "#e8615a",
    blurb: "Schlechte Nachbarn drücken Miete & Stimmung",
  },
  underground: {
    label: "Untergrund-Logistik",
    color: "#a07c5c",
    blurb: "Versorgung & Service aus dem Tiefgeschoss",
  },
};

export interface SynergyRule {
  beneficiary: RoomKind;
  source: RoomKind;
  withinFloors: number;
  withinCells: number;
  rentMul: number;
  happinessBonus?: number;
  chain: SynergyChain;
  label: string;
  tip: string;
}

export const SYNERGY_RULES: SynergyRule[] = [
  // ─────────────────── Logistik-Kette ───────────────────
  {
    chain: "logistics",
    beneficiary: "shop",
    source: "warehouse",
    withinFloors: 1,
    withinCells: 4,
    rentMul: 1.25,
    label: "Lager versorgt Shop",
    tip: "Lager in der Nähe: +25 % Umsatz",
  },
  {
    chain: "logistics",
    beneficiary: "restaurant",
    source: "warehouse",
    withinFloors: 1,
    withinCells: 4,
    rentMul: 1.20,
    label: "Frische Zutaten",
    tip: "Lager nebenan: +20 % Umsatz",
  },
  {
    chain: "logistics",
    beneficiary: "cafe",
    source: "warehouse",
    withinFloors: 1,
    withinCells: 4,
    rentMul: 1.15,
    label: "Lager liefert Bohnen",
    tip: "Lager in Reichweite: +15 %",
  },
  {
    chain: "logistics",
    beneficiary: "clinic",
    source: "warehouse",
    withinFloors: 2,
    withinCells: 6,
    rentMul: 1.10,
    label: "Medizin-Lieferung",
    tip: "Lager versorgt Klinik: +10 %",
  },

  // ─────────────────── Tech-Campus ───────────────────
  {
    chain: "tech",
    beneficiary: "office",
    source: "coworking",
    withinFloors: 1,
    withinCells: 5,
    rentMul: 1.15,
    label: "Coworking-Spillover",
    tip: "Coworking inspiriert Büros: +15 %",
  },
  {
    chain: "tech",
    beneficiary: "office",
    source: "data-center",
    withinFloors: 2,
    withinCells: 8,
    rentMul: 1.12,
    label: "Schneller Datenzugriff",
    tip: "Datacenter: +12 % Produktivität",
  },
  {
    chain: "tech",
    beneficiary: "office",
    source: "cafe",
    withinFloors: 0,
    withinCells: 6,
    rentMul: 1.10,
    label: "Café-Pause",
    tip: "Café im Stockwerk: +10 %",
  },
  {
    chain: "tech",
    beneficiary: "office",
    source: "library",
    withinFloors: 2,
    withinCells: 8,
    rentMul: 1.08,
    label: "Forschungs-Material",
    tip: "Bibliothek nebenan: +8 %",
  },
  {
    chain: "tech",
    beneficiary: "coworking",
    source: "cafe",
    withinFloors: 0,
    withinCells: 4,
    rentMul: 1.18,
    label: "Café im Coworking",
    tip: "Café gleiche Etage: +18 %",
  },
  {
    chain: "tech",
    beneficiary: "coworking",
    source: "data-center",
    withinFloors: 2,
    withinCells: 8,
    rentMul: 1.10,
    label: "Schnelle Server",
    tip: "Datacenter in der Nähe: +10 %",
  },
  {
    chain: "tech",
    beneficiary: "coworking",
    source: "library",
    withinFloors: 2,
    withinCells: 8,
    rentMul: 1.06,
    label: "Ruhige Recherche",
    tip: "Bibliothek nebenan: +6 %",
  },

  // ─────────────────── Hospitality-Cluster ───────────────────
  {
    chain: "hospitality",
    beneficiary: "hotel",
    source: "restaurant",
    withinFloors: 2,
    withinCells: 8,
    rentMul: 1.20,
    label: "Restaurant für Gäste",
    tip: "Restaurant in Reichweite: +20 %",
  },
  {
    chain: "hospitality",
    beneficiary: "hotel",
    source: "gym",
    withinFloors: 4,
    withinCells: 99,
    rentMul: 1.10,
    label: "Hotel-Fitness",
    tip: "Fitness im Tower: +10 %",
  },
  {
    chain: "hospitality",
    beneficiary: "hotel",
    source: "cafe",
    withinFloors: 2,
    withinCells: 6,
    rentMul: 1.08,
    label: "Frühstücks-Café",
    tip: "Café in Reichweite: +8 %",
  },
  {
    chain: "hospitality",
    beneficiary: "hotel",
    source: "housekeeping",
    withinFloors: 2,
    withinCells: 8,
    rentMul: 1.10,
    label: "Sauberer Service",
    tip: "Housekeeping nahe: +10 %",
  },
  {
    chain: "hospitality",
    beneficiary: "hotel",
    source: "cathedral",
    withinFloors: 99,
    withinCells: 99,
    rentMul: 1.06,
    label: "Hochzeits-Buchungen",
    tip: "Cathedral im Tower: +6 %",
  },
  {
    chain: "hospitality",
    beneficiary: "cinema",
    source: "restaurant",
    withinFloors: 2,
    withinCells: 8,
    rentMul: 1.15,
    label: "Pre-Show Dinner",
    tip: "Restaurant nahe: +15 %",
  },

  // ─────────────────── Entertainment ───────────────────
  {
    chain: "entertainment",
    beneficiary: "cinema",
    source: "cafe",
    withinFloors: 2,
    withinCells: 8,
    rentMul: 1.08,
    label: "Late-Night Café",
    tip: "Café in Reichweite: +8 %",
  },
  {
    chain: "entertainment",
    beneficiary: "cinema",
    source: "shop",
    withinFloors: 1,
    withinCells: 6,
    rentMul: 1.06,
    label: "Snacks vor dem Film",
    tip: "Shop in Reichweite: +6 %",
  },
  {
    chain: "entertainment",
    beneficiary: "party-hall",
    source: "restaurant",
    withinFloors: 2,
    withinCells: 8,
    rentMul: 1.20,
    label: "Catering-Synergie",
    tip: "Restaurant nahe: +20 %",
  },
  {
    chain: "entertainment",
    beneficiary: "party-hall",
    source: "shop",
    withinFloors: 2,
    withinCells: 8,
    rentMul: 1.10,
    label: "Geschenk-Boutiquen",
    tip: "Shop in Reichweite: +10 %",
  },
  {
    chain: "entertainment",
    beneficiary: "party-hall",
    source: "hotel",
    withinFloors: 4,
    withinCells: 99,
    rentMul: 1.08,
    label: "Übernachtungs-Gäste",
    tip: "Hotel im Tower: +8 %",
  },

  // ─────────────────── Transport-Boost ───────────────────
  {
    chain: "transport",
    beneficiary: "hotel",
    source: "metro",
    withinFloors: 99,
    withinCells: 99,
    rentMul: 1.12,
    label: "Metro-Anschluss",
    tip: "Metro im Tower: +12 %",
  },
  {
    chain: "transport",
    beneficiary: "shop",
    source: "metro",
    withinFloors: 99,
    withinCells: 99,
    rentMul: 1.10,
    label: "Laufkundschaft",
    tip: "Metro im Tower: +10 %",
  },
  {
    chain: "transport",
    beneficiary: "restaurant",
    source: "metro",
    withinFloors: 99,
    withinCells: 99,
    rentMul: 1.08,
    label: "Pendler-Lunch",
    tip: "Metro im Tower: +8 %",
  },
  {
    chain: "transport",
    beneficiary: "office",
    source: "metro",
    withinFloors: 99,
    withinCells: 99,
    rentMul: 1.06,
    label: "Pendler-Anschluss",
    tip: "Metro im Tower: +6 %",
  },
  {
    chain: "transport",
    beneficiary: "party-hall",
    source: "metro",
    withinFloors: 99,
    withinCells: 99,
    rentMul: 1.10,
    label: "Easy Access",
    tip: "Metro im Tower: +10 %",
  },

  // ─────────────────── Wellness für Bewohner ───────────────────
  {
    chain: "wellness",
    beneficiary: "condo",
    source: "rooftop-garden",
    withinFloors: 3,
    withinCells: 99,
    rentMul: 1.05,
    happinessBonus: 6,
    label: "Grün-Blick",
    tip: "Garten in Reichweite: +6 Glück, +5 %",
  },
  {
    chain: "wellness",
    beneficiary: "condo",
    source: "gym",
    withinFloors: 4,
    withinCells: 99,
    rentMul: 1.04,
    happinessBonus: 4,
    label: "Fitness im Haus",
    tip: "Fitness in Reichweite: +4 Glück",
  },
  {
    chain: "wellness",
    beneficiary: "condo",
    source: "clinic",
    withinFloors: 4,
    withinCells: 99,
    rentMul: 1.06,
    happinessBonus: 5,
    label: "Arzt griffbereit",
    tip: "Klinik in Reichweite: +5 Glück, +6 %",
  },
  {
    chain: "wellness",
    beneficiary: "condo",
    source: "library",
    withinFloors: 3,
    withinCells: 99,
    rentMul: 1.04,
    happinessBonus: 3,
    label: "Bibliothek nebenan",
    tip: "Bibliothek nahe: +3 Glück",
  },
  {
    chain: "wellness",
    beneficiary: "condo",
    source: "cafe",
    withinFloors: 2,
    withinCells: 6,
    rentMul: 1.05,
    happinessBonus: 3,
    label: "Café um die Ecke",
    tip: "Café-Nachbar: +3 Glück, +5 %",
  },
  {
    chain: "wellness",
    beneficiary: "condo",
    source: "cathedral",
    withinFloors: 5,
    withinCells: 99,
    rentMul: 1.08,
    happinessBonus: 4,
    label: "Sakraler Frieden",
    tip: "Cathedral im Tower: +4 Glück, +8 %",
  },

  // ─────────────────── Service ───────────────────
  {
    chain: "service",
    beneficiary: "condo",
    source: "security",
    withinFloors: 4,
    withinCells: 99,
    rentMul: 1.04,
    happinessBonus: 3,
    label: "Sicheres Wohnen",
    tip: "Security im Tower: +3 Glück, +4 %",
  },
  {
    chain: "service",
    beneficiary: "shop",
    source: "security",
    withinFloors: 2,
    withinCells: 99,
    rentMul: 1.05,
    label: "Diebstahlschutz",
    tip: "Security in Reichweite: +5 %",
  },
  {
    chain: "service",
    beneficiary: "hotel",
    source: "security",
    withinFloors: 4,
    withinCells: 99,
    rentMul: 1.05,
    label: "Sicheres Hotel",
    tip: "Security im Tower: +5 %",
  },
  {
    chain: "service",
    beneficiary: "office",
    source: "ev-charger",
    withinFloors: 4,
    withinCells: 99,
    rentMul: 1.04,
    label: "Pendler-Komfort",
    tip: "EV-Charger im Tower: +4 %",
  },
  {
    chain: "service",
    beneficiary: "condo",
    source: "ev-charger",
    withinFloors: 4,
    withinCells: 99,
    rentMul: 1.04,
    happinessBonus: 2,
    label: "EV-Komfort",
    tip: "EV-Charger im Tower: +2 Glück, +4 %",
  },
  {
    chain: "service",
    beneficiary: "data-center",
    source: "ev-charger",
    withinFloors: 4,
    withinCells: 99,
    rentMul: 1.05,
    label: "Saubere Energie",
    tip: "EV-Charger im Tower: +5 %",
  },

  // ─────────────────── Anti-Synergien (Lärm/Konkurrenz) ───────────────────
  {
    chain: "noise",
    beneficiary: "condo",
    source: "warehouse",
    withinFloors: 1,
    withinCells: 4,
    rentMul: 0.92,
    happinessBonus: -5,
    label: "Lieferlärm vom Lager",
    tip: "Lager nebenan: −8 % Miete, −5 Glück",
  },
  {
    chain: "noise",
    beneficiary: "hotel",
    source: "warehouse",
    withinFloors: 1,
    withinCells: 4,
    rentMul: 0.90,
    label: "Lieferverkehr stört Gäste",
    tip: "Lager nebenan: −10 %",
  },
  {
    chain: "noise",
    beneficiary: "condo",
    source: "party-hall",
    withinFloors: 2,
    withinCells: 99,
    rentMul: 0.94,
    happinessBonus: -4,
    label: "Partylärm",
    tip: "Ballroom nahe: −6 % Miete, −4 Glück",
  },
  {
    chain: "noise",
    beneficiary: "condo",
    source: "cinema",
    withinFloors: 1,
    withinCells: 6,
    rentMul: 0.96,
    happinessBonus: -2,
    label: "Kino-Geräusch",
    tip: "Kino nebenan: −4 %, −2 Glück",
  },
  {
    chain: "noise",
    beneficiary: "hotel",
    source: "party-hall",
    withinFloors: 2,
    withinCells: 99,
    rentMul: 0.94,
    label: "Lärm bis spät",
    tip: "Ballroom nahe: −6 % Hotel",
  },
  {
    chain: "noise",
    beneficiary: "restaurant",
    source: "cafe",
    withinFloors: 0,
    withinCells: 6,
    rentMul: 0.94,
    label: "Café knabbert Mittagsgeschäft",
    tip: "Café gleiche Etage: −6 %",
  },
  {
    chain: "noise",
    beneficiary: "shop",
    source: "shop",
    withinFloors: 0,
    withinCells: 4,
    rentMul: 0.95,
    label: "Konkurrenz nebenan",
    tip: "Anderer Shop nahe: −5 %",
  },

  // ─────────────────── Untergrund-Logistik ───────────────────
  // Unterirdisches Lager versorgt das ganze Haus von unten — anders als
  // das oberirdische `warehouse`, das nur in unmittelbarer Nähe wirkt,
  // funktioniert `storage` über den ganzen Tower (Lastenaufzug-Logik).
  {
    chain: "underground",
    beneficiary: "shop",
    source: "storage",
    withinFloors: 99,
    withinCells: 99,
    rentMul: 1.18,
    label: "Lastenaufzug zum Lager",
    tip: "Lager im Untergrund: +18 % Umsatz",
  },
  {
    chain: "underground",
    beneficiary: "restaurant",
    source: "storage",
    withinFloors: 99,
    withinCells: 99,
    rentMul: 1.15,
    label: "Frische aus dem Keller",
    tip: "Lager im Untergrund: +15 %",
  },
  {
    chain: "underground",
    beneficiary: "cafe",
    source: "storage",
    withinFloors: 99,
    withinCells: 99,
    rentMul: 1.10,
    label: "Bohnen aus dem Keller",
    tip: "Lager im Untergrund: +10 %",
  },
  {
    chain: "underground",
    beneficiary: "office",
    source: "storage",
    withinFloors: 99,
    withinCells: 99,
    rentMul: 1.06,
    label: "Akten-Archiv",
    tip: "Lager im Untergrund: +6 %",
  },

  // Wäscherei: versorgt die Hospitality-Etagen mit frischer Wäsche.
  {
    chain: "underground",
    beneficiary: "hotel",
    source: "laundry",
    withinFloors: 99,
    withinCells: 99,
    rentMul: 1.12,
    label: "Hotel-Wäscherei",
    tip: "Wäscherei im Untergrund: +12 %",
  },
  {
    chain: "underground",
    beneficiary: "yoga-studio",
    source: "laundry",
    withinFloors: 99,
    withinCells: 99,
    rentMul: 1.08,
    label: "Frische Handtücher",
    tip: "Wäscherei im Untergrund: +8 %",
  },
  {
    chain: "underground",
    beneficiary: "gym",
    source: "laundry",
    withinFloors: 99,
    withinCells: 99,
    rentMul: 1.06,
    label: "Saubere Fitness",
    tip: "Wäscherei im Untergrund: +6 %",
  },

  // Weinkeller: das Gourmet-Power-Tool für Gastronomie tower-weit.
  {
    chain: "underground",
    beneficiary: "restaurant",
    source: "wine-cellar",
    withinFloors: 99,
    withinCells: 99,
    rentMul: 1.18,
    label: "Sommelier-Auswahl",
    tip: "Weinkeller: +18 % Restaurant",
  },
  {
    chain: "underground",
    beneficiary: "rooftop-bar",
    source: "wine-cellar",
    withinFloors: 99,
    withinCells: 99,
    rentMul: 1.12,
    label: "Premium-Karte",
    tip: "Weinkeller: +12 % Sky-Bar",
  },
  {
    chain: "underground",
    beneficiary: "speakeasy",
    source: "wine-cellar",
    withinFloors: 2,
    withinCells: 99,
    rentMul: 1.20,
    label: "Geheimes Reservoir",
    tip: "Weinkeller in der Nähe: +20 %",
  },
  {
    chain: "underground",
    beneficiary: "cafe",
    source: "wine-cellar",
    withinFloors: 99,
    withinCells: 99,
    rentMul: 1.06,
    label: "Wein-Tastings",
    tip: "Weinkeller: +6 %",
  },

  // Werkstatt: reduziert effektiv den Wartungsdruck der "anfälligen" Räume.
  // Wir modellieren das hier als rent-bonus (statt maint-mul), damit es in
  // der bestehenden Synergie-Pipeline ohne Sonderlogik wirkt — netto-Effekt
  // identisch fürs Spielgefühl: Werkstatt → mehr Geld bei diesen Räumen.
  {
    chain: "underground",
    beneficiary: "data-center",
    source: "workshop",
    withinFloors: 99,
    withinCells: 99,
    rentMul: 1.10,
    label: "Server-Wartung",
    tip: "Werkstatt: +10 % Datacenter",
  },
  {
    chain: "underground",
    beneficiary: "ev-charger",
    source: "workshop",
    withinFloors: 99,
    withinCells: 99,
    rentMul: 1.08,
    label: "Charger-Service",
    tip: "Werkstatt: +8 % EV-Charger",
  },
  {
    chain: "underground",
    beneficiary: "elevator-shaft",
    source: "workshop",
    withinFloors: 99,
    withinCells: 99,
    rentMul: 1.05,
    label: "Aufzugs-Wartung",
    tip: "Werkstatt hält die Aufzüge in Schuss",
  },

  // Speakeasy: zieht Bohemian-Tenants an, aber stört Wohnen direkt darüber.
  {
    chain: "underground",
    beneficiary: "speakeasy",
    source: "speakeasy",
    withinFloors: 99,
    withinCells: 99,
    rentMul: 0.85,
    label: "Verwässerte Exklusivität",
    tip: "Zweiter Speakeasy: −15 %",
  },

  // ─────────────────── Untergrund Anti-Synergie ───────────────────
  // Speakeasy direkt unter Wohnungen → leichte Bass-Vibrationen.
  {
    chain: "noise",
    beneficiary: "condo",
    source: "speakeasy",
    withinFloors: 3,
    withinCells: 99,
    rentMul: 0.95,
    happinessBonus: -3,
    label: "Bass-Vibrationen",
    tip: "Speakeasy darunter: −5 % Miete, −3 Glück",
  },
];

export interface RoomSynergy {
  /** Final rent multiplier (1.0 = no bonus). */
  rentMul: number;
  /** Aggregated happiness delta for residents/employees of this room. */
  happiness: number;
  /** Per-source breakdown for UI. */
  sources: Array<{
    label: string;
    bonus: number;
    happinessBonus: number;
    sourceRoomId: string;
    sourceKind: RoomKind;
    chain: SynergyChain;
  }>;
}

const EMPTY_SYNERGY: RoomSynergy = { rentMul: 1, happiness: 0, sources: [] };

/**
 * For each room, compute the multiplicative rent bonus and happiness delta
 * from all matching synergy rules. Pure function — same input, same output.
 */
export function computeSynergies(rooms: PlacedRoom[]): Map<string, RoomSynergy> {
  const out = new Map<string, RoomSynergy>();
  // Index rooms by kind for quick lookup.
  const byKind = new Map<RoomKind, PlacedRoom[]>();
  for (const r of rooms) {
    const arr = byKind.get(r.kind) ?? [];
    arr.push(r);
    byKind.set(r.kind, arr);
  }
  for (const beneficiary of rooms) {
    let synergy: RoomSynergy | null = null;
    for (const rule of SYNERGY_RULES) {
      if (rule.beneficiary !== beneficiary.kind) continue;
      const sources = byKind.get(rule.source);
      if (!sources) continue;
      for (const source of sources) {
        if (source.id === beneficiary.id) continue;
        if (!withinRange(beneficiary, source, rule)) continue;
        if (!synergy) synergy = { rentMul: 1, happiness: 0, sources: [] };
        // A rule counts once per beneficiary, however many sources are in
        // range. It used to multiply per source, so twenty $80k storage
        // rooms turned one restaurant into a ×16 money printer.
        if (synergy.sources.some((s) => s.label === rule.label && s.sourceKind === rule.source)) break;
        synergy.rentMul *= rule.rentMul;
        synergy.happiness += rule.happinessBonus ?? 0;
        synergy.sources.push({
          label: rule.label,
          bonus: rule.rentMul - 1,
          happinessBonus: rule.happinessBonus ?? 0,
          sourceRoomId: source.id,
          sourceKind: source.kind,
          chain: rule.chain,
        });
      }
    }
    if (synergy) {
      // Different rules still stack — but only up to a ceiling.
      synergy.rentMul = Math.max(SYNERGY_RENT_FLOOR, Math.min(SYNERGY_RENT_CAP, synergy.rentMul));
      synergy.happiness = Math.max(-SYNERGY_HAPPINESS_CAP, Math.min(SYNERGY_HAPPINESS_CAP, synergy.happiness));
      out.set(beneficiary.id, synergy);
    }
  }
  return out;
}

/** Hard ceiling / floor for the combined synergy rent multiplier of one room. */
export const SYNERGY_RENT_CAP = 2;
export const SYNERGY_RENT_FLOOR = 0.6;
/** Largest happiness swing synergies can give one room's people. */
export const SYNERGY_HAPPINESS_CAP = 10;

let synergyCache: { key: string; map: Map<string, RoomSynergy> } | null = null;

/**
 * `computeSynergies` memoised on (tick, room count). Happiness is evaluated
 * once per person per sync; without this every person would recompute the
 * whole tower's synergy graph.
 */
export function synergiesAt(rooms: PlacedRoom[], tick: number): Map<string, RoomSynergy> {
  const key = `${tick}|${rooms.length}`;
  if (synergyCache?.key !== key) synergyCache = { key, map: computeSynergies(rooms) };
  return synergyCache.map;
}

/** True if `source` is within rule's range of `beneficiary`. */
function withinRange(a: PlacedRoom, b: PlacedRoom, rule: SynergyRule): boolean {
  const floorDiff = Math.abs(a.floor - b.floor);
  if (floorDiff > rule.withinFloors) return false;
  // For cell distance, we measure the gap between the closest edges.
  const aSpec = ROOM_SPECS[a.kind];
  const bSpec = ROOM_SPECS[b.kind];
  const aLeft = a.x;
  const aRight = a.x + aSpec.width;
  const bLeft = b.x;
  const bRight = b.x + bSpec.width;
  let gap: number;
  if (aRight <= bLeft) gap = bLeft - aRight;
  else if (bRight <= aLeft) gap = aLeft - bRight;
  else gap = 0; // overlapping (shouldn't happen, but treat as adjacent)
  return gap <= rule.withinCells;
}

/** Convenience helper for callers that want a single room's synergy. */
export function synergyFor(
  roomId: string,
  synergies: Map<string, RoomSynergy>,
): RoomSynergy {
  return synergies.get(roomId) ?? EMPTY_SYNERGY;
}

/**
 * Catalog lookup — every rule that mentions a given kind, split by direction.
 * Used by the build-menu tooltip so each room shows what it receives and
 * what it grants without the player having to hunt through 40+ rules.
 */
export function synergiesForKind(kind: RoomKind): {
  receives: SynergyRule[];
  grants: SynergyRule[];
} {
  const receives: SynergyRule[] = [];
  const grants: SynergyRule[] = [];
  for (const rule of SYNERGY_RULES) {
    if (rule.beneficiary === kind) receives.push(rule);
    if (rule.source === kind && rule.beneficiary !== kind) grants.push(rule);
  }
  return { receives, grants };
}

/**
 * For build-menu hover: estimate how much synergy a candidate placement
 * would generate. Returns the would-be bonuses *and* the impact on
 * existing rooms (e.g. "the new Lager would help these 2 shops").
 */
export function previewSynergies(
  rooms: PlacedRoom[],
  candidate: { kind: RoomKind; floor: number; x: number },
): {
  selfBonuses: Array<{ rule: SynergyRule; sourceRoom: PlacedRoom }>;
  granted: Array<{ rule: SynergyRule; targetRoom: PlacedRoom }>;
} {
  const candidateAsRoom: PlacedRoom = {
    id: "__candidate__",
    kind: candidate.kind,
    floor: candidate.floor,
    x: candidate.x,
  };
  const selfBonuses: Array<{ rule: SynergyRule; sourceRoom: PlacedRoom }> = [];
  const granted: Array<{ rule: SynergyRule; targetRoom: PlacedRoom }> = [];
  for (const rule of SYNERGY_RULES) {
    // Will the candidate receive bonuses?
    if (rule.beneficiary === candidate.kind) {
      for (const r of rooms) {
        if (r.kind !== rule.source) continue;
        if (withinRange(candidateAsRoom, r, rule)) selfBonuses.push({ rule, sourceRoom: r });
      }
    }
    // Will the candidate grant bonuses to existing rooms?
    if (rule.source === candidate.kind) {
      for (const r of rooms) {
        if (r.kind !== rule.beneficiary) continue;
        if (withinRange(r, candidateAsRoom, rule)) granted.push({ rule, targetRoom: r });
      }
    }
  }
  return { selfBonuses, granted };
}
