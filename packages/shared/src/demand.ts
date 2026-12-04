import { computeCommute, formatCommute } from "./commute.js";
import { ROOM_ECONOMY } from "./economy.js";
import { floorLabel } from "./floor-label.js";
import type { GameState } from "./game-state.js";
import type { Person } from "./persons.js";
import { STAR_GATES } from "./progression.js";
import type { RoomKind } from "./rooms.js";
import { ROOM_SPECS } from "./rooms.js";
import { previewSynergies } from "./synergies.js";
import { isRoomUnlocked, TECH_NODES } from "./tech-tree.js";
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
  /**
   * Set instead of {@link suggestedRoomKind} when the room that would help
   * is still locked: clicking the card opens the tech tree on this node
   * rather than selecting something the build menu refuses to place.
   */
  techNodeId?: string;
  expectedGain?: string;
}

/** Net income of a room while it is open, straight from ROOM_ECONOMY. */
function netGain(kind: RoomKind): string {
  const e = ROOM_ECONOMY[kind];
  return `+$${Math.round(e.rent - e.maintenance)}/min`;
}

/** The tech node that unlocks a room kind, if any. */
function unlockingNode(kind: RoomKind): { id: string; title: string } | null {
  for (const node of TECH_NODES) {
    for (const eff of node.effects) {
      if (eff.kind === "unlock-room" && eff.room === kind) return { id: node.id, title: node.title };
    }
  }
  return null;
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

/**
 * First steps, in the order a new player should take them: income first,
 * then residents, then the vertical connection. Each tip stays until it is
 * actually done (they used to vanish after the very first placement, and
 * the list opened with "build an elevator" on an empty plot).
 */
function firstSteps(total: Map<RoomKind, number>, hasUpperRooms: boolean): DemandItem[] {
  const tips: DemandItem[] = [];
  if ((total.get("office") ?? 0) === 0) {
    tips.push({
      id: "first-office",
      kind: "first-steps",
      priority: 98,
      icon: "💼",
      title: "Erste Einnahmequelle",
      body: "Ein Büro verdient werktags von 8 bis 19 Uhr.",
      suggestedRoomKind: "office",
      expectedGain: netGain("office"),
    });
  }
  if ((total.get("condo") ?? 0) === 0) {
    tips.push({
      id: "first-condo",
      kind: "first-steps",
      priority: 96,
      icon: "🏠",
      title: "Wohnraum schaffen",
      body: "Jede Condo bringt 2 Bewohner — und Miete rund um die Uhr.",
      suggestedRoomKind: "condo",
      expectedGain: netGain("condo"),
    });
  }
  if (
    hasUpperRooms &&
    (total.get("elevator-shaft") ?? 0) === 0 &&
    (total.get("stairs") ?? 0) === 0
  ) {
    tips.push({
      id: "need-transport",
      kind: "first-steps",
      priority: 94,
      icon: "🛗",
      title: "Etagen verbinden",
      body: "Ohne Aufzug oder Treppe pendeln Bewohner 45 min je Etage — das kostet Glück.",
      suggestedRoomKind: "elevator-shaft",
    });
  }
  return tips;
}

export function computeDemand(state: GameState): DemandItem[] {
  const out: DemandItem[] = [];
  const { total, residents, employees } = countKinds(state);
  const persons = state.persons ?? [];
  const nonLobbyRooms = state.rooms.filter((r) => r.kind !== "lobby");

  // --- First steps (Büro → Condo → vertical connection) -----------------
  const steps = firstSteps(total, state.rooms.some((r) => r.floor !== 0));
  if (nonLobbyRooms.length === 0) return steps;
  out.push(...steps);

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
  pushMissing("restaurant", 3, "🍽", "Restaurant fehlt", "Bewohner und Mitarbeitende suchen Mittagessen.", 75, netGain("restaurant"));
  pushMissing("cafe", 5, "☕", "Café fehlt", "Büros und Coworking verdienen mehr mit einem Café auf der Etage.", 65, netGain("cafe"));
  pushMissing("shop", 4, "🛍", "Shopping fehlt", "Niemand kann hier einkaufen.", 60, netGain("shop"));
  pushMissing("rooftop-garden", 8, "🌿", "Grün-Oase fehlt", "Hebt das Glück der Bewohner und schiebt den Charakter Richtung Eco.", 55, "Glück + Eco");
  pushMissing("gym", 10, "🏋", "Fitness fehlt", "Aktive Bewohner bleiben länger im Tower.", 50, "Glück +");
  pushMissing("library", 12, "📚", "Bibliothek fehlt", "Künstler:innen und Schreiber:innen vermissen Ruhe.", 45, "Glück +");
  pushMissing("clinic", 15, "🏥", "Klinik fehlt", "Familien wollen einen Arzt im Haus.", 50, "Glück +");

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
        body: `${floorLabel(r.floor)}, ${Math.round(occ.fill * 100)} % Auslastung — eine zweite Einheit entlastet.`,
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
      body: `Ø ${formatCommute(commute.averageMinutes)} — ab 1 h sinkt das Glück. Mehr Aufzüge, kürzere Wege.`,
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

  // Building is gated by the tech tree, not by stars. A hint whose room is
  // still locked would select something the build menu refuses to place —
  // so it becomes a research pointer instead. Only the most urgent locked
  // hint survives: a wall of "erforsche X" cards is noise, one is a nudge.
  const unlockedNodes = state.unlockedNodes ?? [];
  const filtered: DemandItem[] = [];
  let lockedHint: DemandItem | null = null;
  for (const d of out) {
    if (!d.suggestedRoomKind || isRoomUnlocked(unlockedNodes, d.suggestedRoomKind)) {
      filtered.push(d);
      continue;
    }
    const node = unlockingNode(d.suggestedRoomKind);
    if (!node) continue;
    if (lockedHint && lockedHint.priority >= d.priority) continue;
    const { suggestedRoomKind: _locked, expectedGain: _gain, ...rest } = d;
    lockedHint = {
      ...rest,
      // Below anything the player can act on by building right now.
      priority: Math.min(d.priority, 45),
      body: `${d.body} Erforsche «${node.title}» im Tech-Tree (T).`,
      techNodeId: node.id,
    };
  }
  if (lockedHint) filtered.push(lockedHint);

  filtered.sort((a, b) => b.priority - a.priority);
  return filtered.slice(0, 6);
}

function labelOf(kind: RoomKind): string {
  const map: Partial<Record<RoomKind, string>> = {
    office: "Büro", coworking: "Coworking", shop: "Shop", restaurant: "Restaurant",
    cafe: "Café", library: "Bibliothek", clinic: "Klinik", gym: "Fitness",
    "rooftop-garden": "Rooftop-Garten", "data-center": "Datacenter", warehouse: "Lager",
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
    need.push(`${people}/${gate.peopleMin} Menschen im Tower`);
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
        title: "Lager neben Shop",
        body: "Jeder Shop auf Nachbaretagen (≤4 Zellen) verdient +25 %.",
        suggestedRoomKind: "warehouse",
        expectedGain: "+25 % Shop",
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
      body: "Ein Café auf derselben Etage (≤6 Zellen) hebt die Büro-Miete um 10 %.",
      suggestedRoomKind: "cafe",
      expectedGain: "+10 % Büro",
    };
  }
  return null;
}
