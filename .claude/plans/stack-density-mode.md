# Stack-Dichte-Modus (Komprimierte Übersicht)

**Status:** Not started
**Umfang:** M — Render-Anpassung mit dynamischem Y-Scaling + LOD-System.

## Goal
Beim starken Auszoomen (Zoom < 0.6) werden Stockwerke vertikal auf 60 % komprimiert und Innenraum-Details ausgeblendet — Räume werden zu reinen Farbblöcken (analog Original-SimTower-Stack-View). Bei Zoom-In wird wieder voll detailliert gerendert.

## Why
Late-Game-Türme mit 50–80 Stockwerken werden in unserer aktuellen Render-Logik *länger als der Bildschirm*. Spieler:innen verlieren den Überblick und sehen nie das ganze Bauwerk. Im Original ist das „eine Wand voller Bunter Räume"-Bild der prägende Look — den wir aktuell nur teilweise einlösen, weil unsere Floors auf Detail ausgelegt sind.

## Scope
- LOD-Triggerschwelle in `game-scene.ts`: `densityMode = camera.zoom < 0.6`.
- Im Density-Mode:
  - Floor-Höhe optisch auf `FLOOR_PX * 0.6` skalieren via Container-Scale-Y oder Per-Room-Render.
  - Innenraum-Details (Möbel, Personen, Lit-Windows) überspringen.
  - Räume nur noch als Vollflächen-Farbblock (Category-Tint) plus 1px Schwarzlinie zwischen Floors.
  - Person-Avatare zu 1px-Punkten reduziert (überschneidet sich mit Plan #10).
- Bei Zoom > 0.6: Übergang per Lerp über 250 ms (avoid pop).
- Bei Density-Mode: floor-labels alle 10 statt alle 5 Floors zeigen.
- Mood-Overlay (Plan #1) bleibt voll lesbar im Density-Mode — kombinierbar.

## Technical approach
- **Wahl:** Echtes Per-Frame Re-Render der Räume wäre zu teuer. Stattdessen:
  - Variante A (einfach): zwei `Container`-Hierarchien — `roomsDetail` (heute) und `roomsBlock` (neu). Beide haben dieselben Räume, aber `roomsBlock` rendert nur Farbblöcke. Toggle-Visibility nach Zoom.
  - Variante B (eleganter): `room-renderer.ts` bekommt einen `lod: 'detail' | 'block'`-Parameter; ein einziger Container.
- Vorschlag: B, weil das Render-Function bereits zentralisiert ist.
- Container-Scale-Y im Density-Mode: setzt `world.scale.y *= 0.6`. Nachteil: Person-Avatare werden gestreckt-positioniert. Lösung: Avatar-Y bleibt floor-basiert, nur Render-Höhe ändert sich → einfacher: die Y-Compression nur in `room-renderer` und Person-Sim simulieren.
- Tie zur PersonSim: deren Pixel-Y muss im Density-Mode mit dem gleichen Faktor multipliziert werden.

## Acceptance
- Bei Zoom < 0.6 ist der gesamte 80-stöckige Tower auf einem 1080p-Bildschirm sichtbar.
- Übergang 0.6 → 0.7 ist smooth, nicht ruckartig.
- Mood-Overlay bleibt im Density-Mode kombinierbar und lesbar.
- Performance: Tick-Time bei 100 Räumen im Density-Mode unter 4 ms.
- Detail-View bei Zoom > 1 unverändert.

## Open questions
- Ist Y-Compression eine optionale Spieler-Einstellung oder automatisch zoom-getrieben? Vorschlag: automatisch, aber im Visual-Options-HUD ein „Auto-Density"-Schalter zum Ausschalten.
- Soll der Mode auch im 3D-Modus existieren? Vorschlag: nein, 3D hat ohnehin OrbitControls und perspektivische Verkürzung.
