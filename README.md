# VibeScraper

**A tower-building sim for the browser — a modern homage to *SimTower* (Yoot Saito, 1994).**
Start with a single lobby and grow it into a five-star skyscraper with offices, condos, hotels, a speakeasy in the basement and a cathedral on the roof. Every tenant is a person with a name, a home, a job and an opinion about your elevators.

![A five-star tower at dusk](docs/screenshots/tower-dusk.png)

<p align="center">
  <a href="https://toelpel.github.io/VibeScraper/"><b>▶ Play in your browser</b></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/toelpel/VibeScraper/releases/latest"><b>⬇ Download for Windows</b></a>
</p>

> **Project status: finished, no longer actively developed.** The game is complete and playable from the first lobby to the wedding in the cathedral. Issues and pull requests may go unanswered. You are welcome to fork it.
>
> **Language:** the in-game UI is **German**.

## Play

| | |
|---|---|
| **Browser** | Open **https://toelpel.github.io/VibeScraper/**. Works in current Chrome, Edge and Firefox on desktop. Mobile browsers have a touch layout, but the game is meant for a mouse. |
| **Windows** | Download from the [latest release](https://github.com/toelpel/VibeScraper/releases/latest): `VibeScraper-…-portable.exe` runs without installing; `VibeScraper-…-setup.exe` installs it with a Start menu entry. |
| **Offline / self-hosted** | `VibeScraper-…-web.zip` from the same release is the static build. Serve the folder with any static web server (e.g. `npx serve`). Opening `index.html` straight from disk does not work, because browsers block audio worklets on `file://`. |

**Windows SmartScreen:** the `.exe` files are not code-signed, so Windows shows *"Windows protected your PC"* on first launch. Click **More info → Run anyway**. The Windows build needs the Microsoft Edge WebView2 runtime, which Windows 10 and 11 already include.

**Your saves** are stored locally: in the browser's IndexedDB, or in `%LOCALAPPDATA%\io.github.toelpel.vibescraper` for the Windows app. There is no server and no account. Use **Laden → export** to back up a tower as a JSON file, and **JSON-Save importieren** on the start screen to restore it, including into the other version.

## Screenshots

| | |
|---|---|
| ![Daytime](docs/screenshots/tower-day.png) | ![Room interiors up close](docs/screenshots/interiors.png) |
| ![Tech tree](docs/screenshots/tech-tree.png) | ![Scenarios and daily challenge](docs/screenshots/scenarios.png) |

## Features

- **The SimTower core:** a cross-section tower, 1★ to 5★ star progression gated by population and amenities, rent and maintenance, and a wedding in the cathedral as the win condition.
- **Real elevators:** every cab runs SCAN scheduling with an 8-person capacity, and tenants queue, board and ride. Commute time feeds happiness, and unhappy tenants move out.
- **People, not dots:** each resident, hotel guest and employee is a named person with an archetype, home, workplace, best friend and sometimes a pet. They follow daily routines, and a news ticker tells their stories.
- **34 room types:** classic rooms plus modern additions such as co-working, data centers, podcast studios, rooftop bars and an art gallery. Seven underground rooms include parking, a wine cellar and a speakeasy.
- **Tech tree:** 74 research nodes in 7 branches, paid for with points from quests and star upgrades.
- **Tower vibe:** your room mix gives the tower an identity: Corporate, Bohemian, Luxe, Gritty or Eco.
- **Living world:** day/night, weekdays and weekends, seasons and weather. Events include fires with evacuation, blackouts, storms, VIP visits and viral moments. Four rival towers grow on the skyline as you do.
- **Replay layer:** 8 handcrafted scenarios, a daily challenge that is the same for everyone, seeded random challenges, medals and 24 achievements.
- **Presentation:** WebGL rendering with Pixi.js, hand-made pixel-art interiors, a sampled-instrument soundtrack and an optional Three.js 3D diorama mode.

## Controls

| Input | Action |
|---|---|
| Left click | Place the selected room; with nothing selected, open the room's details |
| Click + drag (build mode) | Lay a row or column of the selected room |
| Right click on a room | Demolish it (75 % refund) |
| Drag / middle mouse / right-drag on empty space | Pan |
| Wheel, `+` / `−` · `0` | Zoom · frame the whole tower |
| Arrow keys / WASD | Pan |
| `Space` · `1` `2` `3` | Pause · speed 1× / 3× / 9× |
| `B` · `T` | Build menu · tech tree |
| `M` · `Shift+M` | Mood map · metropolis view |
| `K` · `L` | Photo mode · album |
| `Esc` · `?` / `H` | Cancel / close · keyboard help |

## Building from source

Requirements: **Node.js 26+** and **pnpm** (the version is pinned in `package.json`). Node 26 no longer ships Corepack, so install it once: `npm install -g corepack && corepack enable`.

```bash
pnpm install
pnpm dev          # builds packages/shared, then starts Vite on http://localhost:5173
```

| Command | What it does |
|---|---|
| `pnpm dev` | Dev server with hot reload |
| `pnpm build` | Production build of every workspace; the game ends up in `apps/web/dist` |
| `pnpm typecheck` | TypeScript and vue-tsc across the monorepo |
| `pnpm test` | 166 Vitest unit tests for the game rules |

### Windows app

The desktop app is a thin [Tauri 2](https://tauri.app/) shell around `apps/web/dist`. It additionally needs the [Rust toolchain](https://rustup.rs/) and the MSVC build tools.

```bash
pnpm --filter @vibescraper/shared build
pnpm --filter @vibescraper/web build
pnpm --filter @vibescraper/desktop desktop:build
# → apps/desktop/src-tauri/target/release/vibescraper.exe
#   apps/desktop/src-tauri/target/release/bundle/nsis/*-setup.exe
```

### Releases

- Every push to `main` deploys the web build to GitHub Pages (`.github/workflows/ci.yml`).
- Pushing a tag `v*` builds the Windows app and the web zip and publishes a GitHub release with `RELEASE_NOTES.md` as its text (`.github/workflows/release.yml`).

## How it is built

```
apps/
  web/       Vue 3 + TypeScript + Vite; Pixi.js v8 draws the tower, Vue the HUD
  desktop/   Tauri 2 shell for the Windows build
packages/
  shared/    Pure, deterministic game rules: economy, elevators, people,
             happiness, tech tree, scenarios, save schema and migrations
docs/        Screenshots for this README
scripts/     Playwright helpers (screenshots, bot playthroughs, visual checks)
```

- **Deterministic simulation:** the game advances in ticks (1 tick = 1 sim-minute). Given a seed and the player's inputs, the result is reproducible. Rendering is decoupled and interpolates.
- **Saves:** the save game is plain JSON with a `schemaVersion` and forward migrations (`packages/shared/src/save-io.ts`). An old save always loads in a newer build.
- **Art:** room interiors are layered sprites (`apps/web/src/assets/`), with a vector fallback renderer.
- **Audio:** music is composed procedurally into MIDI and played through [SpessaSynth](https://github.com/spessasus/SpessaSynth) with the GeneralUser GS SoundFont.

The project was built with heavy use of AI coding agents. `CLAUDE.md` and `.claude/` hold the conventions and design notes that steered them; `.claude/plans/` holds the design documents of individual features.

## License and credits

- **Code and game assets:** [MIT](LICENSE).
- **Pixel art:** generated with [PixelLab](https://pixellab.ai/). PixelLab's terms let the creator use and distribute these outputs freely, but forbid using them to train other AI models without PixelLab's permission. Please respect that if you reuse the art.
- **SoundFont:** [GeneralUser GS](https://github.com/mrbumpy409/GeneralUser-GS) by S. Christian Collins, used under its own free license.
- **Fonts:** Inter, Limelight and JetBrains Mono (SIL Open Font License), bundled via Fontsource.
- Third-party libraries are listed in `pnpm-lock.yaml` and keep their own licenses.

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for details.

*VibeScraper is a fan-made homage. It is not affiliated with or endorsed by the rights holders of SimTower (Yoot Saito / OPeNBooK, Maxis, Electronic Arts), and it contains none of the original game's code, art or sound.*
