---
name: add-room-art
description: Generate sprite-based artwork for a VibeScraper room kind (or street-level decor / vehicles / pedestrians) via PixelLab MCP and wire it into the layered sprite renderer. Use when the user asks to "add art for X", "generate sprites for Y room", or after a new room kind has been scaffolded with /add-room and now needs visuals beyond the legacy vector path. Captures the full pipeline (which PixelLab tools to use, what NOT to generate, how to add per-instance diversity).
---

# /add-room-art — generate + wire sprite artwork

Companion to `/add-room` (which only scaffolds spec/economy/legacy renderer). Use this *after* the room exists and you want it to render via the sprite path. The same pipeline is reused for street-level assets (vehicles, trees, lamps, pedestrians, props) — they live under `apps/web/src/assets/<family>/` with a flat folder layout instead of `assets/rooms/<family>/`.

## Quota budget (2026-04)

- **PixelLab subscription:** 2000 generations / month. Burn rate matters but isn't dire.
- **Concurrency cap:** 8 in-flight jobs at once (server-side). When you hit `429 ConcurrencyLimit`, use `ScheduleWakeup` for ~60s rather than tight-polling.
- **Per-feature budget guideline:** ~3–5 calls per room. Polish passes (street decor, vehicles, vibes) ~10–15 calls. Use the headroom for *polishing the whole game*, not for hero rooms only.
- The previous "40/day" cap is gone — but still be deliberate. Failed regens and one-off "what if" experiments add up.

## Which API to use

- **`mcp__pixellab__create_object`** with `directions=1, n_frames=1, view="side"` — current default for all 2D side-view assets (rooms, vehicles, pedestrians, decor). Returns one finished frame.
- **`mcp__pixellab__create_map_object`** — older API, still works but background-removal is more aggressive (eats uniform textures and faint shadows). Prefer `create_object` for new work.
- **`mcp__pixellab__get_object`** to poll completion. ~30–90s typical. Object `status` becomes `completed` when ready; URLs are inside `rotations[]`.
- **`mcp__pixellab__animate_object`** to attach a walk-cycle / motion-cycle to a completed 1-direction object. Frame counts: 4, 6, 8, 10, 12, 14, 16. **A `frame_count=4` job actually returns 5 frames** — index 4 is a duplicate of index 0 to close the cycle. Animation jobs occasionally fail outright ("Generation failed") with no useful reason; retry once with a slightly reworded prompt and it usually succeeds. Each animation costs 1 generation regardless of frame count.

## Animation download URL pattern

The animation download is **not** exposed through the obvious `/mcp/objects/{id}/download` endpoint or any documented MCP tool — that just returns the static rotation. To actually fetch frame PNGs, hit Backblaze direct:

```
https://backblaze.pixellab.ai/file/pixellab-characters/objects/{root}/{object_id}/animations/{animation_id}/{direction}/{frame}.png
```

- `{root}` is the storage root in the `Storage URLs` line of `get_object` (currently `9b5a87b3-e049-4bcc-b1be-1e7bad295b44` for our account).
- `{direction}` is `unknown` for 1-direction objects (or `south`, `north-east`, etc. for 8-dir).
- `{frame}` is a 0-indexed integer; only frames `0..frame_count-1` need to be downloaded — the `frame_count`th frame is the cycle-closing duplicate.

The `Download` link in `get_object`'s response is **only** for the static base. Animation frames must be pulled via the URL above.

### Frame 0 == static base

For 1-direction walk-cycle animations, `frame_0.png` is byte-identical to the original static rotation (the rest pose). Don't be confused into thinking the animation skipped a frame.

## Animation file convention

Frames are saved alongside the base asset in the same folder, named `<base_id>__<animName>__f<n>.png`:

```
apps/web/src/assets/street-decor/
├── pedestrian_business_01.png            # static base
├── pedestrian_business_01__walk__f0.png  # walk frame 0 (== static)
├── pedestrian_business_01__walk__f1.png
├── pedestrian_business_01__walk__f2.png
└── pedestrian_business_01__walk__f3.png
```

The double-underscore separator is intentional — it makes the regex `^(.+)__([a-z0-9]+)__f(\d+)$` unambiguous regardless of how many underscores appear in the base id.

The loader (`street-decor-asset-loader.ts`) detects this pattern at module-init time and exposes `getPedestrianAnimation(baseId, animName) → Texture[] | null`. The renderer cycles frames at a configurable FPS (currently 7) scaled by the entity's actual ground speed, so the stride visually matches forward travel — no "moonwalk" artifacts when speed multipliers change.

## Seasonal asset tagging

Single-frame assets can carry a season tag via filename: `tree_oak_winter_01.png` parses as `season="winter"`, `tree_oak_01.png` as `season="all"`. The loader's `getDecorAssetsForSeason(kind, season)` returns the matching subset for the current season; falls back to `season="all"` when no season-specific variant exists. This lets us add winter-tree variants without rewriting picker logic — just drop the PNG.

## Hard rules learned from the office pilot

These are non-obvious. Skipping them wastes PixelLab quota or produces diversity-free clones.

### Don't generate walls or floors via PixelLab
PixelLab's `create_map_object` is for **discrete props with transparent background**. Its background-removal pass eats uniform textures — wall and floor generations come back as either tiny blobs or empty canvases. This is documented in [GENERATION_PLAN.md](../../../apps/web/src/assets/rooms/office/GENERATION_PLAN.md).

Walls and floors go in `room-sprite-renderer.ts` `drawShell()` as programmatic `Graphics`, with a per-family `ShellPalette` so each room instance picks slightly different colors.

### What CAN be generated via PixelLab
Discrete props with clear silhouettes:
- **Hero furniture** (desk_cluster, kitchen_block, bar_counter, treadmill_row, …) — one per room kind, anchored center-bottom, scaled-to-fit
- **Window strips** (decorative front-of-room band) — one per room kind, scaled-to-fit (NOT tiled — see "scale-to-fit > tile" below)
- **FG accent props** (plant, signage, mannequin, …) — anchored to a corner, often with `presence < 1` so some instances skip them

A typical room budget is **3–4 PixelLab calls** + programmatic shell.

### `view: "side"` is mandatory — and demand strict orthographic
We render front-view cutaway rooms (the SimTower convention). Top-down or isometric views don't compose into the cross-section. Use `create_map_object` with `view: "side"`.

**Critical:** without explicit anti-perspective wording, PixelLab applies wildly different amounts of 3/4-perspective per object — wide objects like tables get strong perspective, tall thin ones (plants, cabinets) stay flat. Result: a row of mixed assets looks visually inconsistent.

Always include this wording in every prompt:
> Strict orthographic side view — completely flat, no perspective rotation, all surfaces parallel to the camera, no foreshortening, no 3/4 angle, no diagonal lines. Depth conveyed only via shading, not via geometric perspective.

**This anchor alone is not enough** (validated 2026-04-30 gym fix). The model treats it as a soft constraint and still emits 3/4-perspective items. You must ALSO supply *positive framing context* — concrete reference styles the model can imitate:

> Technical-illustration style: like a side elevation drawing, an architectural blueprint, or a classic 2D platformer game asset.

Both lines together. The first tells the model what NOT to do; the second tells it what TO do. The second is the more important line in practice.

**Multi-item caveat:** asking for "a row of N items" produces a 2D grid composition (e.g. 3+2 perspective arrangement) instead of a row of side-profiles. Generate ONE item in clean profile and tile via the renderer's `back-aspect-preserved` placement (with `repeat: true`) or use `pickFrom` for variety.

### PixelLab returns square images — but autocrop fixes the placement issue
Even when you request `width: 128, height: 32`, the result may come back 128×128 with the content centered and transparent margins.

The loader's `autoCropTexture()` (in `room-asset-loader.ts`) detects the alpha bounding box of each loaded PNG and rebuilds the texture with a tight `frame`. This means `Sprite.anchor.set(0.5, 1)` snaps the **visible content**'s bottom to the placement Y — sprites no longer "float" above the floor.

Side effects to be aware of:
- `bottomInset` should be `0` or `1` for new recipes (was 5 historically to compensate for padding — now over-compensates).
- `widthFrac` for fg-corner uses the cropped width, so visual size matches expectations.
- Don't manually crop assets in an image editor before saving — autocrop handles it cleanly and keeps the source file readable for human inspection.

### Cache check uses our own `loadedUrls` Set, not Pixi's
`Assets.cache.get(url)` warns on miss, which floods the console because `redrawRooms()` runs every tick. The loader maintains a `loadedUrls: Set<string>` that's populated *after* `Assets.load()` resolves; `getCachedTexture` only calls into Pixi when the URL is in that set.

## Diversity is required, not optional

Without it, a row of 5 offices looks like a copy-paste. The implementation supports four orthogonal diversity dimensions via `LayerSpec`:

| Field | Effect | Recommended |
|---|---|---|
| `tintPalette` | Per-instance `Sprite.tint` from the list | 4–6 entries with `0xffffff` (no tint) as one of them |
| `presence` | Probability the layer renders at all | 0.4–0.7 for accents; 1 (omit) for the always-rendered hero |
| `pickFrom` | Pick one role from a list per seed (e.g. sofa OR bed) | 2 entries for binary alternation (living/sleeping condo); 3+ for richer variation |
| `jitter` | Max ±px per axis | 3–5 px on hero x; 1–2 px on accents |
| `placement.corner: "either"` | Seed-driven left/right flip for fg-corner | Use when only ONE accent prop exists; for two accents anchor each to a fixed corner so they don't overlap |

Plus the `ShellPalette` per family — wall colors should have **bigger chroma deltas than feel safe** in isolation, because the dark `BODY_BASE` layer underneath flattens them.

**For two accent props** (e.g. office plant + water cooler) use BOTH `fg` and `fg2` layer slots — they have separate Containers so the second doesn't clobber the first. Anchor each to a fixed corner (`"left"` / `"right"`, NOT `"either"`) and let `presence` decide whether each appears independently.

Plus the `ShellPalette` per family — wall colors should have **bigger chroma deltas than feel safe** in isolation, because the dark `BODY_BASE` layer underneath flattens them.

## Pipeline

### 0. Preconditions
- `/add-room` has run (RoomKind exists in shared, ROOM_SPECS entry, legacy renderer fallback works).
- PixelLab MCP is connected (`claude mcp list` shows `pixellab: ✓ Connected`).
- Daily PixelLab budget check: ~3–5 calls per room. If we're past 30/40 today, defer.

### 1. Plan the asset list
For each new room, write a `GENERATION_PLAN.md` in its asset folder before any tool call. List:
- Filename (`<role>_<variant>.png`)
- One-line description
- Size hint (target res, knowing it'll likely come back square)
- Whether `presence`/`tintPalette`/`jitter` will be applied

Keep to 3–4 PixelLab calls. Programmatic wall + floor are implied (always).

### 2. Generate the hero piece first
Always generate the most important asset (`hero` layer) first as a style benchmark. If it looks wrong, iterate the prompt 1–2 times before committing to the rest of the batch — saves quota.

Use `view: "side"`, `outline: "selective outline"`, `shading: "medium shading"`. Detail: `"high detail"` for hero, `"medium detail"` for accents.

Prompt template that worked for the office:
```
{One-line description of the object}
Side view, slight 3/4 perspective.
Standalone object, transparent background, no other objects, no floor, no wall.
Cozy modern workplace, semi-pixel-art clean 2D game asset style.
```

Anchor adjectives ("cozy", "modern", "semi-pixel-art") matter — they pull the model toward our visual style.

### 3. Generate the rest in parallel
PixelLab jobs are async (~30–90s per asset). Fire the remaining 2–3 in parallel via separate `mcp__pixellab__create_map_object` calls. Poll via `mcp__pixellab__get_map_object` after ~2 min.

### 4. Download
```bash
curl --fail -s -o "apps/web/src/assets/rooms/<family>/<role>_<variant>.png" \
  "https://api.pixellab.ai/mcp/map-objects/<id>/download"
```
The `--fail` flag is critical — without it curl saves error responses as files.

### 5. Wire into `room-sprite-renderer.ts`
Add (or extend) the recipe in `ROOM_SPRITE_SPECS`:

```ts
<roomKind>: {
  family: "<asset family folder name>",
  shell: <FAMILY>_SHELL,  // see below
  layers: [
    { layer: "back", role: "window_strip", placement: { kind: "back-scaled", topInset: 3, height: 12 }, alpha: 0.92, tintPalette: WINDOW_TINTS },
    { layer: "hero", role: "<hero_role>", placement: { kind: "hero-centered", bottomInset: 5, maxHeightFrac: 0.6 }, jitter: { x: 4 } },
    { layer: "fg", role: "<accent>", placement: { kind: "fg-corner", corner: "either", bottomInset: 5, widthFrac: 0.22 }, presence: 0.55, tintPalette: ACCENT_TINTS, jitter: { x: 1 } },
  ],
},
```

Define a per-family `ShellPalette` near the top of the file:
```ts
const <FAMILY>_SHELL: ShellPalette = {
  walls: [/* 5–7 wall colors with bigger spread than feels safe */],
  floors: [/* 4–5 floor colors */],
  floorAccent: [/* 4–5 specular highlights */],
  wainscot: [/* 4–5 trim colors */],
};
```

### 6. Verify visually
Restart dev (`pnpm dev`), then run the verification script with the URL adjusted:
```bash
DEV_URL=http://localhost:<port> node scripts/verify-office-sprite.mjs
```
(It's office-specific today; copy + tweak for the new kind, or generalize when you've added 3+ rooms.)

The screenshot should show 5–6 rooms of the new kind in a row with **visible** diversity (different fg-prop corners, presence variation, wall color shifts). If they look identical, increase the palette spread / jitter / presence delta — don't ship the visually-identical version.

### 7. Update GENERATION_PLAN.md
Record what shipped vs. what failed. The office plan ([apps/web/src/assets/rooms/office/GENERATION_PLAN.md](../../../apps/web/src/assets/rooms/office/GENERATION_PLAN.md)) is the template.

## Acceptance check

- `pnpm -C apps/web typecheck` passes
- `pnpm -C apps/web build` passes
- 5+ rooms placed side-by-side show visible variation in screenshots
- Daily PixelLab usage stays under 40
- The Graphics-based vector renderer for this kind is **left in place** as a fallback (do not delete)

## Anti-patterns

- ❌ Generating walls or floors via PixelLab (waste of quota)
- ❌ Adding a room recipe with no `tintPalette`/`presence`/`jitter` — produces visible clones
- ❌ Using `TilingSprite` for assets that already contain a complete motif (window strip with two windows) — the gaps multiply
- ❌ `Assets.cache.get(url)` from a hot path — floods console with cache-miss warnings
- ❌ Removing the legacy vector renderer for the kind — breaks fallback when an asset URL changes
- ❌ Burning >5 PixelLab calls on one room — if the hero benchmark looks bad after 2 retries, switch to programmatic for that piece
