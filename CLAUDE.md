# VibeScraper

A modern browser-based homage to Yoot Saito's **SimTower** (1994). Faithful to the original's charm (2D cross-section view, pixel aesthetic, tick-based sim), but with modern polish — WebGL rendering, smooth animations, responsive UI.

> Project codename during development: **SimTowerVibe** (vibe-coded SimTower remake). Renamed to **VibeScraper** in 2026-04. Some historical artefacts in `.claude/plans/` and persistent memory still use the old name; that is intentional — they are frozen-in-time docs.

## Tech Stack

- **Monorepo:** pnpm workspaces
- **Frontend (`apps/web`):** Vue 3 + TypeScript + Vite + **Pixi.js v8** (WebGL 2D). Pinia for state. Vue handles UI chrome (menus, HUD, modals); Pixi handles the tower canvas.
- **Backend (`apps/api`):** Fastify + TypeScript. Drizzle ORM. Postgres 16.
- **Shared (`packages/shared`):** Domain types and pure logic usable on both sides (e.g. save-game schema, economy formulas).
- **Tests:** Vitest. 112 unit tests in `packages/shared`, 42 API integration tests in `apps/api` (real Fastify + real Postgres).
- **Runtime:** Node.js 26+ (LTS ab 2026-10-28; Node 24 "Krypton" ist ab 2026-10-20 nur noch Maintenance). CI, beide Dockerfiles, `.nvmrc`, `engines` und `@types/node` bewegen sich gemeinsam.
- **Prod:** Docker Compose, multi-stage builds. Dev: native node + Postgres-in-Docker.

## Directory Layout

```
apps/
  web/      Vue + Pixi.js client
  api/      Fastify server
packages/
  shared/   Shared types & domain logic
docker/     Dockerfiles
```

## Conventions

### Code style
- TypeScript strict mode everywhere.
- Pure functions for game rules in `packages/shared`. Side effects at boundaries.
- No default exports except for Vue components and config files that require them.
- File names: `kebab-case.ts` for modules, `PascalCase.vue` for components.

### Game design principles
- **Faithful-but-modern:** If the original SimTower had a mechanic, we keep its spirit. We do not add features that break the tower-sim fantasy.
- **Deterministic sim:** Given seed + inputs, the simulation is reproducible. This matters for saves and future multiplayer.
- **Tick-based:** Game logic advances in discrete ticks (default 1 sim-minute/tick). Rendering is decoupled and interpolates.

### Commits
- Conventional-ish: `feat:`, `fix:`, `chore:`, `refactor:`, `docs:`. Scope optional: `feat(sim): ...`.
- Small, atomic commits. Squash on merge if a feature branch got messy.

### Saves / persistence
- Save-game JSON is the authoritative state. Schema lives in `packages/shared`.
- Versioned: every save carries `schemaVersion`. Migrations in `packages/shared/migrations`.

### Tests
Two suites, both Vitest, both run by `pnpm -r run test`:

- **`packages/shared/src/__tests__/`** — 112 unit tests over the pure domain
  logic (save migrations, economy, elevator routing, tech-tree DAG, calendar,
  room rules). No I/O, no fixtures. `packages/shared` runs **without**
  `--passWithNoTests`, so a deleted suite turns CI red instead of green.
- **`apps/api/src/__tests__/`** — 42 integration tests that drive the real
  Fastify app against real Postgres via `app.inject()`. Covers saves CRUD,
  ETag/`If-Match` conflicts, cross-player isolation, the recovery-code flow,
  CORS preflights and the rate limiter.

Run the API suite locally:
```bash
pnpm --filter @vibescraper/api test:db:up    # throwaway Postgres on :55433
pnpm --filter @vibescraper/api test
pnpm --filter @vibescraper/api test:db:down
```
The suite picks its database itself (`:5432` under `CI`, `:55433` locally) and
reads **only** `TEST_DATABASE_URL` as an override — never `DATABASE_URL`,
because it `TRUNCATE`s tables and must never touch a dev database.

**Why the API suite exists:** three defects reached or nearly reached `main`
that typecheck and build both waved through — a removed module subpath that
only crashed at boot, `@fastify/cors` narrowing its default methods so PUT and
DELETE preflights would fail, and a rate limiter answering 500 instead of 429.
Static checks cannot see any of those. When touching the API, add a test at
that layer rather than trusting a green build.

**Why the save forward-compat suite exists:** the nested schemas in
`save-io.ts` use `z.looseObject` so a save written by a *newer* build keeps
fields this client has never heard of — drop them and an older tab destroys
the player's data on its next autosave. Nothing about the schema shows whether
it strips or keeps, and neither typecheck nor build can see the difference, so
a zod bump could silently flip it. If you touch those schemas, check the
mutation still bites: swap `z.looseObject` for `z.object` and exactly the four
passthrough cases must go red.

Both `tsconfig.build.json` files exclude `src/__tests__/**` from emit — tests
must not land in `dist/` or the prod image. The typecheck still covers them.

### Dependencies
pnpm is pinned in `packageManager` (root `package.json`) and mirrored in
`PNPM_VERSION` in `.github/workflows/ci.yml` — **both move together**. The
Dockerfiles need no change: they call bare `pnpm` via Corepack, which follows
`packageManager` on its own. Since Node 25 Corepack is no longer part of the
Node distribution or the official `node:*` images. Both Dockerfiles (and
every fresh local Node install) run `npm install -g corepack` before
`corepack enable`. A `node:26-alpine` image without that step fails at build
time with `corepack: not found` — and PR CI cannot see it, because the Docker
jobs only run on pushes to `main`.

- **All pnpm settings live in `pnpm-workspace.yaml`.** Since pnpm 11 the
  `pnpm` field in `package.json` is no longer read — a stray `pnpm.overrides`
  there is silently ignored, and both of ours are load-bearing. Each override
  carries a comment saying **why** it exists and **when** it may go; an
  undocumented override is indistinguishable from a mistake.
- `allowBuilds` in the same file is not a mute button. pnpm 11 defaults
  `strictDepBuilds` to true, so an install fails with `ERR_PNPM_IGNORED_BUILDS`
  until every postinstall script is explicitly allowed or blocked. Read the
  script before adding an entry — `midi-writer-js` is blocked because its
  postinstall only prints a plea for a GitHub star.
- `minimumReleaseAge` defaults to 1 day in pnpm 11. A Dependabot PR opened
  right after an upstream release therefore fails to install until the package
  is 24 h old. That is the guard working, not a broken PR — re-run it later.
- `spessasynth_lib` declares its peer as `"latest"`. The `spessasynth_core` pin
  must therefore move **together with** the lib version, never alone.
- `apps/web/public/spessasynth_processor.min.js` is copied from the installed
  package by `scripts/sync-worklet.mjs`, wired into `dev` and `build`. Never
  hand-edit it; it drifted silently once already.
- Dependabot config lives in `.github/dependabot.yml` and uses
  `directory: "/"` — the workspace root. Anything narrower misses the root
  `pnpm-lock.yaml` and produces PRs that cannot pass `--frozen-lockfile`.

## Local Dev

```bash
pnpm setup     # install + start Postgres (one-shot bootstrap)
pnpm dev       # web + api in parallel; API auto-migrates on boot
```

Reset the dev DB to a clean slate:
```bash
pnpm db:reset  # destroys the dev volume; next API boot re-applies migrations
```

Run everything CI runs, in CI's order:
```bash
pnpm --filter @vibescraper/shared build   # the other packages typecheck against dist/
pnpm -r run typecheck
pnpm --filter @vibescraper/api test:db:up # the API suite needs a database
pnpm -r run test
pnpm -r run build
```

`drizzle-kit generate` diffs the schema against the snapshot chain in
`apps/api/src/db/migrations/meta/`. **Every** migration needs its snapshot —
a hand-written `.sql` without one breaks the chain, and the next `generate`
then emits a migration that re-creates existing tables.

## Prod

```bash
docker compose up -d --build
```

Serves web via API's static route (or a separate static container — TBD when we pick a host).

## Reference: Original SimTower mechanics

Rooms by star tier:
- **1★:** Lobbies, offices, condos, single elevators, stairs
- **2★:** Restaurants, shops, housekeeping, security
- **3★:** Hotels, express elevators, parking
- **4★:** Cinema, party hall, metro station
- **5★:** Cathedral (win condition: wedding held)

Key systems: elevator routing, tenant happiness, rent/income, evacuation during fires, VIP visits for star upgrades.

## Creative Extensions (our additions beyond the original)

Locked in as part of the roadmap:

1. **Day/Night & Seasons** — visual time-of-day cycle, seasonal overlays (snow, rain, summer haze). Tenant behavior shifts with time (morning rush, night shift, weekend tourists).
2. **Tower Vibe** — emergent identity from room mix (*Corporate / Bohemian / Luxe / Gritty / Eco*). Vibes unlock unique rooms and shape the tenant pool.
3. **Living Stories** — a subset of tenants get names, jobs, relationships, emergent mini-plots surfaced via a news ticker.
4. **Modern Amenities** — co-working, data centers, EV chargers, rooftop gardens, solar, podcast studios, skybridges, eSports lounges.
5. **Events & Crises** — blackouts, weather extremes, celebrity visits, viral social moments. Adds reactive pacing against the calm build loop.

Deferred (consider in Phase 3+):
- Architectural themes (Art Deco / Modern Glass / Brutalist / Retrofuture-Neon)
- Sustainability score with eco-cert bonuses
- Multi-tower / skyline view

## Visual Style Guide

**Palette**
- Sky top `#0b1733` → horizon `#27528a` (night gradient)
- Ground `#3a2a1a`
- Gold accent `#f5c451` (lit windows, logo, highlights)
- HUD bg `rgba(10, 14, 28, 0.78)` with blur
- Text `#f5f5f0`

**Typography**
- UI: system sans (tabular-nums for stats)
- Display / logo: Art Deco — stepped/tiered, tall caps, high contrast, gold gradient with subtle neon glow

**Motion**
- Parallax in the background scene (3 layers: far silhouette, mid silhouette, foreground tower)
- Windows flicker on with staggered timing (never all at once)
- Transitions: cubic-bezier(0.22, 1, 0.36, 1), 400–600ms for menus

**Atmosphere**
- Light film grain overlay on start screen
- Soft vignette
- Rendering: antialiased, devicePixelRatio aware, autoDensity enabled

**Fidelity philosophy**
- This is a 2026 game, not a 1994 throwback. Graphics should look *far* richer than the original — smooth gradients, particle effects, subtle shaders, modern lighting — while preserving the SimTower *charm*: the cross-section view, the readable floor-by-floor layout, the meditative building pace.
- Pixel sprites are welcome **only** when they serve charm (e.g. stylized tenant icons). Room interiors, facades, and environment layers get modern vector/raster art with soft lighting and ambient occlusion fakes.
- Reference vibes: *Townscaper* (cozy + beautiful), *Mini Motorways* (clean modern flat-ish), *Disco Elysium* UI (atmospheric + typographic), classic *SimTower* (layout).

## Roadmap

- **Phase 0** ✅ Scaffold
- **Phase 1** ✅ Save/load + start screen, camera pan/zoom, build mode, tick loop, economy, vibe, occupancy, news ticker, day/night cycle
- **Phase 2** ✅ Star progression with celebration, elevator cab animation + structural shell, detail pane, named tenants + panel, world events (blackout/VIP/viral/storm/heatwave) with in-world visuals, quests with progress bars, keyboard help, camera focus, tenant dots, Pendelzeit/commute metric, full German UI
- **Phase 2.5** ✅ Faux-3D depth pass: per-room iso-thickness (top highlight + right-wall shadow), bespoke interior motifs for 9 hero room types (lobby/office/coworking/restaurant/condo/hotel/shop/garden/data-center/cinema/party-hall), occupancy-driven window lit-state, sun/moon directional rim-light, cast shadows under each room, deterministic Skyline-Rivalen system (4 rival towers grow with player progress via logistic curve, render in mid-parallax with vibe-tinted windows + scaffolding/cranes), Visual-Options HUD + Skyline-Rivalen panel
- **Phase 2.6** ✅ Animated comic-style tenant avatars with daily routines (`tenant-routines.ts`: sleep→commute→work→eat→leisure→sleep arc, role detection from home-room kind, activity-aware migration, pets for ~22% of residents); per-instance room variation (`room-variants.ts`: deterministic seeded variations per room.id — different bed orientations/lamp colors/curtain colors/awning palettes/plant arrangements/etc.); experimental Three.js 3D mode (`apps/web/src/three/tower-3d.ts`, lazy-loaded): drehbare OrbitControls camera, open-front diorama rooms with 3D furniture (beds, desks, server racks, pendant lights, etc.), 3D tenant boxes with skin-tone variation, day/night-aware skybox + sun arc + interior emissive boost at night, distant rival skyline, grouped Visual-Options HUD (Ansicht | Welt | Detail).
- **Phase 2.7** ✅ Persistent named-tenant simulation (`packages/shared/src/persons.ts`): every long-term inhabitant is a `Person` with name, archetype, role (resident/guest/employee), life stage, home room, workplace, optional pet, optional best-friend pairing. `syncPersons` deterministically populates new condos/hotels (1-3 residents) and workplaces (employees, prefer hiring on-site residents first). Hotel guests check out after 1-4 sim-days. Schema bumped v1→v2 with backwards-compatible migration. Toast feed surfaces "Mara B. ist eingezogen" / "Yuki Z. hat eingecheckt" events. TenantsPanel rebuilt with people summary chips (filter by role) + colored avatar dots + home/work badges. RoomDetail pane shows "3 MENSCHEN" with names, archetypes, pet indicator, work/home tags. 3D Build-Mode (`apps/web/src/three/tower-3d.ts` + `Mode3DCanvas.vue`): floor-lock plane with cell grid, Q/E and Shift+Scroll for floor switching, smooth camera pivot to active floor, ghost-preview with green/red collision feedback, top-right floor badge with up/down arrows.
- **Phase 2.8** ✅ Living-stories news source (`packages/shared/src/stories.ts`): friend / archetype / pet templates referencing real persons. Happiness model (`packages/shared/src/happiness.ts`): commute (±25), vibe-match (±12), amenities (+12), crowding (-10), pet (+5), best-friend-in-tower (+8). Move-out logic: residents unhappy <30 for 3 sim-days → 50% chance to move out per sync, with a "reason" tag. **Iteration 2 (sim depth + visual fidelity):** Started cash reduced $2M→$1M; ROOM_ECONOMY rebalanced for tighter early-game progression. Three new room kinds added (`cafe`, `library`, `clinic`). Massive 3D-furniture-detail pass via `apps/web/src/three/room-3d-furniture.ts`: per-room decorators with brand-signs, mannequins, server-rack arrays with animated LED strips, condo zones (kitchen/living/bedroom), restaurant bartheke + hanging plants, lobby reception+pillars, garden beds+bench, etc. (~15-40 BoxGeometries per room). 2D room-renderer: parallel agent in flight extends every hero-room interior with multi-layer detail (book-spine palettes, datacenter LEDs, gym brand colors, lobby flags, office app-screens). Zoom limits widened: 2D 0.4×–6×, 3D 3–400 distance. Toolbar grouped (Ansicht|Welt|Detail). New `PersonDetail.vue` panel — click any person in TenantsPanel/RoomDetail to see name/role/happiness/home/work/best-friend with jump-to actions. Bug-fix: `loadState` now triggers `runPersonSync` immediately so HUD count matches toast events.
- **Phase 3** ✅ (in progress) Weekday/weekend cycle (`packages/shared/src/time.ts`: `dayOfWeek/isWeekend/weekdayLabel`; `economy.ts` adds per-room `weekendMul` — offices 0.25× weekends, party-hall 1.7×, hotels 1.4×, restaurants 1.35×; `tenant-routines.ts` switches resident routine from work-arc to brunch-leisure on Sat/Sun; ClockHud shows weekday with gold accent on weekends; RoomDetail shows weekend modifier inline). Real elevator routing (`packages/shared/src/elevator.ts`: `elevatorRoute(home, work, rooms, population)` returns per-floor cost with queue pressure — comfort load 6 ppl/cab, +0.4 min per excess person, capped at 16 min/floor; `corridorPopulation()` weighs rooms by typical occupancy; both `commute.ts` and `happiness.ts` consume it). Fire event (`events.ts` adds `"fire"` kind, 90 min, 0.55× income, targets non-essential rooms; `game-scene.ts` renders animated flame triangles + brown-noise smoke pool + pulsing red warning ring; `tenant-avatars.ts` force-evacuates avatars in burning rooms toward the nearest non-burning lobby; `audio-engine.ts` `playFireAlarm()` two-tone klaxon). Informative happiness panel (`happiness.ts` `computeHappinessReport()` returns `{score, factors[]}` with per-factor delta + detail; PersonDetail.vue renders icon + label + signed delta per row; RoomDetail.vue shows mean room happiness with bar). Procedural audio (`apps/web/src/audio/audio-engine.ts`: WebAudio synth — Am-F-C-G pad chord progression at 78 BPM, sparse pentatonic melody, low-passed brown-noise city hum, occasional honk; SFX hooks for place/celebrate/fire/click; `stores/audio.ts` Pinia store with mute/cycle modes persisted in localStorage; `AudioToggle.vue` top-right HUD with volume slider). Onboarding tutorial (`TutorialOverlay.vue` 4-step walkthrough — welcome → bauen → aufzüge → tag/nacht; `ui.ts` persists completion in localStorage; HelpModal has "Tutorial neu starten" replay button).
- **Phase 3 (cont.)** Random-event escalations beyond fires, rival↔player tenant-flow, 3D billboard avatars instead of cube models, in-room hover tooltip with happiness math.
- **Phase 3.2** ✅ Person-driven sim (`apps/web/src/pixi/person-sim.ts` — replaces the old slot-based `tenant-avatars.ts`): every entry in `state.persons` becomes a `PersonRuntime` with a real `(worldX, floor)` position and a state machine (`absent → spawning → idle → walking_exit → waiting → riding → walking_in`). Off-tower employees fade in at the lobby for work hours and leave at quitting time. Real elevator cabs (one per contiguous vertical run of `elevator-shaft` rooms at the same x-column): SCAN scheduling, per-floor stop set, 8-rider capacity, animated two-leaf doors with a 320 ms open / 900 ms hold / 320 ms close cycle, riders rendered inside the cab during transit. Avatars walk to the shaft, queue (rendered as gold dots beside the shaft on their floor), board when doors open, ride, and walk into the destination room. Fire override re-routes anyone in a burning room to the lobby. Auto-reconciles when `state.persons` changes length (no need to push hooks into every store call-site). Routine decisions key off the sim-tick (hour boundaries) so they pause when the game does; movement uses real-time `deltaMs` so it stays smooth across speed changes. Decommissioned the cosmetic elevator bobbing in `game-scene.ts` — the cab now moves because someone *requested* a floor.
- **Phase 3.1** ✅ Tech-Tree (`packages/shared/src/tech-tree.ts`): 60 nodes across 6 themed branches (Handel · Wohnen · Gastgewerbe · Technologie · Kultur · Betrieb), 6 tiers per branch, DAG of prereqs. Effects: `unlock-room`, `rent-mul`, `maint-mul`, `cost-mul`, `happiness-bonus`, `happiness-tower`, `pet-rate` — composed multiplicatively per-category with stacking "any" modifiers. Save schema bumped v2→v3 with backwards-compatible migration (existing saves get `5 + 2·quests + 4·(stars-1)` catch-up TP). Quests now pay both cash + tech-points (1–4 TP per quest by reward band); star upgrades award `4·(stars-1)` TP one-shot. Build-menu replaces star-gating with tech-unlock; locked rooms in build menu deep-link to the tech-tree panel. Cost-mul tech effects discount build/demolition refund. `TechTreePanel.vue` is a full-screen modal (T to toggle): SVG-rendered DAG with per-column branch backdrops, animated bezier connectors (gold for owned, dashed-pulse for ready), per-node emoji icons, ✦ sparkle on every available node, owned-seal corner badge. Header carries six branch-progress chips with mini progress-bars + tower-wide TP/research stats. Side detail panel shows branch chip, big icon, blurb, effect rows with kind-icons (🔓💰🔧🏗️❤️✨🐾), clickable prereq + downstream-preview lists, prominent ERFORSCHEN CTA with cost. HUD gets a glowing `⚛ Tech N` chip that pulses while points are unspent.
- **Phase 3.4.3** ✅ (2026-04-30) **Speakeasy Bar-Vibe + Wine-Cellar Tasting-Setup** — User-Feedback: cocktail_glasses-Tablett und Kerzenleuchter wirkten "floating" (ohne Möbel-Anker), Speakeasy wirkte trotz Backbar nicht einladend (keine Sitzgelegenheit). **3 neue Assets** (alle erste-Versuch-Treffer): `bar_stools_01` (drei vintage Lederhocker mit Brass-Trim + gedrechselten Holzbeinen), `booth_seat_01` (tufted dunkelrote Lederbanquette mit Brass-Studs + kleinem Bistrotisch + Tischlampe + zwei Cocktailgläsern + Foto-Rahmen an der Wand — der einladende Lounge-Hero), `wine_tasting_table_01` (rustikaler Holztisch mit lit-candle inkl. Wachstropfen + offene Weinflasche + halbvolles Rotweinglas). **Speakeasy-Spec umgebaut auf 5 Layer**: back=backbar tiled, **hero2=booth_seat (hero-zone xFrac 0.18, links als Sitzecke)**, hero=copper_bar (rechts via hero-zone xFrac 0.62), fg2=bar_stools (vor der Theke), fg=neon_open_sign (oben rechts). **Wine-Cellar**: candelabra → wine_tasting_table als fg (presence 0.95), wine_crates auf presence 0.55 reduziert (Tisch ist jetzt das primäre Akzent-Element). cocktail_glasses_01.png + candelabra_01.png aus assets/rooms/ entfernt. Speakeasy hat damit jetzt 5 Layer (vorher 4) und liest klar als "Bar mit Lounge-Ecke + Theke mit Hockern", Wine-Cellar liest als "Verkostungsraum mit Tisch + Fass + Regal-Wand".
- **Phase 3.4.2** ✅ (2026-04-30) **Untergrund-Density-Pass** — Bug-Fixes + Density-Erhöhung nach User-Feedback ("Backbar/Wine-Rack/Pegboard horizontal gestreckt, Eichenfass 3D, Räume zu leer"). **Stretching-Fix (kein PixelLab-Call)**: backbar_bottles, wine_rack_x, pegboard_tools, pipe_array, storage_rack — alle umgestellt von `back-scaled` (das die Square-PNGs auf `(innerWidth × bandHeight)` streckt) auf **`back-aspect-preserved` mit `repeat: true, maxCount: 3`** — die Sprites tilen jetzt mit erhaltenem Aspect-Ratio über die Wand, der Bay wirkt durchgehend bestückt statt verzogen. **Eichenfass v2** mit ultra-aggressivem Anti-3D-Prompt regeneriert ("Pure 2D side silhouette only … like Donkey Kong Country barrel viewed from straight side"); v2 zeigt sauberere flache Silhouette mit klar lesbaren Eichenstaben + Eisenbändern. **8 neue Density-Accents**: `cocktail_glasses_01` (drei Stemmed-Gläser auf Silbertablett — Speakeasy fg2), `wine_crates_01` ("BORDEAUX VINTAGE 1928"-Holzkiste — wine-cellar fg2), `tool_chest_01` (rotes Rolling-Chest mit 5 Schubladen + Casters — workshop fg), `coal_pile_01` (schwarzer Kohlehaufen mit Schaufel — boiler-room fg, presence 0.5 → 0.85 erhöht), `ironing_board_01` (klappbares Bügelbrett mit Iron+Hemd+Dampf — laundry fg2), `oil_drum_01` (gelbes "OIL"-Stencil-Fass — parking fg2), `pallet_jack_01` (gelber Hand-Pallet-Jack — storage hero, ersetzt vector-only-Status). Speakeasy hat jetzt 4 Layers (backbar tiled + copper bar hero + OPEN-Sign fg + cocktailgläser fg2), Wine-Cellar 4 Layers (X-Rack tiled + barrel hero-zone + candelabra fg + crates fg2), Workshop 3 Layers (pegboard tiled + bench hero + tool chest fg), Boiler-Room 3 Layers (pipes tiled + tank hero + coal-pile fg presence 0.85), Laundry 3 Layers (washer hero + basket fg + ironing fg2), Parking 3 Layers (cars hero + P-sign fg + drums fg2), Storage 2 Layers (rack tiled back + jack hero). Total Untergrund-Asset-Count jetzt **23 Sprites** in 7 Familien (15 + 8). `presence`-Werte für die meisten fg-Layer auf 0.7-0.85 angehoben — ältere Räume wirkten zu oft "spawned ohne Akzent". Alle 8 neue Generierungen erste-Versuch-Treffer mit canonischem Strict-Orthographic-Prompt.
- **Phase 3.4.1** ✅ (2026-04-30) **Untergrund-Assets** — alle 7 Untergrund-Räume bekommen sprite-basierte PixelLab-Heroes + Accents (15 Generationen, 3 Batches via `mcp__pixellab__create_object`). **Speakeasy** (3 Assets): `backbar_bottles_01` (drei-Regal-Flaschenwand mit gold-backlit Lampen), `copper_bar_01` (Theke mit zwei warmen Pendelleuchten), `neon_open_sign_01` (Art-Deco gold-gelbes OPEN-Schild auf Brass-Bracket). **Wine-Cellar** (3 Assets): `wine_rack_x_01` (X-Pattern-Holzregal mit dusty Flaschen), `oak_barrel_01` (Eichenfass auf Cradle mit Eisenbändern), `candelabra_01` (drei-armiger schmiedeeiserner Leuchter mit Flammen). **Boiler-Room** (3 Assets): `boiler_tank_01` (riveted-Steel-Zylinder mit drei brass-Manometern + glühender Ofentür), `pipe_array_01` (vier horizontale Industrierohre mit brass valve-wheels), `coal_pile_01`-Slot (presence 0.5, derzeit nur Vector). **Workshop** (2 Assets): `pegboard_tools_01` (braunes Pegboard mit Hammer/Säge/Wrenches/Schraubenzieher/Bohrmaschine), `workbench_vise_01` (Eichen-Werkbank mit Eisen-Schraubstock). **Laundry** (2 Assets): `washer_row_01` (drei weiße Frontlader mit colorful-clothes-Bullaugen + Chrome-Trim), `linen_basket_01` (Wicker-Korb mit pastel-Wäsche). **Parking** (2 Assets): `parked_cars_row_01` (Hatchback + Sedan + SUV in pure Profil), `parking_p_sign_01` (blaues P-Schild auf Pole). **Storage** (1 Asset): `storage_rack_01` (Industrie-Regal mit Kartons). **AssetFamily** + **AssetRole** in `room-asset-loader.ts` um 7 neue Familien und 16 neue Roles erweitert. **7 neue ShellPalettes** in `room-sprite-renderer.ts` (`SPEAKEASY_SHELL` mit oxblood/wein-rot, `WINE_CELLAR_SHELL` mit Stein-Gewölbe-Tönen, `BOILER_ROOM_SHELL` mit verrußten Backstein + glut-orange floorAccent, `WORKSHOP_SHELL` mit warmem Holzbraun, `LAUNDRY_SHELL` mit Petrol-Fliesen, `PARKING_SHELL` mit Beton + gelbe-Linien-floorAccent, `STORAGE_SHELL` mit Tabak-Tönen). **7 neue ROOM_SPRITE_SPECS-Einträge** mit `back-scaled` für Backbar/Pegboard/Pipe-Array, `hero-centered` für Tank/Bench/Washer/Cars/Rack, `hero-zone` für Wine-Rack+Barrel-Layout, `fg-corner` für OPEN-Schild/Candelabra/Linen-Basket/P-Schild mit `presence` 0.5–0.7 für Diversität. Prompt-Pattern: durchgehend canonisches **strict-orthographic** + **technical-illustration**-Anker (zweizeilig) — alle 15 Generierungen kamen mit korrekter side-elevation-Geometrie zurück, keine 3/4-Perspective-Retries nötig. Kombiniert mit dem `isUnderground=true`-Flag im Render-Context wirken die Räume jetzt sichtbar belebt und atmosphärisch passend zur Tiefgeschoss-Lage. Vector-Renderer bleibt als Fallback erhalten.
- **Phase 3.4** ✅ (2026-04-30) **Untergrund-System** (`packages/shared/src/constants.ts` `MIN_FLOOR=-4`, `EXCAVATION_COST_PER_FLOOR=0.25`; `RoomSpec.requiresUnderground` / `forbidsUnderground` / `singleton`; save schema bump v6→v7 mit additiver Migration `migrateV6ToV7`): negative Floor-Indices als baubare Tiefgeschosse, Aushub-Kosten +25% pro Etage tiefer (caps natürlich bei -4 = 2.00× Basis-Kosten via `excavationMultiplier(floor)` in `rooms.ts`). **7 Untergrund-Räume** (`requiresUnderground: true`): `parking` (4×1, $80k, +Glück für Pendler via neuem `parkingHappinessDelta` in `happiness.ts`, +2 pro Garage gecappt bei +6), `storage` (2×1, $80k, versorgt Shops/Restaurants/Cafés/Office tower-weit anstatt nur in Reichweite — der "Lastenaufzug"-Effekt), `boiler-room` (2×1, $150k, **`singleton: true`**, −15% Wartung tower-weit via neuer `globalUndergroundMaintMul()` in `economy.ts`), `workshop` (2×1, $200k, +10% Datacenter / +8% EV-Charger / +5% Aufzug-Shaft), `laundry` (2×1, $180k, +12% Hotel / +8% Yoga / +6% Gym), `speakeasy` (3×1, $400k, höchste Rent-Rate im Spiel mit 80/min, nur abends 19-30h, weekendMul 1.6, **Bohemian+Luxe-Vibe-Powerhouse mit 3×Bohemian + 2×Luxe**, Anti-Synergie −5%/−3 Glück für Condos in 3 Etagen-Radius wegen Bass-Vibrationen), `wine-cellar` (2×1, $250k, +18% Restaurant / +12% Bar / +20% Speakeasy in der Nähe). **Neue Tech-Branch `underground`** (kupfer-bronze #a07c5c, 8 Nodes T1-T5): `und-foundation` (Tiefgarage+Lager unlocked), `und-cellar`, `und-boiler`, `und-laundry`, `und-workshop`, `und-speakeasy` (auch +6% Hospitality), `und-deeper` (-15% Aushub-Kosten via cost-mul auf operations+transport), `und-master` (+12% Hospitality, +5 Tower-Happiness). **Neue Synergy-Chain `underground`** ("Untergrund-Logistik") mit 13 neuen SYNERGY_RULES. **Renderer**: bespoke Innen-Motive für alle 7 Räume in `room-renderer.ts` (Tiefgarage mit Auto-Silhouetten + gelben Stellplatz-Linien + P-Schild + Sodium-Lampen-Glow; Speakeasy mit drei-Regal-Backbar-Flaschenwand + Kupfer-Theke + Cocktailgläsern + Neon-OPEN-Schild; Weinkeller mit X-Pattern-Wein-Regal + Eichenfass + Kerzenleuchter; Boiler-Room mit zylindrischem Tank + Manometern + glühender Ofentür + Rohrleitungen; Werkstatt mit Pegboard + Werkzeugen + Werkbank + Schraubstock; Wäscherei mit Frontlader-Reihe + Bullaugen + hängender Wäsche; Lager mit Regalen + Hubwagen). **24/7-Beleuchtung** für Untergrund via neuem `RoomRenderContext.isUnderground`-Flag (auto-set wenn `room.floor < 0`); `computeLitFraction` cappt Untergrund auf 55-100% Sockelwert ohne Tag/Nacht-Dimming. **Visual-Atmosphäre**: warmer Korridor-Glow (additive orange-gold-Streifen) unter jeder Untergrund-Etagen-Decke in `game-scene.ts`; Kupfer-Bronze-Floor-Labels für negative Floors; vertikale Foundation-Pillar-Linien im Untergrund-Hintergrund. **UI**: BuildMenu zeigt **`Untergrund`-Kategorie** automatisch (DISPLAY-Map `category: "Untergrund"`), Tooltip mit "⛏ Nur unter Floor 0 baubar (+25% Aushubkosten je Etage)" und "☝ Nur 1× pro Tower" für Singleton; RoomDetail zeigt **gold-bordered `⛏ UNTERGRUND`-Badge** für Räume unter 0; Float-Text bei Bau spiegelt jetzt die **echten Aushubkosten** (build store `effectiveCost(kind, floor)`). **Happiness-Faktor `parking`** in `computeHappinessReport` (PersonDetail zeigt 🅿). News-Templates für alle 7 Räume.
- **Phase 3.3** ✅ (2026-04-28) **Stack-Density-LOD** (`drawRoomBlock` in `apps/web/src/pixi/room-renderer.ts` + `isDensityModeActive` ticker-flip in `game-scene.ts`): when zoom drops below 0.6× the per-room renderer collapses to flat category-tinted bars (warm window-color hairline at top, 1px floor separator at bottom). On flip, person-dots / elevator cabs / stress-aura / synergy hints / floor-labels all hide and the MiniStackMap auto-blends out (it would be redundant). Toggleable via the new `densityMode` switch in `VisualOptionsHud` (Ansicht group, purple variant). **4 new room kinds:** `rooftop-bar` (3 cells, $750k, 3★, hospitality, weekend 1.55×, summer 1.40×) with backbar bottle-wall + pendant string-lights renderer; `yoga-studio` (3 cells, $280k, 2★, culture, weekend 1.30×) with shoji-wall + altar candle + lotus-pose mat figures; `podcast-studio` (2 cells, $300k, 2★, tech) with foam-wedge wall + ON-AIR sign + boom-mics + headphoned hosts + waveform monitor; `art-gallery` (3 cells, $480k, 3★, culture) with white-cube + track-lighting + 3 framed canvases + bronze sculpture pedestal + visitor silhouettes. Tech-tree adds `hos-skybar` (T4), `cul-yoga` (T2), `cul-gallery` (T4), `tech-podcast` (T3) unlock nodes. Full integration: ROOM_SPECS, ROOM_ECONOMY (with weekendMul + seasonRentMultiplier per kind), vibe WEIGHTS, CAPACITY, VISITOR_KINDS, news templates with {tenant} variants, ROOM_CATEGORY, WINDOW_COLOR, BODY_VARIANT, PROFESSION_COLOR, MiniStackMap CategoryKey, RoomDetail/PersonDetail labels, BuildMenu DISPLAY/ICON/SHORT entries.

## Controls (phase 2)

- Left click: place selected room, open detail pane, or pan
- Right click: demolish room (75% refund)
- Wheel: zoom toward cursor
- Arrow / WASD: pan
- +/- or 0: zoom in / out / reset
- Space: pause / resume
- 1 / 2 / 3: set speed to 1× / 3× / 9×
- Esc: cancel build selection / close modals
- ? or H: show keyboard help

## Working with Claude

- `/review` before merging.
- `/security-review` when touching auth, session, or save-load.
- `/simplify` after big changes.
- Update this file when conventions change.

### Verifying dependency and API changes
A green `pnpm -r run typecheck && pnpm -r run build` is **not** sufficient
evidence that a dependency bump is safe. Established the hard way, 2026-08:

- A removed module subpath (`fastify-plugin/plugin.js`) passed typecheck *and*
  build, then crashed the API at startup.
- `@fastify/cors` 11 narrowed its default `methods`, which no static check sees.
- `@fastify/cors` 11 alone broke the build because `@fastify/rate-limit` 10
  still wanted `fastify-plugin@5`. Plugin families move as a set.
- A CI run reported green against an outdated base; the same tree failed once
  merged into current `main`. Trust a local merge + verify over a PR's badge.

So: **boot the thing.** `pnpm --filter @vibescraper/api test` for API changes,
and for renderer/store changes launch the app and check the browser console —
zero errors, and confirm the sim actually advances (cash changes, clock moves),
not merely that the page mounts.

When a bump looks like a regression, build a control group before believing it.
A docker-action bump appeared broken until the same harness failed identically
with the *old* actions — the fault was the test setup, not the bump.
