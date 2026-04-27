# Plan: Tech-Tree mit Quest-Punkten

## Status
**Shipped** (Phase 3.1, 2026-04). 60 Nodes in 6 Branches, SVG-DAG-Panel mit Hotkey `T`, Quest-/Star-TP-Vergabe, Tech-Effekte (`unlock-room`, `rent-mul`, `maint-mul`, `cost-mul`, `happiness-bonus`, `happiness-tower`, `pet-rate`) in Economy & Happiness. Save-Schema v2→v3 inkl. Catch-up-Migration. Code: `packages/shared/src/tech-tree.ts`, `apps/web/src/components/TechTreePanel.vue`.

## Goal
Ersetze das binäre Star-Tier-Gating durch einen echten Tech-Tree. Spieler verdienen Tech-Punkte durch Quests und Star-Milestones, geben sie in einem DAG aus verzweigten Nodes aus — Nodes schalten Räume oder passive Benefits frei.

## Why
- **Agency** — der Spieler wählt aktiv, wohin sich sein Tower entwickelt (Commerce-, Wohn-, Tech-, Hospitality-, Eco-, Kultur-Pfad)
- **Replayability** — unterschiedliche Build-Orders = unterschiedliche Runs
- **Quest-Payoff** — Quests zahlen dann nicht nur Cash, sondern eine strategische Ressource
- **Differenziator** vom Original — SimTower hatte diese Tiefe nicht, passt aber zum Zeitgeist (Frostpunk, Terra Nil, Dorfromantik haben alle variable Progression)

## Scope

### Daten
- `packages/shared/src/tech-tree.ts`
  - `TechNode`-Interface: `id`, `title`, `blurb`, `cost` (Tech-Punkte), `category` ("commerce"|"residential"|"hospitality"|"tech"|"culture"|"sustainability"), `requires: string[]` (vorausgesetzte Nodes), `effect`
  - `TechEffect`-Union:
    - `{ kind: "unlock-room"; room: RoomKind }`
    - `{ kind: "rent-multiplier"; rooms: RoomKind[]; mul: number }`
    - `{ kind: "maintenance-reduction"; mul: number }`
    - `{ kind: "elevator-speed"; mul: number }`
    - `{ kind: "event-chance"; kind: EventKind; delta: number }`
    - `{ kind: "starting-cash-bonus"; amount: number }` (für NG+)
  - `TECH_NODES`-Array (~30 Nodes initial, 6 Branches × ~5 Nodes)
  - `isNodeAvailable(nodeId, unlockedNodes): boolean`
  - `applyTechEffects(state): DerivedTechBonuses` — aggregiert aktive Boni für Economy-Hook

### State
- `GameState` erweitern um `techPoints: number`, `unlockedNodes: string[]`
- `createInitialState` setzt beides auf 0 / `[]`
- Save-Schema Update via `/save-migration`-Skill:
  - Bump `SAVE_SCHEMA_VERSION` → 2
  - Migration v1→v2: Felder mit Defaults hinzufügen
  - Test

### Rewards
- `Quest.techPointsReward?: number` dazunehmen, jede existierende Quest mit 1–5 TP fütterrn
- Star-Milestones geben 10 TP pro Stern
- Beim Vergeben: Toast + Partikel-Burst (Effekt existiert schon)

### Integration in Economy
- `computeIncomeForTick` nimmt den aggregierten Tech-Bonus-Struct mit:
  - Rent-Multipliers wirken per-Kind
  - Maintenance-Reduction wirkt global
  - Rundung am Ende

### Integration in Elevator
- `redrawElevators()` liest `elevatorSpeedMul` und passt Cycle-ms an

### Integration in Events
- `maybeTriggerEvent` liest `event-chance`-Deltas und biased die Wahl

### Unlock-Gating ersetzen
- `isUnlocked(roomKind)` in BuildStore prüft:
  - Wenn der Raum in einem Tech-Node steckt → `unlockedNodes` abfragen
  - Sonst Fallback auf das bisherige `minStars`
- ROOM_SPECS behält `minStars` vorerst als Backup / für Rooms ohne Tech-Node

### UI
- `apps/web/src/components/TechTreePanel.vue` — Full-Screen-Modal (wie Saves-Panel), öffnet über neuen HUD-Button oder Taste `T`
  - Links: Tech-Punkte-Counter, Legend (Farbe pro Category)
  - Mitte: DAG-Layout, Nodes als Cards mit Kosten / Beschreibung / Effekt
  - Node-States: locked (gefüllt dunkel, requires hervorgehoben), available (Gold-Rand), owned (grüner Haken), not-affordable (gedämpft)
  - Klick auf verfügbaren Node → Confirm → Punkte abziehen, `unlockedNodes` erweitern, Confetti, Toast
  - Hover-Preview: welche Räume / Boni freigeschaltet werden
- Kleines Tech-Punkte-Chip oben im Haupt-HUD: `▲ 14 TP`
- Layout: nicht versuchen Auto-Layout. Node-Positionen werden im Array vorgegeben (x, y Grid-Koordinaten).

### Save-Tests
- Round-trip: initial → TP verdienen → Node freischalten → save → load → Node noch freigeschaltet
- Migration v1-Save → v2 korrekt aufgefüllt

## Technical approach

**DAG-Rendering**: Zwei Möglichkeiten:
1. **SVG** in Vue — flexibel, pan/zoom-fähig, gut für Linien zwischen Nodes
2. **CSS-Grid mit absoluten Positionen** — einfacher, reichen ~30 Nodes

Empfehlung: **SVG**, weil wir (a) die Verbindungslinien sauber rendern wollen, (b) pan/zoom später ergänzen können, (c) das UI so mit Stand von 2026 wirkt.

**Node-Autor-Pattern**: Starte mit einer handgepflegten Liste im Code. Wenn Tree auf 60+ wächst, eventuell in JSON auslagern.

**State-Propagation in Pixi**: Tech-Boni fließen in derived stats, nicht in state. `computeIncomeForTick(rooms, tick, bonuses)` bekommt ein neues Argument. Bonus-Struct wird in Pinia-Getter berechnet und beim Tick rein-injiziert.

## Acceptance criteria
- [ ] `tech-tree.ts` mit 30 Nodes in 6 Branches, Typen + `TECH_NODES`-Liste + Availability-Check
- [ ] Save-Schema v2 mit Migration + Test
- [ ] Quest-Rewards geben zusätzlich TP
- [ ] `TechTreePanel.vue` mit SVG-DAG, funktionsfähigem Unlock-Flow
- [ ] Mindestens 3 Effect-Typen (unlock-room, rent-multiplier, elevator-speed) durchgängig in Economy/Renderer integriert
- [ ] Toast + Konfetti beim Unlock
- [ ] `T` als Tastenkürzel in HelpModal
- [ ] Typecheck grün; Playthrough zeigt Tree + Unlock + funktionierenden Effekt
- [ ] Dokumentiert in CLAUDE.md Roadmap und README

## Open questions
- **Rückgängigmachen**: Sollen Nodes re-rollable sein (Respec gegen Cash)? Vorschlag: nein in v1, später NG+-Feature.
- **Visuelle Branch-Farben**: pro Category eigene Gold-Gradient-Variante? (Commerce blau, Kultur violett, Eco grün, …) Vorschlag: ja — matcht Vibe-Farben.
- **Progression-Feintuning**: Wie viele TP pro Quest/Star? Initial: Quests 2–5 TP, Stars 10 TP, ~30 Nodes × durchschnittlich 3 TP = ~90 TP-Budget für komplette Tree-Clearance. Playtesten.
- **UI-Platz**: Reicht ein Modal oder soll Tech-Tree ein dockable Panel werden? Vorschlag: Modal (wie Start-Screen-Saves-Panel).

## Links
- Memory: [project_tech_tree.md](../projects/f--Chris--Git-SimTowerVibe/memory/project_tech_tree.md)
- Existierende Quests: `packages/shared/src/quests.ts`
- Effects-Store (für Konfetti bei Unlock): `apps/web/src/stores/effects.ts`
- Vibes-Farben als Category-Referenz: `packages/shared/src/vibe.ts` → `VIBE_META`
