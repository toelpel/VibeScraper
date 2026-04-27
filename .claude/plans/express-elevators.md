# Plan: Express-Aufzüge + Sky-Lobbies

**Status:** Not started · ergänzt das stärkste bestehende System (Aufzugs-Routing + Tech-Tree + Happiness) um eine echte Late-Game-Layout-Optimierung.
**Umfang:** M-L — neue Aufzugsvariante, Sky-Lobby-Konzept, Routing-Erweiterung, Tech-Tree-Knoten, Save-Migration v4 → v5.

## Goal
Vertikale Logistik wird vom gelösten Problem (ein generischer SCAN-Aufzug deckt alles ab) zum eigentlichen Late-Game-Skill-Test. Spieler sollen ihre Bauweise um Aufzugs-Strategie planen müssen, nicht nur „mehr Schächte = besser".

Konkret: Drei Aufzugs-Klassen statt einer.
- **Lokal-Aufzug** (heutige Variante) — hält jede Etage, Kapazität 8, Standard.
- **Express-Aufzug** — hält nur an Sky-Lobbies; doppelte Geschwindigkeit, Kapazität 12, deutlich teurer (~3× Lokal-Kosten + Maintenance).
- **Sky-Lobby** — neuer Raumtyp, 3-zellig, fungiert als Transfer-Punkt zwischen Express- und Lokal-Schächten. Mindestens eine pro Express-Schacht erforderlich. Visuell: doppelt hohes Atrium, Bewohner wechseln dort sichtbar die Kabine.

## Why
Das Original hatte genau diese Mechanik (Express-Schächte ab ~30. Stockwerk, Sky-Lobby auf Etage 30 / 60), und sie war *die* Mastery-Erfahrung im Spätspiel: bauen heute langsamer, dafür funktioniert dein 90-Stockwerk-Tower morgen noch.

In VibeScraper haben wir alle Vorbedingungen schon:
- SCAN-Routing in [`packages/shared/src/elevator.ts`](../../packages/shared/src/elevator.ts) — kann zu Multi-Tier-Routing erweitert werden ohne Architektur-Change.
- 60-Node-Tech-Tree mit `unlock-room`-Effekt — ideal für „Express-Architektur erforschen".
- Pendelzeit fließt direkt in Happiness (`commute` factor in [`packages/shared/src/happiness.ts`](../../packages/shared/src/happiness.ts)) — bessere Aufzüge → glücklichere Bewohner → weniger Auszüge → mehr Income. Echter Loop.
- Person-Sim ([`apps/web/src/pixi/person-sim.ts`](../../apps/web/src/pixi/person-sim.ts)) hat schon Cab-Animation mit Ein/Aussteigen — Sky-Lobby-Transfer ist eine natürliche Erweiterung.

Ohne Express-Aufzüge bleibt vertikales Bauen ein gelöstes Problem. Mit ihnen wird jede Tower-Etage > 25 zur Strategie-Frage.

## Scope

### Neue Raumtypen + Spec
- `RoomKind` erweitern um `"express-shaft"` und `"sky-lobby"`.
- `ROOM_SPECS`:
  - `express-shaft`: 1×1, ~$200k, `minStars: 4`, **nur baubar wenn Tech-Knoten `transit:express` erforscht** (über tech-tree-Effekt `unlock-room`).
  - `sky-lobby`: 3×2, ~$600k, `minStars: 3`, ebenfalls tech-gated (gleicher Knoten wie Express oder eigener).

### Tech-Tree
- Branch `Betrieb` (Operations) erweitern um:
  - `transit:express` (Tier 4): unlocked Express-Shaft + Sky-Lobby. Cost ~12 TP. Prereq: bestehender `transit:cab-priority`-Knoten (oder ähnlich).
  - Optionaler Tier-5-Folgeknoten `transit:double-deck` für später (Doppeldecker-Express, +50% Kapazität) — out-of-scope hier.

### Routing-Layer
- `packages/shared/src/elevator.ts` erweitern:
  - `ElevatorClass = "local" | "express"`
  - Beim Aufbau der Korridor-Struktur: Express-Schächte werden separat indexiert; ihre `stops`-Set umfasst nur Etagen mit Sky-Lobby auf gleicher x-Spalte.
  - Neue Funktion `findRoute(home, work, rooms): MultiHopRoute` ersetzt heutiges `elevatorRoute`. Kann jetzt zurückgeben:
    - 1-hop: `[localCab]`
    - 2-hop: `[localCab → skyLobby → expressCab]`
    - 3-hop: `[localCab → skyLobbyA → expressCab → skyLobbyB → localCab2]` (mehrere Express-Strecken)
  - Wahl per Dijkstra über Korridor-Graph; Kanten-Kosten = effektive Sim-Minuten (inkl. Wartezeit-Penalty).
  - Existierende Funktionen (`commute.ts`, `happiness.ts`) konsumieren neue API.
- `corridorPopulation()` muss Sky-Lobbies als Through-Hubs zählen (sie bringen keinen eigenen Aufkommens-Druck, leiten aber Last weiter).

### Person-Sim
- `apps/web/src/pixi/person-sim.ts`:
  - `PersonRuntime`-Statemachine erweitert um `transferring` zwischen `riding` und `walking_in`.
  - Wenn die Route mehr als ein Cab nutzt: Person steigt am Sky-Lobby aus, läuft auf der Sky-Lobby-Etage zur Express-Schacht-Spalte, wartet, fährt weiter.
  - Pro Hop: einmal `walking_exit` → `waiting` → `riding`. Reuse des bestehenden Door-/Queue-Mechanismus.
  - Visualisierung: Sky-Lobby zeigt Personen-Strom sichtbar (kleine Schlangen vor jedem Schacht, animiert).

### Renderer
- `apps/web/src/pixi/room-renderer.ts`:
  - `drawSkyLobbyInterior`: hohes Atrium, Glasfront, gold-warme Beleuchtung, gegebenenfalls digitale Anzeigetafel.
  - `drawExpressShaftInterior`: Schacht in tieferem Blau-Schwarz, mit Geschwindigkeits-Streifen-Animation während Cab-Movement.
- 3D-Pfad analog in `apps/web/src/three/room-3d-furniture.ts`.

### Build-Validierung
- Express-Schacht ohne mindestens eine erreichbare Sky-Lobby auf der gleichen x-Spalte = `canPlaceRoom()` warnt mit „braucht Sky-Lobby". Erlaubt platzieren, aber Cab läuft als „kalter Schacht" (keine Routes).
- Sky-Lobby muss auf gleicher x-Spalte wie der Express-Schacht liegen UND mindestens einen lokalen Schacht in einem 4-Zellen-Radius haben (sonst ist sie eine Sackgasse).

### UI / Feedback
- Bau-Menü: neue Sub-Kategorie „Vertikal-Express" unter „Transport".
- BuildMenu-Tooltip: bei Hover auf Express-Shaft Erklärung „Hält nur an Sky-Lobbies". Bei Hover auf Sky-Lobby Erklärung „Übergang zwischen Lokal- und Express-Schächten".
- RoomDetail (Express-Schacht): zeigt verbundene Sky-Lobbies mit Floor-Indices.
- DemandHud: neuer `DemandKind: "needs-express"` triggert wenn Tower > 25 Etagen UND avg Pendelzeit > 35 min UND kein Express vorhanden.

### Save-Schema
- Schema-Bump v4 → v5 via `/save-migration`.
- Migration: triviale `// nichts zu tun` (neue Räume sind opt-in, alte Saves haben sie eben nicht).
- `gameStateSchema` muss die neuen RoomKinds nicht explizit kennen (passthrough), aber Tests durchlaufen lassen.

### Audio
- Express-Cab fährt mit anderem Sound-Hook (sanfter Whoosh statt Standard-Ding). Optional, defer auf Phase 2 dieses Plans.

## Technical approach

**Routing-Algorithmus:** Dijkstra über einen Korridor-Graph. Jeder „Knoten" ist ein (Floor, Schacht-Identifier)-Paar. Kanten:
- Innerhalb eines Schachts: vertikale Fahrt zwischen seinen Stops. Kosten ≈ Sim-Minuten = `1 + queuePenalty`.
- Innerhalb einer Sky-Lobby (gleiche Etage, anderer Schacht): horizontale Geh-Distanz. Kosten ≈ Walk-Sim-Minuten.
- Innerhalb einer normalen Etage zwischen Wohnung/Büro und Schacht: aktuelle Walking-Logik.

`O((F·S)·log(F·S))` mit F = Floors, S = Schächte. Bei 100 Floors × 5 Schächten = 500 Knoten, irrelevant.

**Backwards-compat:** Bestehende Aufrufer von `elevatorRoute(home, work, rooms)` bekommen einen Wrapper, der intern `findRoute` aufruft und das totale Minute-Sum zurückgibt. Keine UI muss sofort umgestellt werden; happiness und commute migrieren beim ersten Touch.

**Person-Sim-State:** Statt `transferring` als neuen State: einfacher Trick — beim Eintritt in `walking_in` prüft die Person, ob sie schon im Final-Room ist. Wenn nicht, Re-Plan: nächster Hop wird angefügt, Person wechselt zurück nach `walking_exit`. Hält die Statemachine simpel.

**Performance:** Routing wird per-Person nur on-demand neu berechnet (bei Spawn, bei Layout-Change, beim Hop-Übergang). Cache-Map `roomId-pair → cachedRoute` invalidiert wenn `state.rooms` Hash sich ändert.

## Acceptance criteria
- [ ] `express-shaft` und `sky-lobby` als RoomKinds, `ROOM_SPECS`-Einträge, Renderer-Motive (2D + 3D).
- [ ] Tech-Tree-Knoten `transit:express` schaltet beide frei; default locked.
- [ ] Routing wählt Express-Strecke wenn schneller; Pendelzeit für Bewohner mit Express-Zugang sinkt sichtbar (≥ 30% bei 50-Floor-Towern).
- [ ] Person-Sim animiert Sky-Lobby-Transfer (Person verlässt Lokal-Cab, läuft, wartet am Express, fährt weiter).
- [ ] `canPlaceRoom` warnt bei alleinstehendem Express-Schacht ohne Sky-Lobby.
- [ ] Demand-Card „Express-Schacht erwägen" erscheint bei großem Tower mit hoher Pendelzeit.
- [ ] Save-Migration v4 → v5 leer aber dokumentiert; bestehende Saves laden.
- [ ] Typecheck + Vitest grün; manueller Playtest: 60-Floor-Tower mit zwei Sky-Lobbies senkt avg Pendelzeit um > 25 %.

## Open questions
- **Sky-Lobby-Kapazität:** Soll sie als Wartebereich Crowding-Penalty haben (zu viele Wartende → unhappy)? Vorschlag: ja, mild — gibt Spielern einen Grund mehrere Sky-Lobbies zu bauen statt eine zentrale.
- **Mehrere Express-Linien parallel:** Erlauben oder einschränken? Vorschlag: erlauben, jede mit eigenem Sky-Lobby-Set. Macht große Türme reicher.
- **Express-Tech als Quest-Reward statt TP-Knoten?** Vorschlag: TP-Knoten — passt zum bestehenden System.
- **Visueller Spezialeffekt für Express-Cab im 2D?** Vorschlag: vertikale Speed-Streifen + leicht gestrecktes Cab während der schnellen Fahrt.
- **Sky-Lobby als Synergie-Quelle:** soll sie Shop/Restaurant in Reichweite boosten („Wartende Pendler = Laufkundschaft")? Vorschlag: ja, +10 % Rent für Shop und Cafe innerhalb 2 Etagen — koppelt an `synergies.ts`.

## Sequenz / Etappen
1. **Etappe A — Daten & Routing-Backend** (kein UI-Change nötig). Neue Raumtypen registrieren, Routing-Erweiterung, Tests in `elevator.test.ts`.
2. **Etappe B — Renderer 2D** (`drawSkyLobbyInterior`, `drawExpressShaftInterior`).
3. **Etappe C — Person-Sim Transfer-Animation**.
4. **Etappe D — Tech-Tree-Knoten + Build-Validierung + DemandHud-Karte**.
5. **Etappe E — 3D-Pfad + Audio-Hook**.

A + B sind unabhängig genug, dass sie parallel von zwei Agenten geshippt werden können.

## Links
- Bestehendes Routing: [`packages/shared/src/elevator.ts`](../../packages/shared/src/elevator.ts)
- Person-Sim: [`apps/web/src/pixi/person-sim.ts`](../../apps/web/src/pixi/person-sim.ts)
- Tech-Tree-Branch „Betrieb": [`packages/shared/src/tech-tree.ts`](../../packages/shared/src/tech-tree.ts)
- Happiness commute factor: [`packages/shared/src/happiness.ts`](../../packages/shared/src/happiness.ts)
