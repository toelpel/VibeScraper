import { computeCommute } from "./commute.js";
import type { GameState } from "./game-state.js";
import type { Person } from "./persons.js";
import { STAR_GATES } from "./progression.js";
import type { RoomKind } from "./rooms.js";
import { ROOM_SPECS } from "./rooms.js";
import { previewSynergies } from "./synergies.js";
import { roomOccupancy, totalOccupancy } from "./tenants.js";

/**
 * "What do my people want next?" — a prioritized list of unmet needs that
 * the player can act on. Drives the DemandHud panel and informs onboarding
 * hints. Pure function: same state → same demand list, every time.
 */

export type DemandKind =
  | "missing-room-kind"
  | "overcrowded-room"
  | "high-commute"
  | "low-happiness-cohort"
  | "star-progression"
  | "synergy-opportunity"
  | "first-steps";

export interface DemandItem {
  id: string;
  kind: DemandKind;
  /** 0..100. Higher = surface earlier. */
  priority: number;
  icon: string;
  title: string;
  body: string;
  /** Build-menu shortcut: clicking the card pre-selects this kind. */
  suggestedRoomKind?: RoomKind;
  expectedGain?: string;
}

const RES_KINDS: RoomKind[] = ["condo", "hotel"];
const WORK_KINDS: RoomKind[] = [
  "office", "coworking", "shop", "restaurant", "data-center",
  "housekeeping", "security", "cinema", "party-hall", "cafe", "library", "clinic", "gym", "warehouse",
];

interface KindCount {
  total: Map<RoomKind, number>;
  residents: number;
  guests: number;
  employees: number;
}

function countKinds(state: GameState): KindCount {
  const total = new Map<RoomKind, number>();
  for (const r of state.rooms) {
    total.set(r.kind, (total.get(r.kind) ?? 0) + 1);
  }
  const persons = state.persons ?? [];
  let residents = 0;
  let guests = 0;
  let employees = 0;
  for (const p of persons) {
    if (p.role === "resident") residents++;
    else if (p.role === "guest") guests++;
    else employees++;
  }
  return { total, residents, guests, employees };
}

const NEW_TOWER_TIPS: DemandItem[] = [
  {
    id: "first-elevator",
    kind: "first-steps",
    priority: 95,
    icon: "🛗",
    title: "Erstmal Aufzug bauen",
    body: "Ohne Aufzüge oder Treppen kommt niemand in höhere Etagen.",
    suggestedRoomKind: "elevator-shaft",
  },
  {
    id: "first-office",
    kind: "first-steps",
    priority: 90,
    icon: "💼",
    title: "Erste Einnahmequelle",
    body: "Ein Büro produziert ab 8 Uhr morgens Geld.",
    suggestedRoomKind: "office",
    expectedGain: "+13$/min",
  },
  {
    id: "first-condo",
    kind: "first-steps",
    priority: 85,
    icon: "🏠",
    title: "Wohnraum schaffen",
    body: "Condos ziehen 1-3 Bewohner an, die im Tower bleiben.",
    suggestedRoomKind: "condo",
    expectedGain: "+9$/min",
  },
];

export function computeDemand(state: GameState): DemandItem[] {
  const out: DemandItem[] = [];
  const { total, residents, employees } = countKinds(state);
  const persons = state.persons ?? [];
  const nonLobbyRooms = state.rooms.filter((r) => r.kind !== "lobby");

  // --- New tower tutorial path ------------------------------------------
  if (nonLobbyRooms.length === 0) {
    return NEW_TOWER_TIPS;
  }
  if ((total.get("elevator-shaft") ?? 0) === 0 && (total.get("stairs") ?? 0) === 0 && state.rooms.some((r) => r.floor > 0)) {
    out.push({
      id: "need-transport",
      kind: "first-steps",
      priority: 99,
      icon: "🛗",
      title: "Vertikaler Verkehr fehlt!",
      body: "Bewohner kommen nicht in höhere Etagen. Baue Treppen oder Aufzüge.",
      suggestedRoomKind: "elevator-shaft",
    });
  }

  // --- Missing-amenity demand (drives early-mid game) -------------------
  function pushMissing(
    kind: RoomKind,
    minPersons: number,
    icon: string,
    title: string,
    body: string,
    priority: number,
    expectedGain?: string,
  ) {
    if ((total.get(kind) ?? 0) > 0) return;
    if (residents + employees < minPersons) return;
    const item: DemandItem = {
      id: `missing-${kind}`,
      kind: "missing-room-kind",
      priority,
      icon,
      title,
      body,
      suggestedRoomKind: kind,
    };
    if (expectedGain !== undefined) item.expectedGain = expectedGain;
    out.push(item);
  }
  pushMissing("restaurant", 3, "🍽", "Restaurant fehlt", "Bewohner und Mitarbeitende suchen Mittagessen.", 75, "+50$/min");
  pushMissing("cafe", 5, "☕", "Café fehlt", "Coworking + Büros wären produktiver mit Café in der Nähe.", 65, "+24$/min");
  pushMissing("shop", 4, "🛍", "Shopping fehlt", "Niemand kann hier einkaufen.", 60, "+22$/min");
  pushMissing("rooftop-garden", 8, "🌿", "Grün-Oase fehlt", "Steigert Bewohner-Zufriedenheit deutlich.", 55, "Vibe + Happiness");
  pushMissing("gym", 10, "🏋", "Fitness fehlt", "Aktive Bewohner bleiben länger im Tower.", 50, "Happiness +4");
  pushMissing("library", 12, "📚", "Bibliothek fehlt", "Künstler:innen und Schreiber:innen vermissen Ruhe.", 45, "Happiness +3");
  pushMissing("clinic", 15, "🏥", "Klinik fehlt", "Familien wollen einen Arzt im Haus.", 50, "Happiness +5");

  // --- Overcrowded rooms ------------------------------------------------
  for (const r of state.rooms) {
    if (RES_KINDS.includes(r.kind)) continue;
    if (r.kind === "lobby" || r.kind === "stairs" || r.kind === "elevator-shaft") continue;
    const occ = roomOccupancy(r, state.tick, state.stars);
    if (occ.fill >= 0.92) {
      out.push({
        id: `overcrowded-${r.id}`,
        kind: "overcrowded-room",
        priority: 50 + Math.round(occ.fill * 20),
        icon: "📈",
        title: `${labelOf(r.kind)} platzt`,
        body: `Etage ${r.floor}, ${Math.round(occ.fill * 100)}% Auslastung — eine zweite Einheit absorbieren?`,
        suggestedRoomKind: r.kind,
      });
    }
  }

  // --- Commute pain -----------------------------------------------------
  const commute = computeCommute(state.rooms, state.persons);
  if (commute.sampleSize >= 3 && commute.averageMinutes > 60) {
    out.push({
      id: "commute-bad",
      kind: "high-commute",
      priority: 80,
      icon: "🚇",
      title: "Pendelzeit kritisch",
      body: `Ø ${Math.round(commute.averageMinutes)} min — Bewohner werden unzufrieden. Mehr Aufzüge platzieren.`,
      suggestedRoomKind: "elevator-shaft",
    });
  }

  // --- Low-happiness cohort --------------------------------------------
  const unhappy = persons.filter((p) => (p.happiness ?? 50) < 40 && p.role !== "guest");
  if (unhappy.length >= 3) {
    const cohort = topReason(unhappy);
    out.push({
      id: "happiness-cohort",
      kind: "low-happiness-cohort",
      priority: 70,
      icon: "😟",
      title: `${unhappy.length} unzufriedene Bewohner`,
      body: `Hauptgrund: ${cohort}.`,
    });
  }

  // --- Star progression ------------------------------------------------
  const nextStarHints = starProgressionHint(state, total);
  if (nextStarHints) out.push(nextStarHints);

  // --- Synergy opportunity (only if early game has at least 1 shop) ----
  const synOpp = findSynergyOpportunity(state);
  if (synOpp) out.push(synOpp);

  // Drop suggestions for rooms the player hasn't unlocked yet — pointless
  // to prompt for something the build menu won't let them place.
  // Star-progression hints have no suggestedRoomKind and stay regardless.
  const filtered = out.filter((d) => {
    if (!d.suggestedRoomKind) return true;
    return ROOM_SPECS[d.suggestedRoomKind].minStars <= state.stars;
  });

  filtered.sort((a, b) => b.priority - a.priority);
  return filtered.slice(0, 6);
}

function labelOf(kind: RoomKind): string {
  const map: Partial<Record<RoomKind, string>> = {
    office: "Büro", coworking: "Coworking", shop: "Shop", restaurant: "Restaurant",
    cafe: "Café", library: "Bibliothek", clinic: "Klinik", gym: "Fitness",
    "rooftop-garden": "Garten", "data-center": "Datacenter", warehouse: "Lager",
    cinema: "Kino", "party-hall": "Ballroom", hotel: "Hotel", condo: "Condo",
    cathedral: "Cathedral", lobby: "Lobby", stairs: "Treppe",
    "elevator-shaft": "Aufzug", "ev-charger": "EV-Charger",
    metro: "Metro", housekeeping: "Housekeeping", security: "Security",
  };
  return map[kind] ?? kind;
}

/** Heuristically pick the most likely move-out trigger. */
function topReason(persons: Person[]): string {
  const haveLowCommute = persons.length;
  // Without per-person reason field, we infer from role / archetype.
  // The happiness module knows the real reasons; here we just give a hint.
  if (haveLowCommute > 5) return "Pendelzeit";
  return "Fehlende Annehmlichkeiten";
}

function starProgressionHint(state: GameState, total: Map<RoomKind, number>): DemandItem | null {
  const stars = state.stars;
  if (stars >= 5) return null;
  // Mirror progression.ts STAR_GATES exactly — anything else lies to the
  // player and the upgrade silently never fires.
  const gate = STAR_GATES.find((g) => g.stars === stars + 1);
  if (!gate) return null;
  const people = totalOccupancy(state.rooms, state.tick, state.stars, state.persons).people;
  const need: string[] = [];
  if (people < gate.peopleMin) {
    need.push(`${people}/${gate.peopleMin} Personen im Tower`);
  }
  for (const k of gate.requiresKinds) {
    if ((total.get(k) ?? 0) < 1) need.push(roomKindLabel(k));
  }
  if (need.length === 0) return null;
  const priority = stars === 1 ? 55 : 40;
  return {
    id: `star-${stars + 1}`,
    kind: "star-progression",
    priority,
    icon: "⭐",
    title: `Auf dem Weg zu ${stars + 1}★`,
    body: `Noch fehlt: ${need.join(", ")}.`,
  };
}

function roomKindLabel(kind: RoomKind): string {
  const map: Partial<Record<RoomKind, string>> = {
    office: "Büro", condo: "Condo", hotel: "Hotel", restaurant: "Restaurant",
    cinema: "Kino", "party-hall": "Ballroom", cathedral: "Cathedral",
  };
  return map[kind] ?? kind;
}

/** Suggest the most impactful synergy chain we could build. */
function findSynergyOpportunity(state: GameState): DemandItem | null {
  // Simple heuristic: if you have shops but no warehouse → suggest warehouse.
  const have = (k: RoomKind) => state.rooms.some((r) => r.kind === k);
  if (have("shop") && !have("warehouse")) {
    // Find a candidate floor next to a shop.
    const shop = state.rooms.find((r) => r.kind === "shop");
    if (!shop) return null;
    const candidate = { kind: "warehouse" as RoomKind, floor: shop.floor, x: shop.x + ROOM_SPECS.shop.width + 1 };
    const preview = previewSynergies(state.rooms, candidate);
    if (preview.granted.length > 0) {
      return {
        id: "syn-warehouse-shop",
        kind: "synergy-opportunity",
        priority: 35,
        icon: "🔗",
        title: "Lager neben Shop = +25%",
        body: "Synergie-Bonus für jeden Shop in Reichweite.",
        suggestedRoomKind: "warehouse",
        expectedGain: "+25% Shop",
      };
    }
  }
  if (have("office") && !have("cafe")) {
    return {
      id: "syn-cafe-office",
      kind: "synergy-opportunity",
      priority: 30,
      icon: "🔗",
      title: "Café für Büros bauen",
      body: "Café auf gleicher Etage gibt Büros +12% Produktivität.",
      suggestedRoomKind: "cafe",
      expectedGain: "+12% Office",
    };
  }
  return null;
}
