# VibeScraper

A modern browser-based homage to Yoot Saito's **SimTower** (1994). Faithful to the original's charm (2D cross-section view, pixel aesthetic, tick-based sim), but with modern polish — WebGL rendering, smooth animations, responsive UI.

> Project codename during development: **SimTowerVibe** (vibe-coded SimTower remake). Renamed to **VibeScraper** in 2026-04. Some historical artefacts in `.claude/plans/` and persistent memory still use the old name; that is intentional — they are frozen-in-time docs.

## Tech Stack

- **Monorepo:** pnpm workspaces
- **Frontend (`apps/web`):** Vue 3 + TypeScript + Vite + **Pixi.js v8** (WebGL 2D). Pinia for state. Vue handles UI chrome (menus, HUD, modals); Pixi handles the tower canvas.
- **Backend (`apps/api`):** Fastify + TypeScript. Drizzle ORM. Postgres 16.
- **Shared (`packages/shared`):** Domain types and pure logic usable on both sides (e.g. save-game schema, economy formulas).
- **Tests:** Vitest.
- **Runtime:** Node.js 22+.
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

## Local Dev

```bash
pnpm setup     # install + start Postgres (one-shot bootstrap)
pnpm dev       # web + api in parallel; API auto-migrates on boot
```

Reset the dev DB to a clean slate:
```bash
pnpm db:reset  # destroys the dev volume; next API boot re-applies migrations
```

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
