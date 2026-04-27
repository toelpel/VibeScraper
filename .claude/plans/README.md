# Plans

Durchdachte Arbeitspakete für Features, die länger sind als ein einzelner Turn und von jemand/irgendeinem Modell aufgegriffen werden können.

Jeder Plan enthält:
- **Goal** — was wir bauen
- **Why** — warum es sich lohnt
- **Scope** — konkrete Deliverables
- **Technical approach** — wie wir es angehen
- **Acceptance** — wann es "fertig" ist
- **Open questions** — was noch offen ist

## Status-Übersicht

| Plan | Status | Umfang |
|------|--------|--------|
| [Tech-Tree](tech-tree.md) | Not started | L — Datenmodell + UI-Panel + Save-Schema + Integration in Quests |
| [Object-Katalog-Expansion](object-catalog-expansion.md) | Not started | M — Batch von 10-15 neuen Räumen via `/add-room`-Pattern |
| [Visual-Polish & Wuseln](visual-polish.md) | Not started | L — Animationen, Fußgänger, Wetter, Interieur, Effekte |
| [Musik-System](music-system.md) | Not started | M — Audio-Pipeline + 80s/90s-Tracks + HUD-Mute |

### SimTower-Original-Inspirationen (2026-04-27)

| Plan | Status | Umfang |
|------|--------|--------|
| [Mood-Overlay](mood-overlay.md) | In progress | S — Heatmap-Toggle nach Bewohner-Zufriedenheit |
| [Underground-Etagen](underground-floors.md) | Not started | L — Tiefgarage + Metro, neg. Floors, Save-Migration |
| [Stack-Dichte-Modus](stack-density-mode.md) | Not started | M — LOD-Switch bei starkem Zoom-Out |
| [Cathedral + Hochzeit](cathedral-and-wedding-win.md) | Not started | M — 5★-Endgame-Mechanik mit Win-Condition |
| [Aufzugs-Stress-Aura](elevator-queue-stress.md) | Not started | S — Schlangen visuell spürbar machen |
| [Icon-Build-Toolbar](icon-build-toolbar.md) | In progress | M — Bau-Menü von Liste zu Icon-Grid |
| [Mini-Stack-Map](mini-stack-map.md) | Not started | S — vertikaler Mini-Streifen, Floor-Klick-Navigation |
| [Sterne-Fassaden-FX](star-tier-facade-effects.md) | Not started | M — Marquee/Fahnen/Kuppel je Tier |
| [Maskottchen CoBi](mascot-cobi.md) | Not started | S — animierter UI-Begleiter unten rechts |
| [Zoom-Out Tenant-Dots](zoomed-out-tenant-dots.md) | Not started | S — Avatare → 2px-Dots bei Zoom < 0.7 |

## Wie man einen Plan anfasst

1. Plan lesen, offene Fragen mit User klären (falls kritisch).
2. In TodoWrite den Scope als Tasks übernehmen.
3. Code schreiben; Plan live updaten falls sich Architektur ändert.
4. Beim Abschluss: Plan auf "Shipped" mit Datum + kurzer Summary, dann Memory-Eintrag im entsprechenden `project_*.md` anpassen.
