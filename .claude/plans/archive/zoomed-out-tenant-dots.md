# Knallfarben-Tenant-Dots (Zoom-Out-Wuseln)

**Status:** Shipped (2026-04-28)
**Umfang:** S — LOD-Erweiterung der bestehenden PersonSim.

## Shipped summary
- `apps/web/src/pixi/person-sim.ts`: `drawAvatar` macht jetzt einen Zwei-Pass-LOD-Render (Dot-Pass + Detail-Pass) mit Crossfade über Zoom [0.65, 0.75].
- `dotColorFor()` mappt PersonRole → Farbe: resident `#ff9a6a`, guest `#f5c451`, employee `#6aa0d0`.
- Pet-Dot auf Beifang-Position rechts/links neben der Person, ab Zoom > 0.5 sichtbar.
- `PersonSimOptions.getCameraZoom` neu; in `game-scene.ts` an `camera.zoom` gebunden.
- Aufzugs-Riding und Animation laufen unverändert weiter (Bewegungsdaten bleiben gleich, nur die Sprite-Form wechselt).
- Performance-Win bei starkem Zoom-Out: Dots sind 2 fills statt ~10 pro Person.

## Goal
Bei Zoom < 0.7 werden alle Person-Avatare durch 2-3px-Punkte in Rolle-Farbe ersetzt: resident = warm-orange, guest = gelb, employee = blau. Damit wird das „Wuseln" auch im Übersichts-Modus lesbar — viele Bewegungspunkte, klar zuordenbar.

## Why
Unsere aktuellen Avatare sind comic-stylisiert mit ~12px Höhe — ab Zoom < 0.7 verschmieren sie zu Pixel-Suppe. Im Original-SimTower waren Tenants *immer* nur 2px-Dots — und das war perfekt: man sah sofort *wie viel los ist*. Mit LOD-Switch holen wir uns das beste aus beiden Welten: Detail bei Zoom-In, Wuseln-Lesbarkeit bei Zoom-Out.

## Scope
- LOD-Schwelle: `lodMode = camera.zoom < 0.7`.
- In `person-sim.ts`-Render-Pfad: bei `lodMode` jeden Avatar als einzelnes 2.5px-Quadrat oder Kreis zeichnen, in einer der drei Rollen-Farben:
  - resident → `#ff9a6a`
  - guest → `#f5c451`
  - employee → `#6aa0d0`
  - special (z.B. wedding-guest) → `#ff7ad6`
- Animation bleibt erhalten (Bewegung, Aufzugs-Riding) — nur die Sprite-Form ändert sich.
- Pet-Indikator: zusätzlicher 1.5px-Punkt direkt neben Person.
- Übergang Zoom 0.65 → 0.75: kross-fade Avatar↔Dot über 200 ms.
- Wartende-Schlange (Plan #5) bleibt funktional, einfach aus 2.5px-Dots.
- Stress-Aura (Plan #5) bleibt sichtbar.
- Synergy-Plan #1 + #5 kompatibel.

## Technical approach
- Render-Funktion `drawPerson(g, person, lod)` bekommt LOD-Parameter.
- Performance: zoomed-out passieren oft 200+ Personen — Dots sind schneller zu zeichnen als Komplett-Sprites, also ein Net-Win.
- 3D-Pfad: Three-Mode hat ohnehin Cubes, hier kein LOD nötig (Plan-out-of-scope; potenziell später Billboard-Sprites in Plan „3D-Avatare").

## Acceptance
- Bei Zoom 0.4 sieht man klar 100+ farbige Punkte, die sich bewegen.
- Rolle ist sofort an Farbe ablesbar.
- Crossfade Zoom 0.65→0.75 ist nicht ruckartig.
- Aufzugs-Riding (Personen sichtbar in der Kabine) funktioniert auch im Dot-Mode.
- Performance verbessert sich oder bleibt gleich beim Zoom-Out.

## Open questions
- Soll der Dot-Mode auch im Density-Mode (Plan #3) erzwungen werden? Vorschlag: ja, beide LOD-Schwellen koppeln (Density+Dots zusammen).
- Pet-Punkt nebenan: verwirrend bei vielen Personen? Vorschlag: pet-Dot nur bei Zoom > 0.5 sichtbar; bei sehr starkem Zoom-Out (< 0.5) entfällt.
