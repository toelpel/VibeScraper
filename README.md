# VibeScraper

A modern browser homage to **SimTower** (Yoot Saito, 1994). Build, staff, and grow a skyscraper — from a lone lobby to a five-star megastructure with a cathedral on the roof.

> Phase 3.2 shipped: persistent named-tenant simulation with daily routines, real elevator routing (SCAN-scheduled cabs with animated doors and queue dots), procedural WebAudio score + SFX, fire events with evacuation, weekday/weekend cycle, per-person happiness model with move-out logic, Mood-Overlay heatmap (M), Three.js 3D mode with full furniture detail, Skyline-Rivalen, Synergie-Ketten, Demand-Hud, Tech-Tree (60 nodes / 6 branches, hotkey T), onboarding tutorial, full German UI.

## Prerequisites

- Node.js 26+ (see `.nvmrc`)
- [pnpm](https://pnpm.io/) — version is pinned in `package.json` (`packageManager`). Node 26 no longer bundles Corepack, so run `npm install -g corepack && corepack enable` once and pnpm picks the pinned version up
- Docker Desktop (for Postgres)

## Quick start

```bash
cp .env.example .env
pnpm setup                 # installs deps + starts Postgres in Docker
pnpm dev                   # runs api (:3000) and web (:5173) in parallel
```

The API auto-applies pending Drizzle migrations on every boot, so the first start brings the schema up before serving requests.

Open http://localhost:5173 — you should see a nighttime sky with a single lit lobby on the ground floor.

## Repo layout

```
apps/
  web/        Vue 3 + Vite + Pixi.js client
  api/        Fastify + TypeScript server
packages/
  shared/     Shared types and pure game logic (import as @vibescraper/shared)
docker/       Dockerfiles and nginx config
```

## Scripts

| Command              | What it does                             |
|----------------------|------------------------------------------|
| `pnpm setup`         | First-run bootstrap: install + DB up     |
| `pnpm dev`           | web + api in parallel, with HMR          |
| `pnpm build`         | Production builds of every workspace     |
| `pnpm typecheck`     | `tsc --noEmit` across the monorepo       |
| `pnpm test`          | Vitest across the monorepo               |
| `pnpm db:up`         | Start dev Postgres via docker compose    |
| `pnpm db:down`       | Stop dev Postgres                        |
| `pnpm db:migrate`    | Apply pending migrations manually        |
| `pnpm db:reset`      | Nuke the dev DB volume + restart fresh   |

## Production

### Local prod-style smoke test

```bash
cp .env.example .env
docker compose up -d --build
```

- Web served by nginx on `:8080`
- API on `:3000` (with auto-migrate on boot)
- Postgres not exposed externally (only on the compose network)

### Homelab deploy (Traefik + GHCR)

The CI workflow (`.github/workflows/ci.yml`) builds the API and Web images on every push to `main` and publishes them to `ghcr.io/<owner>/vibescraper-{api,web}:latest`.

**One-time setup on the homelab host:**

```bash
docker network create apps                      # Traefik-shared network (only if not already present)
cp .env.homelab.example .env                    # set IMAGE_OWNER, POSTGRES_PASSWORD, PUBLIC_HOST, …
echo $GHCR_PAT | docker login ghcr.io -u <user> --password-stdin   # only if the GHCR repo is private
```

**Initial / update deploy:**

```bash
docker compose -f docker-compose.homelab.yml pull
docker compose -f docker-compose.homelab.yml up -d
```

That's it — on first start Postgres comes up healthy, the API container then waits for it, applies all pending Drizzle migrations, becomes healthy itself, and only then does the Web container (nginx) start serving requests.

**Backup the dev/prod data volume:**

```bash
docker run --rm -v vibescraper-pgdata:/data -v $(pwd):/backup alpine \
  tar czf /backup/vibescraper-pgdata-$(date +%F).tgz -C /data .
```

## Design & conventions

See [CLAUDE.md](./CLAUDE.md) for the vision, stack rationale, and coding conventions.

## Controls in-game

| Action                        | Binding                       |
|-------------------------------|-------------------------------|
| Place room / pan              | Left click / drag             |
| Demolish (75% refund)         | Right click                   |
| Zoom                          | Mouse wheel                   |
| Pan                           | Arrow keys / WASD             |
| Pause / resume                | Space                         |
| Speed 1× / 3× / 9×            | 1 / 2 / 3                     |
| Cancel build selection        | Esc                           |
| Reset view                    | 0                             |
| Tech-Tree                     | T                             |
| Mood-Heatmap                  | M                             |
| Keyboard help                 | ? or H                        |

## Roadmap

- **Phase 0 — Scaffold** ✅
- **Phase 1 — Start screen, build, sim loop, economy** ✅
- **Phase 2 — Stars, crises, elevators, tenants, quests, commute** ✅
- **Phase 2.5–2.8 — Faux-3D depth, Skyline-Rivalen, persistent persons, 3D mode, stories+happiness** ✅
- **Phase 3 — Real elevator routing, weekday cycles, fire event, procedural audio, tutorial** ✅
- **Phase 3.1 — Tech-Tree (60 nodes / 6 branches)** ✅
- **Phase 3.2 — Person-driven sim (state machine, real elevator cabs, queues)** ✅
- **Phase 4 — Open plans:** Object-Catalog expansion, full Seasons & Holidays, Rival-Events + Skyline-View, Underground floors, Cathedral wedding-win, Campaign mode, Photo-mode. See [`.claude/plans/`](./.claude/plans/) for detail.

## Skills used during development

- `/add-room` — scaffold a new room type end-to-end
- `/save-migration` — bump schema version + write migration stub
- `/screenshot` — capture a view via Playwright
- `/design-review` — review visual work against the style guide
- `/playtest-critic` — spawn a player-agent subagent to critique the build
- `/pitch` — generate three fresh feature ideas
