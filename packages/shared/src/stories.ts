import { floorLabel } from "./floor-label.js";
import type { GameState, PlacedRoom } from "./game-state.js";
import type { NewsItem } from "./news.js";
import type { Person } from "./persons.js";
import type { RoomKind } from "./rooms.js";

/**
 * "Living Stories" — emergent micro-narratives derived from the person graph.
 * Generates news items that reference real persons by name, their friendships,
 * and the rooms they care about. Runs alongside the room-template news so the
 * ticker reads as both place-driven and people-driven.
 */

const FRIEND_TEMPLATES = [
  "{a} traf {b} zum Kaffee in {place}.",
  "{a} und {b} planen eine WG-Party auf {floor}.",
  "{a} schenkte {b} eine Pflanze fürs Büro.",
  "{a} sah {b} morgens im Aufzug — kurzes Tratschen.",
  "{a} lud {b} ins {place} ein.",
];

const SOLO_TEMPLATES_BY_ARCH: Record<string, string[]> = {
  "Architekt:in": [
    "{a} skizzierte heute auf {floor} einen Anbau.",
    "{a} fotografierte das Treppenhaus für Inspiration.",
  ],
  "Komponist:in": [
    "{a} hörte ungewöhnlichen Beat aus dem Aufzug — neue Idee.",
    "{a} lud Demo-Track auf {floor} hoch.",
  ],
  "Foundler:in": [
    "{a} sucht Co-Founder im Coworking.",
    "{a} pitchte ein Side-Project beim Mittagessen.",
  ],
  "Therapeut:in": [
    "{a} hatte heute fünf Sitzungen — Pausen wären schön.",
    "{a} bot auf {floor} eine Spontan-Meditation an.",
  ],
  "Künstler:in": [
    "{a} stellt neue Reihe im Treppenhaus aus.",
    "{a} mischt Farben für ein Wandbild.",
  ],
  "Forscher:in": [
    "{a} las die ganze Nacht in der Bibliothek.",
    "{a} machte ein Experiment auf {floor}.",
  ],
  "Rentner:in": [
    "{a} fütterte Tauben am Rooftop.",
    "{a} erzählte Lobby-Anekdoten von 1985.",
  ],
  "DJ": [
    "{a} testet neue Tracks vor dem Set.",
    "{a} lieh sich Vinyl aus dem Coworking.",
  ],
  "Schreiber:in": [
    "{a} verschwand mit Notizbuch in {place}.",
    "{a} verschickte Manuskript um Mitternacht.",
  ],
  "Aktivist:in": [
    "{a} hängt Plakate für eine Solar-Initiative auf.",
    "{a} startete Petition für mehr Pflanzen.",
  ],
  "Tourist:in": [
    "{a} fotografiert Sonnenuntergang vom Rooftop.",
    "{a} fragt an der Lobby nach dem besten Café.",
  ],
  "Geschäftsreisender": [
    "{a} videocallt aus Suite auf {floor}.",
    "{a} verlängert um eine Nacht.",
  ],
  "Konferenzgast": [
    "{a} netzwerkt auf der Lobby-Terrasse.",
    "{a} taucht spät zum Frühstück auf.",
  ],
};

const PET_TEMPLATES = [
  "{a}'s Hund war heute ausgesprochen zutraulich im Aufzug.",
  "{a}'s Katze sitzt wieder im Lobby-Fenster.",
  "{a} ging mit Pet auf die Rooftop-Wiese.",
];

interface StoryOpts {
  state: GameState;
  tick: number;
}

/** Pick a deterministic-ish person/room based on tick + state.seed. */
function rotate<T>(arr: T[], tick: number, salt: number): T | null {
  if (arr.length === 0) return null;
  return arr[(tick + salt) % arr.length] ?? null;
}

function roomLabel(kind: RoomKind): string {
  switch (kind) {
    case "restaurant": return "Restaurant";
    case "rooftop-garden": return "Rooftop-Garten";
    case "coworking": return "Coworking";
    case "shop": return "Shop";
    case "cinema": return "Kino";
    case "party-hall": return "Ballroom";
    case "lobby": return "Lobby";
    case "office": return "Büro";
    case "condo": return "Condo";
    case "hotel": return "Hotel";
    default: return kind;
  }
}

function roomById(rooms: PlacedRoom[], id: string | null): PlacedRoom | null {
  if (!id) return null;
  return rooms.find((r) => r.id === id) ?? null;
}

/**
 * Generate a single living-story news item for the given tick. Returns null
 * if there's nothing interesting to surface (e.g. empty population). Designed
 * to be called alongside `generateNews` (room-template feed) — both can run
 * on the same tick and the ticker keeps the most recent N entries.
 */
export function generatePersonStory(opts: StoryOpts): NewsItem | null {
  const { state, tick } = opts;
  const persons = state.persons ?? [];
  if (persons.length === 0) return null;

  // 50% friend story, 35% solo archetype story, 15% pet story.
  const rng = (tick * 0x9e3779b1) >>> 0;
  const pick = (rng % 100) / 100;

  if (pick < 0.5) {
    const friends = persons.filter((p) => p.bestFriendId !== null);
    if (friends.length > 0) {
      const a = rotate(friends, tick, 11);
      if (!a || a.bestFriendId === null) return tryNonFriend(persons, state, tick);
      const b = persons.find((p) => p.id === a.bestFriendId);
      if (!b) return tryNonFriend(persons, state, tick);
      const placeRoom = roomById(state.rooms, a.workRoomId ?? b.workRoomId ?? a.homeRoomId);
      const tmpl = FRIEND_TEMPLATES[(rng >>> 8) % FRIEND_TEMPLATES.length] ?? FRIEND_TEMPLATES[0]!;
      const place = placeRoom ? roomLabel(placeRoom.kind) : "der Lobby";
      const floor = placeRoom?.floor ?? 0;
      return {
        id: `story-${tick}-friend`,
        tick,
        text: tmpl
          .replace("{a}", a.name)
          .replace("{b}", b.name)
          .replace("{place}", place)
          .replace("{floor}", floorLabel(floor)),
        kind: "good",
      };
    }
  }
  if (pick < 0.85) {
    return tryNonFriend(persons, state, tick);
  }
  // Pet story
  const petOwners = persons.filter((p) => p.hasPet);
  if (petOwners.length === 0) return tryNonFriend(persons, state, tick);
  const a = rotate(petOwners, tick, 47);
  if (!a) return null;
  const tmpl = PET_TEMPLATES[(rng >>> 12) % PET_TEMPLATES.length] ?? PET_TEMPLATES[0]!;
  return {
    id: `story-${tick}-pet`,
    tick,
    text: tmpl.replace("{a}", a.name),
    kind: "good",
  };
}

function tryNonFriend(persons: Person[], state: GameState, tick: number): NewsItem | null {
  const rng = (tick * 0xc2b2ae35) >>> 0;
  const a = rotate(persons, tick, 17);
  if (!a) return null;
  const archTemplates = SOLO_TEMPLATES_BY_ARCH[a.archetype];
  if (!archTemplates || archTemplates.length === 0) return null;
  const tmpl = archTemplates[(rng >>> 4) % archTemplates.length] ?? archTemplates[0]!;
  const placeRoom = roomById(state.rooms, a.workRoomId ?? a.homeRoomId);
  const place = placeRoom ? roomLabel(placeRoom.kind) : "der Lobby";
  const floor = placeRoom?.floor ?? 0;
  return {
    id: `story-${tick}-solo`,
    tick,
    text: tmpl
      .replace("{a}", a.name)
      .replace("{place}", place)
      .replace("{floor}", floorLabel(floor)),
    kind: "info",
  };
}
