# Plan: Object-Katalog-Expansion

## Status
Partially shipped (7/15) · weiter parallelisierbar

## Shipped batches
- **Batch 1 (Phase 2.8 / 2026-04-27):** `cafe`, `library`, `clinic`
- **Batch 2 (2026-04-28):** `rooftop-bar`, `yoga-studio`, `podcast-studio`, `art-gallery` — alle vier Räume vollständig integriert: `ROOM_SPECS`, `ROOM_ECONOMY` (mit `weekendMul` und `seasonRentMultiplier`), `WEIGHTS`, `CAPACITY`, `VISITOR_KINDS`, `news`-Templates, `ROOM_CATEGORY`, `WINDOW_COLOR`, `BODY_VARIANT`, `PROFESSION_COLOR` (person-sim), bespoke 2D-Interior-Renderer (Backbar mit Bottle-Wall + Pendant-Strings für Sky-Bar; Yoga-Matten-Reihe + Altar-Kerze + Shoji-Wand für Yoga; ON-AIR-Sign + Schaumstoff-Wedges + Boom-Mics + Hosts mit Headphones für Podcast; White-Cube + Track-Lighting + drei gerahmte Werke + Pedestal-Sculpture für Galerie), Tech-Tree-Unlock-Nodes (`hos-skybar` Tier 4, `cul-yoga` Tier 2, `cul-gallery` Tier 4, `tech-podcast` Tier 3), `MiniStackMap`-Kategorisierung, `RoomDetail`/`PersonDetail`-Labels, BuildMenu-Tile (DISPLAY/ICON/SHORT).

## Note (kept open)
Plan stays open with `art-gallery` added on top of the 15-room scope (so the
"15" is now 11 remaining + 1 added = ~ same effort). The remaining batches
should still travel together via the `/add-room` skill.

## Verbleibend (~8 Räume)
**Wellness/Health** — `spa`, `pharmacy`
**Food** — `ramen-shop`, `sushi-counter`, `food-hall`
**Tech/Creative** — `esports-arena`, `makerspace`
**Community/Living** — `daycare`, `coop-grocery`

---

## Goal
Den placeable-Object-Katalog von aktuell 18 Räumen auf ~40 erweitern. Mehr Charakter, mehr Replayability, mehr Vibe-Ausdrucksmöglichkeiten.

## Why
- Mit nur 18 Raum-Kinds fühlen sich Türme immer ähnlich an
- Chris will kreativ sein — "reale" Objekte aus dem modernen Stadtleben
- Der `/add-room`-Skill beschreibt den Pattern; Pattern ist low-risk repetitive Arbeit → ideal für Subagent
- Erweiterter Katalog ist Voraussetzung für einen interessanten Tech-Tree (mehr Freischalt-Ziele)

## Scope

### Neue Räume — Initial-Batch (15 Stück)

Inspiration "real aber mit Charakter", Mix aus Alltags-, Wellness- und Nerd-Kultur:

**Wellness / Health**
- **clinic** — Arztpraxis, 3 Zellen, $500k, 3★, erlaubt Krisenreduzierung
- **yoga-studio** — Yoga, 3 Zellen, $280k, 2★, Bohemian/Eco
- **spa** — Wellness-Spa mit Saunen, 4 Zellen, $900k, 3★, Luxe
- **pharmacy** — Apotheke klein, 1 Zelle, $120k, 2★

**Food**
- **ramen-shop** — Ramen-Laden, 2 Zellen, $220k, 2★, Bohemian
- **sushi-counter** — Sushi, 2 Zellen, $380k, 3★, Luxe
- **cafe** — Café mit WLAN, 2 Zellen, $180k, 1★, Bohemian
- **rooftop-bar** — Rooftop-Bar mit Aussicht, 3 Zellen, $750k, 3★, Luxe
- **food-hall** — Markthalle mit mehreren Ständen, 5 Zellen, $1.2M, 3★, Bohemian

**Tech / Creative**
- **podcast-studio** — Podcast-Studio, 2 Zellen, $300k, 2★, Bohemian/Corporate
- **esports-arena** — eSports-Arena, 5 Zellen, $1.5M, 3★, Bohemian
- **makerspace** — 3D-Druck / Werkstatt, 3 Zellen, $450k, 2★, Eco/Bohemian

**Community / Living**
- **daycare** — Kita, 2 Zellen, $200k, 2★
- **library** — Stadtteilbibliothek, 3 Zellen, $350k, 2★, Bohemian/Eco
- **coop-grocery** — Bio-Laden, 2 Zellen, $260k, 2★, Eco

**Non-Room-Fixtures** (optional in zweitem Batch — s.u.)
- **solar-array** — Dach-Solar
- **drone-pad** — Drohnen-Landeplatz
- **billboard** — Werbetafel (bringt passive Einnahme, mindert Vibe Luxe)

### Pro Raum zu editieren (Pattern vom bestehenden `rooftop-garden`):

1. `packages/shared/src/rooms.ts` — `RoomKind`-Union + `ROOM_SPECS`-Entry
2. `packages/shared/src/economy.ts` — `ROOM_ECONOMY`-Entry
3. `packages/shared/src/vibe.ts` — `WEIGHTS`-Entry
4. `packages/shared/src/tenants.ts` — `CAPACITY`-Entry
5. `packages/shared/src/news.ts` — `TEMPLATES`-Entry mit 2–3 flavor lines (mit `{tenant}`-Platzhalter für Räume die Residents hosten)
6. `apps/web/src/pixi/room-renderer.ts` — `CATEGORY_OF` + `WINDOW_COLOR`
7. `apps/web/src/components/BuildMenu.vue` — `DISPLAY`-Entry (Label, Desc, Category-String)

### Neue Kategorie(n)
- Wenn mehrere neue Räume "Wellness" sind, eine neue Category anlegen (also Mapping in `CATEGORY_OF` + BuildMenu-Gruppe)

### Tests
- `packages/shared/src/rooms.test.ts` — jeder Raum hat einen Econ-Entry, Capacity-Entry, Vibe-Entry
- Falls Tests noch nicht existieren, Initial-Test-Suite via `/add-room`-Skill-Acceptance aufsetzen

### Fixtures-Konzept (zweiter Batch, optional)
- Einheitlicher Weg für "Non-Room-Objekte": `FIXTURE_SPECS` mit eigenem Typ `Fixture = { id, kind, floor, x }`
- Placement nur auf Dach / bestimmten Zonen
- Eigener Renderer, eigene Wirkung auf Economy

## Technical approach
- **Subagent-freundlich**: exakter Pattern-Auftrag pro Batch von 5 Räumen (wie beim amenities-Run).
- Pro Batch: 1 Subagent, 5 Räume, alle 7 Files gleichzeitig. Auto-typecheck am Ende.
- Wenn mehrere Batches parallel laufen, **nicht** beide den gleichen File bearbeiten lassen — entweder sequenziell oder per Worktree.
- Visuals / Renderer: die meisten Räume können den Default-Windows-Renderer nutzen. Besondere Motif-Räume (z. B. esports-arena mit Bildschirm-Glow) können später bekommen.

## Acceptance criteria
- [ ] 15 neue Räume vollständig registriert, Typecheck grün
- [ ] Jeder Raum hat einen News-Template mit 2+ Zeilen
- [ ] BuildMenu zeigt alle neuen Räume in ihren Kategorien an
- [ ] Star-/Tech-Tree-Gating respektiert (locked Badge erscheint)
- [ ] Test-Suite mit einem Smoke-Test: jeder ROOM_KIND hat Einträge in ROOM_SPECS, ROOM_ECONOMY, CAPACITY
- [ ] Manuelles Playthrough: 3–4 neue Räume platzieren, Netto-Income sinnvoll
- [ ] Update CLAUDE.md Room-Katalog-Referenz

## Open questions
- **Category-Proliferation** — lieber 4 breite oder 8 schmale Kategorien? Vorschlag: 4 breite (Residential, Commercial, Service, Special) bleiben; "Wellness" kann unter Service fallen, "Food" unter Commercial. Ausnahme: "Entertainment" ist bereits eigen.
- **Zweiter Batch**: sobald 15 platziert sind, lohnt sich ein Playtest-Check, bevor weitere 10 folgen. Mehr Räume = flacheres Marginal-Value pro Raum.
- **Fixtures-Konzept** — scope creep vs. echte Mechanik-Erweiterung. Vorschlag: erst nach 1. Batch entscheiden.

## Links
- Memory: [project_object_catalog.md](../projects/f--Chris--Git-SimTowerVibe/memory/project_object_catalog.md)
- Skill: [.claude/skills/add-room/SKILL.md](../skills/add-room/SKILL.md)
- Referenz-Pattern: `rooftop-garden` + `coworking` + `data-center` + `ev-charger`
