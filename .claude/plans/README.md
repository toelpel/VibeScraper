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
| [Object-Katalog-Expansion](object-catalog-expansion.md) | Partially shipped (7/~16 Räume: cafe, library, clinic, rooftop-bar, yoga-studio, podcast-studio, art-gallery) | M — verbleibende ~8 Räume via `/add-room`-Pattern |
| [Visual-Polish & Wuseln](visual-polish.md) | Partially shipped (Tier 1 ✅ · Tier 2 ✅ · Tier 3+4 offen) | M — Sun-Rays-Pass, Schnee, HUD-Micro-FX |

### SimTower-Original-Inspirationen

| Plan | Status | Umfang |
|------|--------|--------|
| [Underground-Etagen](underground-floors.md) | Not started | L — Tiefgarage + Metro, neg. Floors, Save-Migration |

### Größere Modi / Distinctive Features

| Plan | Status | Umfang |
|------|--------|--------|
| [Campaign & Daily Challenges](campaign-and-challenges.md) | Not started | L — 8 Scenarios + Daily mit Date-Seed |
| [Express-Aufzüge + Sky-Lobbies](express-elevators.md) | Not started | M-L — drei Aufzugs-Klassen, Multi-Hop-Routing, Sky-Lobby-Transfer-Animation |

## Wie man einen Plan anfasst

1. Plan lesen, offene Fragen mit User klären (falls kritisch).
2. In TodoWrite den Scope als Tasks übernehmen.
3. Code schreiben; Plan live updaten falls sich Architektur ändert.
4. Beim Abschluss: Plan-Header auf "**Shipped** (Datum)" mit kurzer Summary + Code-Anker, Datei nach `archive/` verschieben, [`archive/README.md`](archive/README.md) ergänzen, dann ggf. Memory-Eintrag im entsprechenden `project_*.md` anpassen.
