# Plans

Durchdachte Arbeitspakete für Features, die länger sind als ein einzelner Turn und von jemand/irgendeinem Modell aufgegriffen werden können.

Jeder Plan enthält:
- **Goal** — was wir bauen
- **Why** — warum es sich lohnt
- **Scope** — konkrete Deliverables
- **Technical approach** — wie wir es angehen
- **Acceptance** — wann es "fertig" ist
- **Open questions** — was noch offen ist

> Geshippte Pläne wandern nach [`archive/`](archive/) — siehe dort den Index. Aktuelle Liste hier sind nur Pläne, die noch (teilweise oder ganz) offen sind.

## Status-Übersicht

| Plan | Status | Umfang |
|------|--------|--------|
| [Object-Katalog-Expansion](object-catalog-expansion.md) | Partially shipped (3/15 Räume: cafe, library, clinic) | M — verbleibende 12 Räume via `/add-room`-Pattern |
| [Visual-Polish & Wuseln](visual-polish.md) | Partially shipped (Tier 1 + Teile von Tier 3) | L — Bürgersteig-Fußgänger, Vehicles, Sun-Rays-Pass, HUD-Micro-FX |
| [Saisons & Kalender](seasons-and-calendar.md) | Partially shipped (Werktag/Wochenende live, keine Saisons/Feiertage) | L — Spring/Summer/Autumn/Winter-Visuals + 8–10 Feiertags-Events |
| [Rival-Skyline](rival-skyline.md) | Partially shipped (Rivals + RivalsPanel; keine Rival-Events / Skyline-View) | M — Poach/Disaster/Milestone-Events, Shift+M Metropolis-View |

### SimTower-Original-Inspirationen

| Plan | Status | Umfang |
|------|--------|--------|
| [Underground-Etagen](underground-floors.md) | Not started | L — Tiefgarage + Metro, neg. Floors, Save-Migration |
| [Stack-Dichte-Modus](stack-density-mode.md) | Not started | M — LOD-Switch bei starkem Zoom-Out |
| [Cathedral + Hochzeit](cathedral-and-wedding-win.md) | Not started (Raum existiert, Quest-Mechanik fehlt) | M — 5★-Endgame-Mechanik mit Win-Condition |
| [Aufzugs-Stress-Aura](elevator-queue-stress.md) | Not started | S — Schlangen visuell spürbar machen |
| [Mini-Stack-Map](mini-stack-map.md) | Not started | S — vertikaler Mini-Streifen, Floor-Klick-Navigation |
| [Sterne-Fassaden-FX](star-tier-facade-effects.md) | Not started | M — Marquee/Fahnen/Kuppel je Tier |
| [Maskottchen CoBi](mascot-cobi.md) | Not started | S — animierter UI-Begleiter unten rechts |
| [Zoom-Out Tenant-Dots](zoomed-out-tenant-dots.md) | Not started | S — Avatare → 2px-Dots bei Zoom < 0.7 |

### Größere Modi / Distinctive Features

| Plan | Status | Umfang |
|------|--------|--------|
| [Campaign & Daily Challenges](campaign-and-challenges.md) | Not started | L — 8 Scenarios + Daily mit Date-Seed |
| [Photo Mode & Memories](photo-mode-and-memories.md) | Not started | M — `K`-Toggle + Auto-Memory-Album im Save |
| [Express-Aufzüge + Sky-Lobbies](express-elevators.md) | Not started | M-L — drei Aufzugs-Klassen, Multi-Hop-Routing, Sky-Lobby-Transfer-Animation |

## Wie man einen Plan anfasst

1. Plan lesen, offene Fragen mit User klären (falls kritisch).
2. In TodoWrite den Scope als Tasks übernehmen.
3. Code schreiben; Plan live updaten falls sich Architektur ändert.
4. Beim Abschluss: Plan-Header auf "**Shipped** (Datum)" mit kurzer Summary + Code-Anker, Datei nach `archive/` verschieben, [`archive/README.md`](archive/README.md) ergänzen, dann ggf. Memory-Eintrag im entsprechenden `project_*.md` anpassen.
