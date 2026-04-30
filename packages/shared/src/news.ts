import type { PlacedRoom } from "./game-state.js";
import type { NamedTenant } from "./named-tenants.js";
import type { RoomKind } from "./rooms.js";

export interface NewsItem {
  id: string;
  tick: number;
  text: string;
  kind: "info" | "good" | "warn";
}

const TEMPLATES: Record<RoomKind, string[]> = {
  office: [
    "{room}: Deadline-Kaffee um {time}. Drucker streikt wieder.",
    "{room}: Neuer Pitch gewonnen — Team bleibt länger.",
    "{room}: Projekt-Standup geht in die 47. Runde.",
    "{room}: {tenant} pitcht ein Side-Project im Meetingraum.",
    "{room}: {tenant} ({archetype}) verlässt als Erste das Büro.",
  ],
  condo: [
    "{room}: Floor-Couple zieht ein, bringt eine Katze namens Tofu.",
    "{room}: Laute Party verstummt um {time}.",
    "{room}: Balkon-Tomaten werden gefeiert.",
    "{room}: {tenant} hängt eine Lichterkette — Floor {floor} glüht.",
    "{room}: {tenant} probt Klaviersonate um {time}.",
  ],
  hotel: [
    "{room}: Gast checkt spät ein, fragt nach WLAN-Passwort.",
    "{room}: Frühstück um {time} — Rühreier top.",
    "{room}: Suite-Upgrade wegen überbuchtem Floor.",
    "{room}: {tenant} bucht Longstay-Suite auf Floor {floor}.",
    "{room}: {tenant} ({archetype}) lässt Minibar leer zurück.",
  ],
  restaurant: [
    "{room}: Kritiker entdeckt das Menü — Blog-Post kommt.",
    "{room}: Küche improvisiert bei Zutat-Lieferfail.",
    "{room}: Date auf Floor {floor} verlief erfolgreich.",
  ],
  shop: [
    "{room}: Pop-up zieht Schlange bis in die Lobby.",
    "{room}: Kassensystem down für 12 Sim-Minuten.",
  ],
  cinema: [
    "{room}: Indie-Premiere — Saal komplett.",
    "{room}: Soundsystem brummt nach Blitzschlag nebenan.",
  ],
  "party-hall": [
    "{room}: Hochzeit läuft länger als geplant.",
    "{room}: DJ dropt um {time}. Aufzüge überlastet.",
  ],
  lobby: [
    "Lobby: VIP gesichtet — möglicherweise ein Stern in Aussicht.",
    "Lobby: Security-Team meldet: alles ruhig.",
  ],
  metro: [
    "Metro: Rush-Hour, Menschen strömen in den Tower.",
    "Metro: Linie 3 mit 4 Min. Verspätung.",
  ],
  cathedral: ["Cathedral: Messe um {time} gut besucht."],
  stairs: [],
  "elevator-shaft": [],
  housekeeping: [],
  security: [],
  "rooftop-garden": [
    "Rooftop-Garden: Tomaten-Ernte läuft, Floor {floor} teilt großzügig.",
    "Rooftop-Garden: Yoga-Session bei Sonnenaufgang, {time}.",
    "Rooftop-Garden: Bienen eingezogen — kein Stich bisher.",
  ],
  coworking: [
    "Coworking: Hot-Desk um {time} voll besetzt.",
    "Coworking: Community-Lunch auf Floor {floor} läuft über.",
  ],
  "data-center": [
    "Datacenter: Kühlung läuft heiß — Wartung alarmiert.",
    "Datacenter: Heute volle Uptime, Server schnurren.",
  ],
  "ev-charger": [],
  warehouse: [],
  gym: [
    "Fitness: Spinning-Class um {time} ausgebucht.",
    "Fitness: PT-Slot frei auf Floor {floor}.",
    "Fitness: {tenant} bricht Bank-Press-Rekord.",
    "Fitness: Sauna nach Run-Session voll.",
  ],
  cafe: [
    "Café: {tenant} ordert dritten Espresso vor {time}.",
    "Café: Latte-Art-Workshop auf Floor {floor}.",
    "Café: Frühe Schicht — Croissants schon halb leer.",
  ],
  library: [
    "Bibliothek: Lesestunde um {time}, Saal still.",
    "Bibliothek: {tenant} entdeckt vergessenen Bildband.",
    "Bibliothek: Buch-Tausch-Regal auf Floor {floor} überquillt.",
  ],
  clinic: [
    "Klinik: Sprechstunde voll, neue Slots ab {time}.",
    "Klinik: Floor {floor} meldet Grippewelle abgeklungen.",
    "Klinik: {tenant} bekommt Auffrischungs-Impfung.",
  ],
  "rooftop-bar": [
    "Rooftop-Bar: Sundown-Set zieht Schlange bis Aufzug Floor {floor}.",
    "Rooftop-Bar: Signature-Cocktail um {time} ausverkauft.",
    "Rooftop-Bar: {tenant} chillt mit Aussicht — Selfie-Spot des Abends.",
    "Rooftop-Bar: DJ-Wechsel um {time} — Tanzfläche füllt sich.",
  ],
  "yoga-studio": [
    "Yoga: Sonnengruß-Klasse um {time} ausgebucht.",
    "Yoga: {tenant} bleibt 20 Min länger in Savasana.",
    "Yoga: Workshop „Yin & Klang“ auf Floor {floor} startet bald.",
  ],
  "podcast-studio": [
    "Podcast: Take 7 — die Lacher hallen bis ins Treppenhaus.",
    "Podcast: {tenant} lädt Stargast ein, NDA hin oder her.",
    "Podcast: Folge {floor} live — Kopfhörer aufgesetzt.",
  ],
  "art-gallery": [
    "Galerie: Vernissage auf Floor {floor} — Champagner schon halb leer.",
    "Galerie: {tenant} kauft das umstrittene Hauptwerk.",
    "Galerie: Kuratoren-Talk um {time} füllt den Raum.",
  ],
  // ── Untergrund ────────────────────────────────────────────────────
  parking: [
    "Tiefgarage: Stellplatz {floor} frei geworden — Pendler atmen auf.",
    "Tiefgarage: {tenant} parkt rückwärts ein, Spiegel überlebt.",
    "Tiefgarage: Lichtsensor an Säule B blinkt, niemand weiss warum.",
  ],
  storage: [
    "Lager: Palette mit Karton-Etiketten kommt um {time} an.",
    "Lager: {tenant} sortiert Inventar nach Farbe — Trello dankt.",
    "Lager: Hubwagen-Reifen platt, Werkstatt benachrichtigt.",
  ],
  "boiler-room": [
    "Heizungsraum: Druckmesser im grünen Bereich — alles ruhig.",
    "Heizungsraum: Service-Tech wechselt Filter um {time}.",
  ],
  workshop: [
    "Werkstatt: {tenant} repariert Aufzugs-Riemen vor der Frühschicht.",
    "Werkstatt: Funkenflug um {time}, Sicherheit gibt Entwarnung.",
    "Werkstatt: Neuer 3D-Drucker geliefert — Floor {floor} feiert.",
  ],
  laundry: [
    "Wäscherei: Berg an Hotel-Bettwäsche um {time} bewältigt.",
    "Wäscherei: {tenant} findet Stammgast-Socke nach drei Tagen.",
    "Wäscherei: Trockner #4 brummt verdächtig — Werkstatt informiert.",
  ],
  speakeasy: [
    "Speakeasy: Live-Jazz um {time} — Anmeldung nur über Passwort.",
    "Speakeasy: {tenant} ordert den 'House Manhattan' und bleibt bis Mitternacht.",
    "Speakeasy: Geheime Bar erwischt heute den passenden Vibe.",
    "Speakeasy: {tenant} ({archetype}) sitzt mit Notizbuch in der Ecke.",
  ],
  "wine-cellar": [
    "Weinkeller: Anlieferung von 1979er Burgunder um {time}.",
    "Weinkeller: {tenant} testet Pairing für das Restaurant.",
    "Weinkeller: Temperatur-Log meldet stabile 14°C.",
  ],
};

function seeded(text: string, seed: number): string {
  const tmp: string[] = [];
  let s = seed | 0 || 1;
  for (const c of text) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    tmp.push(c);
  }
  return tmp.join("");
}

export function generateNews(
  rooms: PlacedRoom[],
  tick: number,
  namedTenants: NamedTenant[] = [],
): NewsItem | null {
  if (rooms.length === 0) return null;
  // Deterministic seed per tick so the same moment produces the same news
  let seed = tick * 2654435761;
  seed = (seed ^ (seed >>> 13)) >>> 0;
  const roomIdx = seed % rooms.length;
  const room = rooms[roomIdx];
  if (!room) return null;
  const templates = TEMPLATES[room.kind as RoomKind] ?? [];
  if (templates.length === 0) return null;

  // Pick a template. If the room has a named tenant, 60 % chance we bias
  // toward a {tenant}-containing template so we surface characters often.
  const tenant = namedTenants.find((n) => n.roomId === room.id);
  const tenantTemplates = templates.filter((t) => t.includes("{tenant}"));
  const plain = templates.filter((t) => !t.includes("{tenant}"));
  let t: string;
  if (tenant && tenantTemplates.length > 0 && (seed >>> 4) % 10 < 6) {
    t = tenantTemplates[(seed >>> 8) % tenantTemplates.length]!;
  } else {
    const pool = plain.length > 0 ? plain : templates;
    t = pool[(seed >>> 8) % pool.length]!;
  }
  // If the template contains {tenant} but we have none, fall back to plain.
  if (t.includes("{tenant}") && !tenant) {
    const pool = plain.length > 0 ? plain : templates;
    t = pool[(seed >>> 8) % pool.length]!;
  }

  const minutes = tick % (24 * 60);
  const hh = Math.floor(minutes / 60).toString().padStart(2, "0");
  const mm = (minutes % 60).toString().padStart(2, "0");
  const text = seeded(t, seed)
    .replace(/{room}/g, roomKindLabel(room.kind as RoomKind))
    .replace(/{time}/g, `${hh}:${mm}`)
    .replace(/{floor}/g, String(room.floor))
    .replace(/{tenant}/g, tenant?.name ?? "jemand")
    .replace(/{archetype}/g, tenant?.archetype ?? "Tenant");
  return {
    id: `${tick}-${room.id}`,
    tick,
    text,
    kind: "info",
  };
}

function roomKindLabel(k: RoomKind): string {
  const map: Partial<Record<RoomKind, string>> = {
    office: "Büro",
    condo: "Condo",
    hotel: "Hotel",
    restaurant: "Restaurant",
    shop: "Shop",
    cinema: "Kino",
    "party-hall": "Ballroom",
    cathedral: "Cathedral",
  };
  return map[k] ?? k;
}
