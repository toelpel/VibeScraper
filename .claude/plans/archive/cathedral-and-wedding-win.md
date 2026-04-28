# Cathedral + Hochzeits-Win-Condition

**Status:** Shipped (2026-04-28)
**Umfang:** M — neuer Endgame-Raum, neuer Quest-Typ, Endgame-Sequenz.

## Shipped summary
- `packages/shared/src/wedding.ts` — `WeddingState`, `findHostCathedral`, `canScheduleWedding`, `scheduleWedding`, `summarizeTower`. Konstanten WEDDING_LEAD_TIME_MIN / WEDDING_DURATION_MIN / WEDDING_GUEST_COUNT / WEDDING_PAYOUT.
- Cathedral-Raumtyp in `rooms.ts`; in BuildMenu, RoomDetail, PersonDetail, TechTreePanel, TowerCanvas referenziert.
- `apps/web/src/components/EndgameModal.vue` — Krone-Crest, Stat-Grid, "Weiterbauen"-CTA. Save trägt `completedAt`-Stempel.
- Erste Hochzeit ist Win-Condition; folgende sind wiederholbar.

## Goal
Originalgetreue 5★-End-Mechanik: Spieler bauen eine Cathedral an die Spitze ihres Towers; nach erfolgreich abgehaltener „Hochzeit" (skriptiertes Event) ist der Tower offiziell „vollendet" — mit Endgame-Bildschirm, Statistik-Übersicht und Save-Stempel.

## Why
SimTower hat einen klaren narrativen Bogen: Stern für Stern bis zum Cathedral-Wedding. Unser Spiel hört bei 5★ auf, ohne Closure. Das ist ein verschenktes Pacing-Anker und eines der ikonischsten Original-Elemente. Auch im CLAUDE.md Roadmap explizit genannt aber bisher nicht umgesetzt.

## Scope
- Neuer Raum `cathedral`:
  - 6×3, $1.5M, freischaltbar via Tech-Tree (neuer Node oder Bedingung „5★ erreicht").
  - Nur EINE Instanz pro Tower, nur auf der höchsten Etage.
  - Bespoke 2D-Render: Bunte Glasfenster, Spitzdach, Glockenturm; bei Nacht: warmes Innen-Glow + Glocken-Animation.
  - Bespoke 3D-Render: Spitzdach-Geometrie, farbige Glas-Planes, Pendant-Light.
- Neuer Quest-Typ in `quests.ts`: `host-wedding` mit Sub-Stufen:
  1. Cathedral bauen.
  2. „Brautpaar" einladen → triggert ein neues Person-Pair als Gäste.
  3. Wedding-Tag-Event: Cathedral pulsiert, Gäste strömen rein, +30 Min Sim-Zeit, dann Konfetti-Burst.
- Endgame-Modal: Statistik-Sammlung (Bau-Stunden, Tenant-Count, Mietsumme, Vibes erlebt, Skyline-Rivalen-Rang) + „Spiel abschliessen" / „Weiterspielen"-Optionen.
- Save-Stempel: `state.completedAt: Tick | null` in GameState; UI markiert vollendete Saves im SavesPanel mit Krone-Icon.
- Audio: zwei-stimmiges Glockenläuten als neuer Sound-Hook.

## Technical approach
- **Quest-Engine:** existierender `quests.ts` muss „mehrstufige" Quest unterstützen — aktuell sind alle One-Shot. Erweiterung: optionale `phases: QuestPhase[]`.
- **Brautpaar-Spawn:** in `persons.ts` neue Spezial-Rolle `wedding-guest` mit `leavesTick` = WeddingDay + 1.
- **Wedding-Day-Trigger:** spielergesteuert über Cathedral-Detail-Pane „Hochzeit ansetzen für 09:00 morgen". Ab da kann nicht mehr abgesagt werden.
- **Save-Migration:** v3→v4 (oder v4→v5 falls Underground vorher landet) ergänzt `completedAt: null`.
- **Endgame-Stats:** sind alle aus GameState ableitbar — kein neues Sub-State. Statistik-Berechnung in `progression.ts` zusammenfassen.

## Acceptance
- Cathedral baubar nach 5★, einmal pro Tower, nur ganz oben.
- Quest „Hochzeit ausrichten" erscheint, sobald Cathedral steht.
- Wedding-Event läuft sichtbar (Pulse, Gäste, Konfetti, Glocken).
- Endgame-Modal zeigt Stats; Save trägt `completedAt`-Marker; SavesPanel zeigt Krone.
- Spieler kann „Weiterspielen" wählen — Tower bleibt benutzbar, neue Saves werden weiterhin geschrieben.

## Open questions
- Mehrere Hochzeiten pro Tower? Vorschlag: erste Hochzeit ist *die* Win-Condition; danach beliebig wiederholbar als Random-Event mit kleineren Stat-Boosts.
- Sollte Cathedral Bewohnerwirkung haben (z.B. +Happiness Tower-weit)? Vorschlag: kleine Happiness-Tower-Bonus +3 dauerhaft, +10 für 1 Sim-Tag nach Hochzeit.
