---
name: room-fix
description: Fix one room kind's quality issues end-to-end (regenerate broken assets, audit density spec, verify before/after). Use after /room-review flagged a kind, or when the user says "fix the gym" / "regenerate the cathedral" / etc. REQUIRED ARG: a single room kind (e.g. `gym`). Connects /room-review (diagnosis) and /add-room-art (generation) into a single fix loop with hero-first validation and explicit density audit.
---

# /room-fix &lt;kind&gt; — fix one room end-to-end

Connector skill. Glues `/room-review` (which produces the diagnosis) to `/add-room-art` (which generates assets) into a tight workflow that prevents the most common failure modes:

- Burning PixelLab quota on a batch before validating the hero looks right
- Regenerating assets but skipping the spec audit, so the room is still empty
- Fixing assets but skipping the verification capture, so we don't actually know it improved

## When to use

- After `/room-review` flagged a specific kind
- User says "fix the gym" / "regenerate the cathedral" / "the lobby looks bad"
- Single-room test runs before scaling up an art-quality push

## When NOT to use

- For new kinds that don't exist yet — that's `/add-room` followed by `/add-room-art`
- For pure code fixes that don't touch assets (e.g. the `back-aspect-preserved` placement) — just edit directly
- For fixes that span >2 kinds — run them sequentially as separate `/room-fix` invocations so each gets its own validation loop

## Required input

A single `RoomKind` (e.g. `gym`, `cathedral`, `coworking`). If the user invoked it without an arg, ask which kind — don't guess.

## Preconditions

- Latest `/room-review` report exists in `f:/tmp/room-review-<date>.md` — re-run `/room-review <kind>` first if it's stale or missing
- Dev server running on http://localhost:5173
- PixelLab MCP connected (`claude mcp list` shows `pixellab: ✓ Connected`)
- Quota budget: this skill assumes 3-8 PixelLab calls per run. Cathedral-tier full regenerations sit at the upper bound; gym/library/coworking-tier asset swaps sit at 3-5.

## Workflow

### 1. Read the diagnosis

- Open the latest `/room-review` report; extract the per-kind row + Findings entries for this `<kind>`.
- Open `apps/web/src/pixi/room-sprite-renderer.ts` and read `ROOM_SPRITE_SPECS.<kind>` (or the matching family). Count fg/fg2 layers, note `presence` values, note which roles use `back-scaled` vs other placements.
- Open `apps/web/src/assets/rooms/<family>/GENERATION_PLAN.md` if it exists. Note which assets are already there.
- Capture a *current-state* close-up via showroom for the before-baseline:
  ```bash
  node scripts/screenshot.mjs \
    --url "http://localhost:5173/?day=0.5&occupancy=0.7&variants=6&gallery=0&kinds=<kind>#showroom" \
    --out "f:/tmp/room-fix-<kind>-before.png" --viewport 1200x600 --wait 4500 --scale 1
  ```
- Read the before-image so you can self-verify the after-image actually shows improvement.

### 2. Plan the fix (write it before doing anything)

Output a short plan in chat (or as a temp markdown file under f:/tmp/room-fix-&lt;kind&gt;-plan.md if it gets long). Three buckets:

- **Code fixes** — concrete edits to `room-sprite-renderer.ts` (spec changes, ShellPalette widening, placement swaps).
- **Asset regenerations** — which existing PNGs to replace, with the prompt sketch.
- **Asset additions** — new accent props to introduce, with the prompt sketch.

If the kind is affected by **failure-mode B (horizontal stretching)**, the code-fix bucket MUST include either (a) switching the offending layer to a non-stretching placement, or (b) introducing the `back-aspect-preserved` placement variant if it doesn't exist yet. Without this, regenerated assets will stretch again.

### 3. Hero-first validation (do NOT skip)

Pick the **most important** asset to regenerate (typically the `hero` role). Generate it FIRST, alone, via `mcp__pixellab__create_object`. Use the canonical strict-orthographic prompt anchor from `add-room-art/SKILL.md`:

> Strict orthographic side view — completely flat, no perspective rotation, all surfaces parallel to the camera, no foreshortening, no 3/4 angle, no diagonal lines. Depth conveyed only via shading, not via geometric perspective.
>
> Standalone object, transparent background, no other objects, no floor, no wall.
>
> Cozy modern \[domain — e.g. "fitness" / "library" / "co-working space"\], semi-pixel-art clean 2D game asset style.

Wait for completion. Download. Drop into the asset folder.

**Capture again** with the new hero in place:
```bash
node scripts/screenshot.mjs \
  --url "http://localhost:5173/?day=0.5&occupancy=0.7&variants=6&gallery=0&kinds=<kind>#showroom" \
  --out "f:/tmp/room-fix-<kind>-hero-check.png" --viewport 1200x600 --wait 4500 --scale 1
```

Read the image. Check explicitly:
- Failure-mode A (perspective): asset rendered flat, no diagonal lines, no rotation?
- Failure-mode D (pixelation): edges crisp at the rendered size?
- Failure-mode E (style drift): does it sit visually next to the room's existing assets without screaming "different game"?

If the hero fails any check, **iterate the prompt** (1-2 retries with adjusted wording) BEFORE moving on. Burning 5 more PixelLab calls on a botched hero just wastes quota — every batch member will copy the hero's style.

### 4. Batch-execute the rest

Once the hero is validated, fire the remaining asset regenerations in parallel via separate `mcp__pixellab__create_object` calls. PixelLab cap is 8 concurrent jobs — stay under it. Poll via `mcp__pixellab__get_object` after ~90s.

Download each completed PNG to its target path. Use `--fail` on curl to avoid saving HTML error responses as PNG files.

### 5. Density audit (do NOT skip)

Independent of regeneration. Even if all assets look great individually, a 1-layer spec produces hollow rooms — that's the user's #1 complaint. Audit:

- **Count accent layers**: how many `fg`/`fg2` slots? If <2, add one.
- **Inspect `presence` values**: <0.7 means the layer rolls absent more than 30% of the time. For corner accents this is fine; for room-defining props (e.g. cinema's projector booth) it's too aggressive — push toward 0.8.
- **Inspect ShellPalette**: walls/floors/wainscot — are there <4 entries? If yes, widen. The dark BODY_BASE flattens close-chroma palettes; you need bigger deltas than feel safe.

If density is still poor after the regeneration pass, generate 1-2 *additional* accent props (poster, plant, side-table, signage) and route them through the new fg2 layer. This is the difference between "rooms with fixed assets" and "rooms that feel alive".

### 6. Verify (after-capture)

```bash
node scripts/screenshot.mjs \
  --url "http://localhost:5173/?day=0.5&occupancy=0.7&variants=6&gallery=0&kinds=<kind>#showroom" \
  --out "f:/tmp/room-fix-<kind>-after.png" --viewport 1200x600 --wait 4500 --scale 1
```

Read both `before` and `after` images. Score the after-state against the same rubric `/room-review` uses. Specifically check:

- All failure modes from the original diagnosis: are they gone?
- Density: do all 6 variants look populated?
- Variants: are they visibly different at a glance?

If anything fails verification, iterate. Don't ship a "fixed" room that still triggers the user's complaints.

### 7. Update the docs

- `apps/web/src/assets/rooms/<family>/GENERATION_PLAN.md` — record what shipped, what was iterated, what was newly added. Future-you reading this in 6 weeks needs to know.
- If the spec changed, the GENERATION_PLAN's "presence/tintPalette/jitter" notes need updating.

### 8. Report

Reply to the user with:
- Path to before/after screenshots
- 3-bullet summary of what changed (code, regenerated, added)
- The new rubric scores for this kind vs. the previous report's scores
- PixelLab calls consumed
- Anything that didn't work / that still needs follow-up

## Acceptance check

- `pnpm -C apps/web typecheck` passes
- `pnpm -C apps/web build` passes
- Before/after captures both exist; the after-capture shows visible improvement
- The kind's row in `ROOM_SPRITE_SPECS` has ≥2 accent layers and a ShellPalette with ≥4 entries on each axis
- GENERATION_PLAN.md updated
- PixelLab quota burned <8 calls per kind (escalate to user if this looks likely to overshoot)

## Anti-patterns

- ❌ Skipping the hero-first validation and batching all assets at once — guarantees you burn 5 calls on a style that's wrong
- ❌ Regenerating assets but not auditing the spec — the user will ask "why is it still empty?"
- ❌ Capturing only the after-state — without a before-capture, neither you nor the user can see what improved
- ❌ Iterating the prompt without the canonical strict-orthographic anchor — that's how we got 3D gym assets in the first place
- ❌ Treating the report's "Top 3 actions" as authoritative for one kind — those rank fixes across rooms, not within one. Re-derive the per-kind plan from the failure-mode taxonomy.

## Pipeline lessons (validated by gym fix, 2026-04-30)

These are the non-obvious patterns surfaced when we ran the first end-to-end /room-fix. They apply to every subsequent regen.

### L1. The strict-orthographic anchor alone is NOT enough

The canonical "Strict orthographic side view — completely flat..." wording from add-room-art/SKILL.md is necessary but insufficient. The gym treadmill came back with 3/4 perspective even with the full anchor. What turned the result around was adding **framing context**:

> Technical-illustration style: like a side elevation drawing, an architectural blueprint, or a classic 2D platformer game asset.

This gives the model a concrete *reference style* it knows how to emit (blueprints, platformer art) instead of asking it to suppress 3D in the abstract. Always include this framing line when generating room assets.

### L2. "Row of N items" prompts produce grids, not rows

When you ask PixelLab for "a row of 3 treadmills" / "5 chairs in a line", it interprets *multiple items* as license to arrange them in a 2D composition — typically 3+2 or 2+2+1 with mild 3/4 perspective per item. The result reads as "stuff arranged on a table" instead of "side view of a row".

**Fix:** generate ONE item in clean side profile, then use the renderer to tile it. The `back-aspect-preserved` placement with `repeat: true` does this for back-band props (paintings, lamps). For hero-tier props, generate one and use `pickFrom` for variety, OR introduce a new `hero-row` placement if a row of identical heroes is essential.

### L3. Single-asset hero migration requires spec tuning

When a hero asset goes from "wide composition" (e.g. 3-treadmill row) to "single item" (one treadmill), the silhouette shrinks dramatically. The room reads as empty unless you compensate:

| Knob | Old | New | Reason |
|---|---|---|---|
| `hero.maxHeightFrac` | 0.7 | **0.85** | Single item needs to fill more of the canvas |
| `fg.presence` | 0.5 | **0.7-0.8** | Accents need to appear more often when hero is smaller |
| `fg.widthFrac` | 0.22 | **0.28** | Accents should be more prominent |
| Add a `fg2` layer | — | **yes** | Two independent corners > one "either" corner |

Always check density visually after the regen. If the room looks empty, apply this template before generating *more* assets.

### L4. No style drift across batched calls

We ran 7 sequential PixelLab calls for gym across one session. Every asset matches the others' style: steel + teal, selective outlines, medium shading, similar detail density. The `consistent-style` PixelLab feature (20-40 generations per request) is NOT necessary for this — the prompt anchor wording carries enough specificity to keep batches coherent.

**Implication:** safe to fire 3-5 parallel `create_object` calls in one batch *after* hero validation. They'll match each other.

### L5. Combinatorial diversity beats variant counting

Instead of "3 variants of treadmill", do "3 cardio machines (treadmill / bike / rower) × 2 independent accent corners (weight machine / dumbbell rack)" = up to 12 distinct compositions per room. Each individual call still costs 1 generation, but the perceptual diversity multiplies.

Pattern:
- Hero with `pickFrom: [a, b, c]` (3 distinct silhouettes — not 3 tints of the same thing)
- `fg` corner: "left", presence ~0.7
- `fg2` corner: "right", presence ~0.7

This pattern moves Diversity from 4 to 5 reliably. Use it whenever a kind has Diversity ≤4 after the basic regen.

### L6. Don't forget the AssetRole type

When you add a new role name (e.g. `exercise_bike`, `dumbbell_rack`), append it to the `AssetRole` union in `apps/web/src/pixi/room-asset-loader.ts`. The runtime is permissive (the loader takes `string`), but the type union is what `hasRole()` and `pickAssetUrl()` *should* match — keeps the type-safety net intact.

### L7. Always pass `--scale 1` to screenshot.mjs for showroom captures

`scripts/screenshot.mjs` defaults to `deviceScaleFactor: 2`. With `--viewport 1200x600` the saved PNG is then 2400×1200 — **wider than Claude's 2000px image-dimension limit for many-image requests**. The session ends with `An image in the conversation exceeds the dimension limit for many-image requests (2000px)` the moment we try to read both before+after together.

**Always pass `--scale 1`** for `/room-fix` and `/room-review` captures (the script supports it). Resulting PNG is 1200×600 — comfortably under 2000 on both axes, still readable, no quality loss for vision-pass purposes. Lost in 2026-04-30 library after-state capture; kept in here so it doesn't happen again.

## Prompt template (canonical, validated 2026-04-30)

Copy this for every PixelLab `create_object` call inside `/room-fix`. Replace `{{ITEM}}` and `{{DOMAIN}}` only. Don't shorten the anchor or framing — both are load-bearing.

```
Single {{ITEM}}, true 90-degree side profile silhouette as if photographed from the side at exact right angle.

Strict orthographic side projection — completely flat. {{ITEM-SPECIFIC-DETAIL-DESCRIPTION}}.

Technical-illustration style: like a side elevation drawing, an architectural blueprint, or a classic 2D platformer game asset. No 3/4 angle, no foreshortening, no perspective whatsoever, no second row, no grid, no top-down view.

Standalone single object centered on the canvas, transparent background, no other objects, no floor, no wall, no humans.

Cozy modern {{DOMAIN}}, semi-pixel-art clean 2D game asset style with selective outlines and medium shading. High detail. {{COLOR-PALETTE-NOTE}}.
```

Filled example (gym dumbbell rack, validated):
```
Single Wall-mounted dumbbell rack, true 90-degree side profile elevation. Two horizontal shelf rails stacked vertically, each holding a row of hex-shaped rubber dumbbells in graduated sizes from small to large.

Strict orthographic side projection — completely flat. The dumbbells appear as their hexagonal silhouette from the side: a hex with a thin handle bar visible between two hex weights. Steel rack frame with brackets.

Technical-illustration style: like a side elevation drawing, an architectural blueprint, or a classic 2D platformer game asset. No 3/4 angle, no foreshortening, no perspective whatsoever, no top-down view.

Standalone single tall object centered on the canvas, transparent background, no other objects, no floor, no wall around it.

Cozy modern fitness studio, semi-pixel-art clean 2D game asset style with selective outlines and medium shading. High detail. Steel rack with subtle teal accents. Dumbbells in dark rubber black.
```
