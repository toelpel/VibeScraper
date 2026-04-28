# Mini-Stack-Map (Late-Game-Navigation)

**Status:** Shipped (2026-04-28)
**Umfang:** S — neue HUD-Komponente.

## Shipped summary
- `apps/web/src/components/MiniStackMap.vue` — Vue + DOM-Strip (kein zweites Pixi-Canvas), 26×540 px, rechts mittig.
- Per-Floor-Streifen eingefärbt nach dominanter Raumkategorie (residential/work/leisure/service/transport/wellness/iconic).
- Modus-Toggle KAT/MOOD: Mood-Modus färbt Floors nach mittlerer Bewohner-Happiness (rot/gold/grün).
- Klick + Drag entlang der Karte → `ui.requestFloorFocus(floor)` → `scene.focusFloor(...)` (vertikal-only).
- Live-Viewport-Indikator: `useUiStore.cameraView` wird von `game-scene.ts`'s tickerFn ~10×/s gepusht (`onCameraView` callback).
- Hidden im 3D-Modus und unter 6 Floors (Map dann redundant).
- Slidet seitlich, wenn der Build-Menu kollabiert ist.

## Goal
Ein 1px-pro-Stockwerk schmaler vertikaler Streifen unten rechts (oder oben rechts), der den ganzen Tower zeigt: jede Etage als 1-2px-Linie, eingefärbt nach dominanter Raumkategorie oder Mood (toggleable). Klick auf eine Floor-Linie zentriert die Kamera dorthin.

## Why
Bei 50+ Stockwerken wird Up/Down-Pan ermüdend. Im Original war die Mini-Map ein zentrales Late-Game-Tool. Wir haben heute keine Übersicht — der Spieler muss raus-zoomen, sich orientieren, wieder rein-zoomen. Eine permanente kleine Karte rechts löst das ohne den Hauptview zu kompromittieren.

## Scope
- Neue Component `MiniStackMap.vue` — Pixi-Mini-Application oder pures CSS/SVG (siehe Approach).
- Höhe: ~ Viewport-Höhe minus HUD-Padding (≈ 600 px), Breite: 24 px.
- Pro Floor: 1-2px-Linie + Farbstreifen für die wichtigste Raumkategorie auf diesem Floor (residential = warm-orange, commercial = blau, transport = grau, entertainment = lila usw.).
- Toggle „Modus": Kategorie / Mood / Beleuchtung (bei Nacht: lit-windows-Histogramm).
- Aktueller Kamera-Viewport: dünner Goldrahmen über dem sichtbaren Floor-Range, beweglich.
- Klick auf Floor: `scene.focusWorld(0, -floor * FLOOR_PX)`.
- Drag entlang Karte: kontinuierliches Pannen.
- In Stack-Density-Mode (Plan #3) automatisch versteckt — redundant.

## Technical approach
- **Variante A — Pixi-Mini-App:** eigenes kleines Canvas mit eigener Pixi-Application. Konsistent zur Hauptszene. Overhead: zweite Init.
- **Variante B — Pures Vue + SVG:** `<svg viewBox="0 0 24 800">`, eine `<rect>` pro Floor, Farbe aus reaktivem Computed. Vorteil: keine zweite Pixi-Instanz, perfekte Skalierbarkeit.
- Vorschlag: B, 80 Floors → 80 SVG-Rects ist trivial.
- Reaktivität: berechne Per-Floor-Kategorie-Map als `computed(() => ...)` aus `game.state.rooms`. Nur bei Layout-Änderung neu berechnet.
- Mood-Mode: nutzt `roomMeanHappiness` aus Plan #1 (Dependency dort).
- Klick-Handler: `(e) => { const floor = Math.floor((e.offsetY / svgHeight) * 80); scene.focusWorld(...) }` — bracucht eine Brücke zur GameScene-API; aktuell exportiert `TowerCanvas.vue` keine focusWorld-Methode an Vue-Geschwister. Lösung: in `useUiStore` ein `requestFocus(floor)`-Action, die `TowerCanvas.vue` per `watch` konsumiert.

## Acceptance
- Mini-Stack-Map ist permanent rechts oben sichtbar, ~24×600 px.
- Klick-Navigation funktioniert smooth (existierender focusWorld-Easing).
- Viewport-Indicator bewegt sich live mit Kamera.
- Performance: keine spürbare Last (SVG-DOM-Updates < 1ms bei 80 Floors).
- Toggle Kategorie/Mood ist über kleinen Button-Strip erreichbar.

## Open questions
- Soll die Map auch ins 3D-Mode rein? Vorschlag: ja, sie steuert dann Three.js-Camera-Pivot statt Pixi.
- Position: rechts oben (unter Audio-Toggle) oder rechts mitte? Vorschlag: rechts mitte, vertikal zentriert — fühlt sich wie Mini-Tower an.
