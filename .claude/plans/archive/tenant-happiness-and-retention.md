# Plan: Tenant Happiness & Retention

## Status
**Shipped** (Phase 2.8 + Phase 3). `packages/shared/src/happiness.ts` mit per-Person-Score (Pendelzeit ±25, Vibe ±12, Crowding -10, Pet +5, Best-Friend +8, Annehmlichkeiten +12, Tech-Boni). Move-out-Logik: <30 für 3 Sim-Tage → 50% Auszug-Chance pro Sync mit Reason-Tag. `computeHappinessReport()` liefert Per-Faktor-Breakdown für PersonDetail/RoomDetail. Mood-Overlay (siehe eigener Plan) macht es tower-weit lesbar.

Nicht (mehr) geplant aus dem ursprünglichen Scope: Heatmap-Toggle wurde als eigener Mood-Overlay-Plan gebaut; explizite "ziehe-um-in-2-Tagen"-Warn-Toasts und Happiness-spezifische Quests wurden zugunsten der Stories-Pipeline (`stories.ts`) verworfen.

## Goal
Tenants bekommen eine **Happiness-Score** (0–100), die sich aus ihren Lebensumständen im Tower speist. Unzufriedene Tenants **ziehen aus** — Räume werden leer, Income bricht ein. Das schließt den Loop zwischen visuellen Systemen (Vibe, Commute, Events) und Spiel-Konsequenzen.

## Why
- Aktuell sind Vibe, Pendelzeit und Events *kosmetisch* — sie verändern keine Kern-Entscheidung
- Mit Retention werden diese Systeme zu **echten Constraints**: schlechte Pendelzeit = Exodus; falscher Vibe für zu viele Condos = Exodus
- Mini-Motorways-Prinzip: sichtbare Stress-Indikatoren + harte Konsequenz bei Überlast
- Gibt Named-Tenants eine **emotionale** Dimension: "Mara überlegt auszuziehen — sie braucht ein Café in der Nähe"
- Öffnet eine ganze Klasse von **reaktivem Gameplay** zwischen dem ruhigen Build-Loop

## Scope

### Happiness-Model
- `packages/shared/src/happiness.ts`
  - `computeRoomHappiness(room, state): number` → 0..100
  - Inputs:
    - **Pendelzeit** (nur für Homes): fern → Happiness ↓
    - **Vibe-Match**: wenn Tower-Vibe ≠ Tenant-Präferenz (aus Archetype ableitbar), Happiness ↓
    - **Crowding**: wenn Occupancy > 90%, Happiness ↓
    - **Amenity-Nähe**: innerhalb von 3 Etagen ein Café / Restaurant / Shop? Happiness ↑
    - **Active events**: Blackout aktiv → −20, VIP-Visit → +10 für Lobby-nahe
    - **Licht / Tageszeit**: Home aktive Stunden während Schlafzeit → ↓
  - Gewichte: anfangs gleichmäßig, später balance-tuning
  - Aggregat: `computeTowerHappiness(state): { average, distribution }`

### Archetype-Präferenzen
- Jeder Archetype (Engineer, DJ, Retiree, …) hat einen **Vibe-Preference-Vektor**
  - Engineer: Corporate+2, Tech+1
  - DJ: Bohemian+3
  - Retiree: Luxe+1, Eco+1
  - …
- Match-Score = Dot-Product zwischen Tower-Vibe und Preference
- Verschönert die Named-Tenants-Liste: jedes Individuum hat klare Bedürfnisse

### Retention-Model
- Wenn Raum-Happiness unter **40** für > 3 Sim-Tage sinkt: 30% Chance pro Tag, dass Tenant auszieht
- Auszug-Animation: Dots im Raum verschwinden langsam, Raum wird "unbelegt" markiert
- Unbelegter Raum produziert 0 Rent, nur Maintenance
- Nach 7 Sim-Tagen Leerstand: zieht neuer Tenant ein, wenn Happiness-Faktoren wieder OK
- Named Tenants bekommen **Ankündigung**: "Mara überlegt auszuziehen" als Warn-Toast 2 Tage vor tatsächlichem Auszug → Spieler hat Zeit zu reagieren

### Visuelle Kommunikation
- Per-Raum-Happiness-Indikator (opt-in via Tastatur `J`):
  - Jeder Raum bekommt einen kleinen **Farb-Ring** (grün 80+, gelb 50–80, orange 30–50, rot <30)
  - Off by default (nicht intrusive), togglebar wie ein "Wärmebild-Modus"
- News-Ticker bekommt Happiness-Lines: "Büro-Team auf Floor 5 unzufrieden — Pendelzeit zu hoch"
- Tenants-Panel zeigt ❤ / ⚠ / 💔 neben jedem Named-Tenant

### HUD
- Neue Hero-Stat im Haupt-HUD: **Durchschnittliche Happiness** (Icon + Farbe)
- Bei Happiness < 50: leichter Red-Pulse auf dem Indikator — Aufmerksamkeit ohne Nervensäge

### Recovery-Mechaniken
- Baue Café/Park in der Nähe: Amenity-Nähe-Bonus
- Reduziere Besetzung: Condo hat weniger Menschen (wenn Happiness-Feature Bidding beinhaltet)
- VIP-Visit: temporärer Happiness-Boost tower-wide
- Neue Quest: "Glücks-Offensive — bringe Tower-Happiness über 80 in 10 Tagen"

### Neue Quests
- "Zufriedene Belegschaft" — Tower-Happiness über 70
- "Rette Mara" — halte Mara H. glücklich (>60) über 5 Tage
- "Exodus verhindern" — keine Auszüge in 30 Tagen

### Save-Schema
- `GameState.roomStates?: Record<string, { happinessHistory: number[]; vacant: boolean; vacantSince: number }>`
- Save-Version bump auf v4 via `/save-migration`-Skill

## Technical approach

**Pure Functions**: Happiness berechnet sich komplett aus state, keine internen Counter. Macht Save-Size minimal und Replay deterministisch.

**Performance**: Happiness pro Raum alle 20 Ticks (nicht jeden Tick). O(rooms × factor-count) — bei 50 Räumen × 6 Faktoren × 5 Checks/sec = 1500 ops/s. Irrelevant.

**Archetype-Matching**: Preference als `Partial<Record<Vibe, number>>` speichern (wie in `vibe.ts` Weights). Dot-Product ist 5 Multiplications + Sum.

**Retention-Roll**: Seed = hash(tick, roomId), deterministic. Damit rollt Auszug im Save-Replay identisch.

**Visueller Wärmebild-Modus**: Einfach eine `Graphics`-Layer, die ein Ring pro Raum zeichnet, basierend auf Happiness. Nur gezeichnet wenn Toggle aktiv.

## Acceptance criteria
- [ ] `happiness.ts` mit `computeRoomHappiness` + `computeTowerHappiness`
- [ ] Archetype-Präferenzen definiert für alle 12 Typen
- [ ] Auszugs-Mechanik läuft: Auszüge + neuer Einzug nach Delay
- [ ] Named-Tenants bekommen **vorher** einen Warn-Toast (2 Sim-Tage Heads-up)
- [ ] Happiness-Indikator-Toggle via `J`
- [ ] Haupt-HUD zeigt Tower-Durchschnitts-Happiness
- [ ] News-Ticker ergänzt um Happiness-Nachrichten
- [ ] Mindestens 3 neue Quests bezüglich Happiness
- [ ] Save-Migration v3→v4 (oder aktuelle Version+1) passt
- [ ] Playtest: ein absichtlich kaputt gebauter Tower (Büros oben, keine Aufzüge) führt sichtbar zu Exodus + Income-Kollaps innerhalb 5 Sim-Tagen

## Open questions
- **Exodus-Härte**: Wie gnadenlos soll's sein? Vorschlag: **sanft-ermahnend** in v1 — 30% Exodus-Chance bei Happiness<40. Später via Difficulty-Slider härter.
- **Neuer-Einzug-Logik**: Zieht immer ein neuer Tenant ein? Oder muss die Happiness-Situation erst verbessert sein? Vorschlag: Erst wenn baseline Happiness-Score des Raumes im letzten Tag > 50 war.
- **Balance mit Quests**: Macht Exodus die Quest "baue 5 Büros" kaputt wenn die Büros immer wieder leer gehen? Vorschlag: Quests zählen *jemals-platziert*, nicht *aktuell belegt* — das löst den Konflikt.
- **Tastatur-Toggle vs. dauerhaft**: Wärmebild dauerhaft zeigen oder nur auf Anfrage? Vorschlag: nur auf Anfrage (Taste `J`), sonst wird die Atmosphäre zerstört.

## Links
- Memory: [project_visual_bustle.md](../projects/f--Chris--Git-SimTowerVibe/memory/project_visual_bustle.md), [project_tech_tree.md](../projects/f--Chris--Git-SimTowerVibe/memory/project_tech_tree.md)
- Existierende Named-Tenants: `packages/shared/src/named-tenants.ts`
- Existierender Vibe: `packages/shared/src/vibe.ts`
- Commute: `packages/shared/src/commute.ts`
