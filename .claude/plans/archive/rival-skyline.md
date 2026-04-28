# Plan: Rival Skyline — AI-gesteuerte Nachbar-Tower

## Status
**Shipped** (2026-04-28) — Rivals + Panel + Events + Metropolis-View live.

### Shipped pieces
- **Datenmodell + Growth-Sim** — `packages/shared/src/rivals.ts`: `RivalTower`, `getRivals(seed, tick, playerStars)` deterministisch, `RIVAL_NAMES` kuratiert (7 Namen), `VIBE_TINT` mit per-Vibe-Farbpalette. Renderer in `apps/web/src/pixi/skyline-rivals.ts`: per-Vibe-Window-Color-Temperatures (corporate/luxe/eco/gritty/bohemian), gestaffelte Crown-Geometrie, Scaffold + Crane-Swing während mid-growth, Top-Glow-Akzent.
- **Skyline-Rivalen-Panel** — `apps/web/src/components/RivalsPanel.vue`: bottom-left toggle, sortierte Liste mit Vibe-Dot, Growth-Bar, Etagen + %.
- **Rival-driven Events** (2026-04-28) — `packages/shared/src/events.ts` `EventKind` um `rival-poach` / `rival-disaster` / `rival-milestone` erweitert. `maybeTriggerRivalEvent(tick, seed, playerStars, persons, activeCount)` läuft auf der gleichen 240-min-Cadence wie reguläre Events: deterministischer Milestone-Check (Star-Schwelle bei growth 0.18/0.40/0.65/0.85), stochastischer Disaster (rare, +18% towerMul für 30 sim-min, late-game biased), stochastischer Poach (named Person als flavour, 240 sim-min Toast). Im `apps/web/src/stores/game.ts` ticker als zweiter Roll nach `maybeTriggerEvent` integriert (gleiches activeCount-Budget). `NewsTicker.vue` echo't rival-Events in den Ticker.
- **Metropolis-View** (2026-04-28) — `apps/web/src/pixi/game-scene.ts`: Shift+M zoomed temporär auf 0.3 raus, stash't den Camera-State, easet via existing focusTarget-Mechanik + neuer `zoomTarget`-Ease. Screen-space `metropolisLayer` mit Pixi.Text-Labels (Tower-Name + Star-Glyph) über jedem Rival + dem Spieler-Turm; goldener Frame + "METROPOLIS · Esc oder Shift+M zurück"-Hint oben. Pan/Zoom-Keys werden während aktiver View geschluckt. Esc oder Shift+M kehren zur stashed Camera zurück. `useUiStore.metropolisView` mirrort den Flag für künftige HUD-Dimm-Logik. `GameScene.toggleMetropolisView()` exposed für externe Trigger. Help-Modal mit Shift+M-Eintrag.

## Goal
Die parallax Skyline im Hintergrund wird **lebendig**: 2–3 KI-Tower wachsen über die Zeit mit, haben eigenen Charakter, konkurrieren um Tenants, und können via einem zoomed-out **Skyline-View** inspiziert werden. Spät im Spiel wird die Stadt zur **Bühne eines Vertikal-Kampfes**.

## Why
- Die Hintergrund-Skyline ist aktuell reine Atmosphäre — ohne Story
- Late-Game-Spieler brauchen eine *Rivalin*: ohne Gegner kippt Sandbox schnell ins Schale
- Klassische Sim-Fans erinnern sich an A-Train / Simutrans Rival-Dynamik — wenig Spiele haben das heute
- **Skyline-View** als Panorama-Ansicht ist ein echter WOW-Moment — du siehst deine Kreation in einem größeren Kontext
- Öffnet narrative Hooks: "Das Metro-Hotel gegenüber hat Mara abgeworben" → emotional

## Scope

### Rival-Tower-Datenmodell
- `packages/shared/src/rivals.ts`
  - `RivalTower`-Interface: `id`, `name` (z. B. "Aurelius Heights", "Kodama Spire"), `vibe: Vibe`, `stars`, `heightFloors`, `roomMix: Record<RoomKind, number>`, `reputation: number` (0..100)
  - `RIVAL_NAMES`-Pool: 12–15 cinematische Namen mit Art-Deco-Vibe
  - `createRivals(seed, count): RivalTower[]` — deterministisch pro Save-Seed
  - `simulateRivalTick(rival, tick, playerTower): RivalTower` — pure, returns updated rival

### Rival-Growth-Simulation
- Jeder Rival wächst langsam: pro Sim-Tag +0.1 Stock, hin und wieder +1 Star, abhängig von Reputation
- Reputation steigt wenn: eigener Vibe stark ausgeprägt (> 20 Punkte), kein Event aktiv, Rival hat Amenities
- Rivals können via **stochastischen Events** den Spieler treffen:
  - **Tenant-Abwerbung**: Ein Named-Tenant vom Spieler zieht zum Rival — Spieler bekommt Warn-Toast + 3 Tage Zeit zum Gegenangebot
  - **Stern-Milestone**: Rival erreicht 3★ / 4★ / 5★ — öffentliche Notiz im News-Ticker
  - **Katastrophe beim Rival**: Rival hat Brand / Blackout → Rival-Tenants suchen Asyl → Spieler bekommt temporären Zuzugs-Boost
- Tick-Rate: Rivals updaten alle 60 Sim-Minuten

### Skyline-View-Modus
- Taste `Shift+M` für "Metropolis-View"
- Animation: Kamera zoomt über ~900ms auf `zoom: 0.3` und pant zur Mitte aller Tower
- Render: alle Tower (Spieler + Rivals) sichtbar nebeneinander
- Overlay: Name + Stars + Reputation-Bar pro Tower
- Klick auf Rival-Tower → Rival-Info-Dialog:
  - Vibe, Stars, Raum-Mix-Doughnut, Reputation, Rivalitäts-Status
  - "Bewerbungs-Pakete schicken" Action: $100k für +5 Happiness bei eigenen Tenants (kleiner Gegenzug gegen Abwerbung)
- Normalansicht zurück via `Esc` oder nochmaliger `Shift+M`

### Visuelle Integration in die Parallax-Skyline
- Aktuell: parallax-Layer mit zufällig generierten Silhouetten
- Neu: 2–3 **benannte** Silhouetten in der Skyline werden als die Rivals dargestellt, mit:
  - Lichterfenstern in *ihrer* Vibe-Farbe
  - Beacon oben (wie der Player-Tower)
  - Wachsen sichtbar über die Zeit (mehr Etagen rendern)
- Positionen: fix in der Mid-City-Schicht, z. B. 30%, 65%, 85% horizontal

### Game-Events die von Rivals triggern
- `WorldEvent` um neue Kinds erweitern:
  - `rival-poach` — Rival klaut Tenant
  - `rival-disaster` — Rival in Not, Refugees kommen
  - `rival-milestone` — Rival erreicht Stern
- Fließen durch bestehendes Event-System durch (Toast + News-Ticker)

### Balancing
- Rivals sollen **spannend**, aber nicht **unfair** sein
- Anfangs sind sie langsamer als der Spieler — Rivale erreicht 2★ etwa bei Spieler-3★
- Ab Spieler-4★: Rivals können gleichauf sein → echte Rivalität
- Reputation-Decay wenn Spieler besser wird (Rivals hinken)
- Schwierigkeits-Option (siehe Campaign-Plan): "Harde Rivalen"

### Save-Schema
- `GameState.rivals?: RivalTower[]` — serialisierbar, pure-Daten
- Save-Version bumpen
- Initial-Rivals werden bei `createInitialState` (oder beim ersten Tick wenn seed verfügbar) generiert

### HUD-Integration
- Neues kleines Chip im Haupt-HUD: "🏙 3 Rivals" — click öffnet Skyline-View
- Optional: Reputations-Ranking als Mini-Leaderboard

## Technical approach

**Pure Rival-Sim**: Wie bei Saison/Happiness — alles aus Seed + Tick ableitbar, keine heimlichen States. Macht Saves klein und Replays deterministisch.

**Parallax-Integration**: In `start-screen-scene.ts` und game-scene's skylineMid-Container existieren bereits Building-Graphics. Wir injizieren an bestimmten x-Positionen "geskriptete" Buildings, deren Höhe/Fensterfarbe aus dem Rival-State kommt. Die restlichen Silhouetten bleiben zufällig.

**Skyline-View**: Ein neuer Camera-Modus. Wir ändern nicht die existierende Kamera-State, sondern legen einen temporären Target-Zoom + Pan drüber, ähnlich dem Focus-Target aus dem Camera-Focus-Feature. Zurücksetzen beim Exit.

**Rival-Name-Generator**: Nicht prozedural. Hand-kuratierte Liste von 15 Namen gibt mehr Charakter als "Tower-73-B".

## Acceptance criteria
- [ ] `rivals.ts` mit Datenmodell, Growth-Sim, Name-Pool
- [ ] 2–3 Rivals werden pro Save erzeugt, deterministisch aus Seed
- [ ] Rivals wachsen sichtbar in der Parallax-Skyline (Höhe, Stars, Vibe-Farben)
- [ ] Mindestens 2 Rival-driven Events (poach, milestone)
- [ ] Skyline-View via `Shift+M`: smoothes Zoom-out, Tower-Info-Overlay
- [ ] Rival-Info-Dialog mit Stats + Poach-Counter-Action
- [ ] Save-Migration passt
- [ ] Playtest: Im Spätspiel fühlt sich die Stadt bevölkert an — Rivale tun Dinge

## Open questions
- **Nur visuell oder interagierbar?**: Vorschlag: v1 interagierbar (Poach + Counter), v2 mit echter Marktkonkurrenz.
- **Wenn Spieler 5★ erreicht hat, sollen Rivale Nachziehen?**: Vorschlag: Ja — Rivale können auch 5★ erreichen. Öffnet "Best-of-City"-Endgame.
- **Rival-Tower auch aus echten anderen Spieler-Saves?**: Online-Social-Feature. Nice, aber hoher Aufwand — in Phase 4+ ansiedeln.
- **Wie viele Rivals ideal?**: 3 ist Startpunkt. Wenn sich repetitive anfühlt, weniger. Wenn es leer wirkt, mehr (bis 5).

## Links
- Memory: [project_visual_bustle.md](../projects/f--Chris--Git-SimTowerVibe/memory/project_visual_bustle.md)
- Existierende Skyline: `apps/web/src/pixi/game-scene.ts` → skylineFar / skylineMid
- Named-Tenants (für Poach-Targets): `packages/shared/src/named-tenants.ts`
- Events-System: `packages/shared/src/events.ts`
