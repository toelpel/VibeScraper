# Mood-Overlay (Stimmungs-Heatmap)

**Status:** **Shipped** (2026-04). Hotkey `M` toggelt das Overlay, Persistenz in localStorage via `useUiStore.visualOptions.mood`, `redrawMoodOverlay()` in `game-scene.ts`, `roomMeanHappiness()` in `packages/shared/src/happiness.ts`. HelpModal listet `M`.
**Umfang:** S — neuer Visual-Toggle, ein Render-Pass, ein UI-Knopf.

## Goal
Ein zuschaltbarer Render-Modus, der jeden bewohnten Raum nach mittlerer Bewohner-Zufriedenheit einfärbt: rot < 40, gelb 40–70, grün > 70. Räume ohne Personen bleiben neutral-grau-getönt.

## Why
Im Original-SimTower ist die Mood-Heatmap einer der mächtigsten Diagnose-Modi: ein Klick und der Spieler sieht *sofort*, wo Probleme stecken. Wir haben mit `computeHappinessReport` bereits eine sehr feine Per-Person-Berechnung — sie wird aktuell aber nur in zwei Detail-Panels (PersonDetail, RoomDetail) sichtbar. Auf Stack-Ebene fehlt ein „Was ist gerade kaputt?"-View. Phase 2.8 hat genau dafür die Datenbasis geliefert; das Overlay zieht sie ins Bild.

## Scope
- Neue `mood: boolean` Option in `useUiStore.visualOptions` mit localStorage-Persistenz.
- Neuer Toggle-Button in der „Detail"-Gruppe von `VisualOptionsHud.vue` (Icon `♥`, Hotkey `M`).
- Neuer Render-Pass in `game-scene.ts`: `redrawMoodOverlay()` zeichnet pro Raum ein farbgetöntes Rechteck plus dünnen Außenrahmen.
- Hilfsfunktion in `packages/shared/src/happiness.ts`: `roomMeanHappiness(room, persons)` (Mittelwert über alle Personen, deren `homeRoomId` oder `workRoomId` der Raum ist; null falls keine).
- Farblogik: 0–39 → `#e8615a` (rot), 40–69 → `#f5c451` (gelb), 70–100 → `#9de6a8` (grün); null → `rgba(255,255,255,0.05)` (neutral).
- Alpha 0.35–0.45 damit Innenraum-Details noch durchschimmern.
- Optional: kleines Score-Badge oberhalb des Raums bei Zoom > 1.5 mit dem Mittelwert.

## Technical approach

1. **Shared:** `roomMeanHappiness(room: PlacedRoom, persons: Person[]): number | null` in `happiness.ts` ergänzen. Reine Funktion, keine GameState-Abhängigkeit.
2. **UI-Store:** `mood` zu `VisualOptions` hinzufügen, default `false`.
3. **VisualOptionsHud:** Eintrag in „Detail"-Gruppe + Tooltip „Stimmungs-Heatmap (M)".
4. **Game-Scene:**
   - Neue `Graphics`-Instanz `moodOverlay`, in den World-Layer-Stack ZWISCHEN `roomsOverlay` und `synergyHints` (oder direkt nach `rooms`/`rimLight`).
   - `redrawMoodOverlay()` wird im Tick aufgerufen, aber nur wenn `visuals.mood === true` UND `state.persons` sich geändert hat ODER alle ~30 Sim-Minuten (Dirty-Flag).
   - Zeichnet pro Raum einen Halo-Stroke + Innen-Tint, kein Innenraum-Detail.
5. **Hotkey:** `M` in `App.vue` oder `useGlobalKeybinds` (siehe HelpModal-Integration), schaltet `ui.toggleVisualOption('mood')`.
6. **HelpModal:** Mood-Toggle in die Tasten-Liste aufnehmen.
7. **Tutorial-Schritt (optional Phase 4):** Step 5 „Stimmung prüfen" — kann hier weggelassen werden.

## Acceptance
- `M` toggelt das Overlay und persistiert in localStorage.
- Räume mit unzufriedenen Bewohnern (<40) leuchten klar rot, ohne dass die Innenraum-Detail-Arbeit verschwindet.
- Räume ohne Personen (Treppe, Aufzug, Lager) erscheinen dezent grau, nicht falsch grün.
- Performance: Pass läuft nur wenn aktiv; bei 100+ Räumen kein spürbarer FPS-Drop (Dirty-Flag throttled).
- Type-check + bestehende Vitest-Suite grün.

## Open questions
- Sollten Aufzüge und Treppen in Bezug auf „Pendelzeit-Belastung" eingefärbt werden statt grau? (Idee: durchschnittliche Wartezeit über sie laufender Personen) → vermutlich Phase 4, wenn `person-sim`-Telemetrie reicht.
- Score-Badge zeigen ja/nein? Vorschlag: erst bei Zoom > 1.5 einblenden, sonst clutter-frei lassen.
