# Plan: Campaign & Daily Challenges

## Status
Not started · gibt dem Spiel Struktur jenseits der Sandbox, stark für Replayability

## Goal
Neben dem freien Sandbox-Modus zwei neue Spielmodi:
1. **Campaign** — 8 handgefertigte Szenarien, jedes mit eigener Ausgangslage, eigenen Constraints und narrativer Setup-Story
2. **Daily Challenge** — täglich wechselnde seed-basierte Herausforderung mit Ziel-Score und (später) optionalem Leaderboard

## Why
- Sandbox ist toll, aber **endlich**, wenn man die Mechaniken durch hat — Kampagne gibt *neuen* Kontext
- Scenarios forcieren kreative Lösungen: "Nur 4 Zellen breit", "Starte mit 500k", "Ein Stockwerk ist gesperrt"
- Daily gibt einen **wiederkehrenden Grund** zurückzukommen — einer der stärksten Retention-Hebel in modernen Indie-Games (Balatro, Mini Motorways, Chess.com)
- Erzählerische Mikro-Stories geben dem Spiel *Identität* über reine Mechanik hinaus

## Scope

### Campaign-Struktur
- `packages/shared/src/campaign.ts`
  - `Scenario`-Interface: `id`, `title`, `intro: string[]` (narrative paragraphs), `setup: ScenarioSetup`, `objectives: ScenarioObjective[]`, `epilogue?: string`
  - `ScenarioSetup`: Initial-State-Overrides
    - `startingCash?: number`
    - `startingRooms?: PlacedRoom[]`
    - `lockedCells?: { floor: number; x: number; width: number; height: number }[]` — Zonen die nicht bebaut werden können
    - `bannedKinds?: RoomKind[]` — Raum-Typen verboten
    - `maxFootprintWidth?: number` — maximale horizontale Ausdehnung
    - `startingTick?: number`, `startingSeason?: Season`
    - `timeLimitDays?: number`
    - `startingVibeBias?: Partial<Record<Vibe, number>>` — Startzustand Richtung bestimmter Vibe
  - `ScenarioObjective`:
    - `kind: "reach-stars" | "reach-cash" | "survive-days" | "host-event" | "achieve-happiness" | ...`
    - Display-Text
    - Done-Check-Function
  - Scenarios werden exportiert als `SCENARIOS: Scenario[]`

### 8 Initial-Scenarios

1. **Die Erbschaft** (Tutorial-ähnlich) — Start mit einem heruntergekommenen 10-Floor-Tower bei 300k Cash. Ziel: wieder zu 3★.
2. **Der Fußabdruck** — Nur 4 Zellen Breite erlaubt. Ziel: 5★ — zwingt vertikale Kompression.
3. **Der stille Partner** — Floor 5 ist permanent gesperrt (für narrative Gründe — "da wohnt der Vermieter"). Ziel: 4★ trotzdem.
4. **Das Wochenend-Imperium** — Starte mit Party-Hall + Cinema + Restaurants, aber Büros + Condos sind **verboten**. Ziel: 500k Cash in 30 Tagen — funktioniert nur über Wochenend-Tourismus.
5. **Die grüne Wende** — Alle fossilen Raumkinds (Datacenter, Parkhaus — wenn's gibt) kosten doppelt. Rooftop-Gardens + EV-Charger + Eco-Rooms sind Stammkunden. Ziel: 4★ mit Eco-Vibe.
6. **Das Erdbeben** — Tag 7 gibt's ein garantiertes Erdbeben-Event (in diesem Scenario implementiert), das 30% der Räume beschädigt. Ziel: überleben + wiederaufbauen + 3★.
7. **Die Kathedrale in der Wüste** — Extreme Hitzewelle-Saison-Dauer-Modifier; alle paar Tage Heatwave-Event. Ziel: Cathedral bauen und 1 Hochzeit hosten.
8. **Der erste von seiner Art** — Sandbox-Variante ohne Rivals, ohne Quests, aber mit einem permanenten 2× Income-Boost. Für Spieler, die einfach kreativ bauen wollen.

### Daily Challenge
- `packages/shared/src/daily-challenge.ts`
  - Seed = YYYY-MM-DD als Integer
  - Generiert aus dem Seed:
    - Einen aus 5 Scenario-Templates (härte Randomization der Parameter)
    - Spezifische Ziele (Score-basiert)
    - Ein Thema-Vibe (e.g. "Today's theme: **Luxe rush**")
  - Ziel-Score: komplexe Formel aus Star-Rating × verbleibende Zeit × Vibe-Pureness × Happiness
  - Daily ist **fixed** für 24h — jeder Spieler bekommt das gleiche Setup weltweit (falls später Multiplayer-Leaderboard)

### Modus-Auswahl am Start-Screen
- Start-Screen erhält drei Optionen statt bisher eine (primär + 2 secondary):
  - **Neuer Tower** (Sandbox, bestehend)
  - **Kampagne** → Scenarios-Liste mit Titel, Intro-Snippet, Best-Run-Meta
  - **Daily Challenge** → aktuelles Daily, countdown bis zum nächsten, Personal-Best
- Under-the-hood: Modus wird als Feld im Save gespeichert (`mode: "sandbox" | "campaign" | "daily"`)

### Objective-UI
- Wenn ein Scenario läuft, wird das Quests-Panel durch ein **Scenario-Panel** ersetzt:
  - Intro-Story oben (aufklappbar)
  - Objectives mit Checkboxes + Progress
  - "Gib auf"-Button
  - Timer wenn Time-Limit gesetzt
- Nach Completion: Epilog-Modal + Rank-Badge ("Silber", "Gold" je nach Score)

### Narrative Voice
- Intro-Texte in Chris's Stil: knapp, atmosphärisch, leicht augenzwinkernd
- Beispiel Scenario 1 Intro:
  > "Tante Greta ist gestorben. Sie hinterlässt dir ein Hochhaus in Randlage, drei Monate Miete im Rückstand, und einen Brief: 'Mach was draus.' Die Türen klemmen. Der Lift riecht nach Motorenöl. Im Lobby-Aquarium treibt ein Goldfisch an der Oberfläche."
- Texte liegen in einem i18n-ready-Struct (DE zuerst, EN später).

### Scenario-Leaderboards (optional v2)
- Lokale Best-Runs pro Scenario in localStorage
- Server-Side-Leaderboard über `/api/leaderboard/:scenarioId` wenn Auth existiert

### Save-Integration
- Scenarios bekommen eigene `owner`-Flags im Save (damit sie nicht als "normale" Saves in der Liste erscheinen)
- Optional: eigene DB-Tabelle oder `owner`-Prefix wie `scenario:heritage:{playerId}`

## Technical approach

**Scenario-Runner**: Wir brauchen keine dedizierte Engine — ein Scenario ist nur ein `ScenarioSetup` der auf `createInitialState` angewandt wird plus Objectives die den bestehenden Quest-Mechanismus imitieren (gleiche Check-Function-Signatur wie `isQuestComplete`).

**Constraint-Enforcement**: `bannedKinds` und `lockedCells` fließen in `BuildStore.collides()` und `BuildStore.isUnlocked()` ein. Kleiner Diff.

**Time-Limit**: Beim `clock.tick` wenn `scenario.timeLimitDays` gesetzt und erreicht → Scenario End-Modal (Erfolg oder Failure je nach Objectives).

**Daily-Determinismus**: Date-basiertes Seed → `mulberry32`-RNG → Parameter-Auswahl aus festgelegten Pools.

**Intro-Text**: Simple Vue-Modal mit fade-in. Keine Typewriter-Effekte (wäre nice, aber out-of-scope).

## Acceptance criteria
- [ ] `campaign.ts` mit 8 Scenarios + Objective-Logik
- [ ] `daily-challenge.ts` mit deterministischem Tages-Setup
- [ ] Start-Screen-UI bietet alle 3 Modi
- [ ] Scenarios-Liste-Panel mit Titel, Intro-Snippet, Status (Not-tried / Silver / Gold / Platinum)
- [ ] Scenario-Panel ersetzt Quests-Panel während eines Scenarios
- [ ] Intro + Epilog als Modal mit Chris's Stil-Narrative
- [ ] Constraint-Enforcement: bannedKinds, lockedCells, maxFootprintWidth wirken
- [ ] Mindestens 2 Scenarios vollständig durchspielbar (Heritage + Fußabdruck) — Playtest
- [ ] Daily lädt beim Start-Screen mit Date-basiertem Seed
- [ ] Local-Best-Runs persistieren

## Open questions
- **Scenario-Rewards**: Sollen Scenarios Tech-Punkte bringen (zugänglich in neuen Sandbox-Saves)? Vorschlag: Ja — Scenarios als Tutorials + Meta-Progression-Drip.
- **Difficulty-Levels pro Scenario**: Easy / Normal / Hard? Vorschlag: Nein in v1, Setups sind als-ist balanced.
- **Intros Auto-Skip bei Zweit-Run**: Ja, mit "Intro nochmal lesen"-Button.
- **Narrative-Sprache**: nur DE in v1? Vorschlag: Ja, EN für v2.
- **Daily ohne Login auch gescort?**: localStorage-only = ja. Server-Leaderboards = später.

## Links
- Memory: [project_tech_tree.md](../projects/f--Chris--Git-SimTowerVibe/memory/project_tech_tree.md) (Tech-Tree-Belohnung für Scenarios)
- Quest-System als Technik-Basis: `packages/shared/src/quests.ts`
- Game-State-Setup: `packages/shared/src/game-state.ts` → `createInitialState`
- Start-Screen: `apps/web/src/screens/StartScreen.vue`
