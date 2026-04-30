---
name: room-review
description: Review every VibeScraper room kind end-to-end (recognizability, visual quality, diversity, lit-state, style fit) using the dev-only Asset Showroom as a deterministic fixture. Use after generating/regenerating room sprites, after touching room-renderer / room-sprite-renderer / room-variants, when the user asks "do the rooms look good", or when specific kinds feel weak. Optional argument: a space-separated list of room kinds to focus on (e.g. `housekeeping security`).
---

# /room-review — full-room visual review

Reviews each room kind against the project's quality bar. Built on top of the **Asset Showroom** (`#showroom`) so captures are deterministic — no in-game tenants, camera, animations, or HUD chrome polluting the frame. This is what the user wanted instead of the old "screenshot the running game" approach: every room visible at the same time, in identical states, side-by-side with its variants.

## When to use

- After generating new sprites (PixelLab MCP, `/add-room-art`)
- After editing `room-renderer.ts`, `room-sprite-renderer.ts`, or `room-variants.ts`
- When the user asks whether rooms look good, or names specific kinds that feel weak
- Periodically as part of a quality-bar pass

## Calibration — what "good" looks like in this codebase

The user's reference points (2026-04, locked in):

| Bar          | Examples (per user)                          | Why                                               |
| ------------ | -------------------------------------------- | ------------------------------------------------- |
| Strong       | shop, data-center, warehouse                 | Instantly recognizable, varied, on-style          |
| Needs work   | housekeeping, security                       | OK individually but **diversity is missing** — 4 variants look like the same room copy-pasted |

When scoring, use the strong examples as the "5" anchor for both *Recognizability* and *Diversity*. A kind only deserves a 5 in diversity if its variants differ as visibly as warehouse variants do (different forklift placement, box stacks, palette).

## Preconditions

- Dev server running on `http://localhost:5173` — start with `pnpm dev` if not. The showroom only resolves under `import.meta.env.DEV`, so prod-built bundles won't serve it.
- Playwright + Chromium installed (project setup).
- `scripts/screenshot.mjs` is the helper (not the Pixi `captureFrame` API — the showroom is a separate route).

## Capture sequence — TWO passes

The vision-pass on the chat-layer downsamples large images to ~450×600. Diversity, recognizability, and lit-state survive that compression — but **perspective issues, horizontal stretching, asset pixelation, and transparency bugs do NOT**. Without close-ups you'll silently miss the failure modes that bother the user most.

So always run BOTH passes:

### Pass 1 — overview (3 states, all kinds)

The showroom reads its initial state from URL **query** params (NOT hash params — the hash is `#showroom`). Capture three canonical states:

```bash
# `--scale 1` is mandatory: at the default scale 2 the saved PNG would be 3600×4800
# and exceed Claude's 2000px image-dimension limit for many-image requests.
node scripts/screenshot.mjs \
  --url "http://localhost:5173/?day=0.5&occupancy=0.85&variants=6&gallery=0#showroom" \
  --out "f:/tmp/room-review-day.png" --viewport 1800x2000 --wait 4500 --scale 1

node scripts/screenshot.mjs \
  --url "http://localhost:5173/?day=0.05&occupancy=0.15&variants=6&gallery=0#showroom" \
  --out "f:/tmp/room-review-night.png" --viewport 1800x2000 --wait 4500 --scale 1

node scripts/screenshot.mjs \
  --url "http://localhost:5173/?day=0.78&occupancy=0.6&variants=6&gallery=0#showroom" \
  --out "f:/tmp/room-review-golden.png" --viewport 1800x2000 --wait 4500 --scale 1
```

If the user passed an argument (focused kinds), append `&kinds=<csv>` to each URL and use `variants=8` for a denser per-kind comparison:

```bash
# /room-review housekeeping security
--url ".../?day=0.5&occupancy=0.7&variants=8&gallery=0&kinds=housekeeping,security#showroom"
```

`gallery=0` hides the raw-asset gallery so the screenshot focuses on rooms. Drop the `gallery=0` for one extra capture if you specifically want to inspect raw PNGs flagged as off-style.

### Why three states

- **Day, busy** — primary "is this readable" state. Window-lit rooms, full occupancy.
- **Night, quiet** — exposes lit-state issues (rooms that don't darken at night, windows that don't glow, occupancy that has no visual effect).
- **Golden hour, mid** — tonal-shift sanity check. Things that look fine at noon often look broken under warm light.

If you have time-budget for only one, take **day, busy** — recognizability problems show up there first.

### Pass 2 — per-kind close-ups (one capture per kind that scores low in pass 1)

After pass 1, identify any kind that scored ≤3 on Recognizability, Quality, or Density. For each, capture a *narrow* viewport with only that kind, so the chat-layer compression preserves enough detail to spot perspective/distortion/pixelation issues:

```bash
# Viewport sized for a single row at near-1× zoom; 4 variants is enough.
node scripts/screenshot.mjs \
  --url "http://localhost:5173/?day=0.5&occupancy=0.85&variants=4&gallery=0&kinds=<kind>#showroom" \
  --out "f:/tmp/room-review-zoom-<kind>.png" \
  --viewport 1200x600 --wait 4500 --scale 1
```

Replace `<kind>` with the flagged kind. Batch up to ~6 kinds per review. If the user *named specific kinds* in their request, capture all of those in pass 2 regardless of pass-1 scores — the user's feedback overrides the automated pass.

## Rubric — score each kind on 1–5

Five criteria. **Weight Recognizability and Diversity highest** when summarizing — those are the two the user explicitly cares about.

### 1. Recognizability (most important)

Could a first-time player identify this room kind in <2 seconds *without the label*?

- **5** — Instantly read. Strong silhouette, signature props (e.g. bar counter for restaurant, server racks for data-center).
- **4** — Clear with a glance.
- **3** — Figure-out-able with attention.
- **2** — Ambiguous; could be one of two or three kinds.
- **1** — Unrecognizable; reads as "generic interior".

Pay extra attention to small `1×1` rooms (hotel, housekeeping, security, ev-charger, lobby) — they have less canvas to communicate identity.

### 2. Visual quality

Does it match the 2026-modern + SimTower-charm direction? **This is the criterion the per-kind close-up captures (pass 2) are designed to expose.** The overview pass is too low-res to catch the failure modes below.

Watch for these specific failure modes (each is grounds for a Quality 1-2 score):

#### A. Non-orthographic / 3D-perspective assets
A prop is rendered with 3/4-rotation, foreshortening, or visible perspective lines instead of a strict-orthographic side view. **Check every hero piece and every prop**: chairs, desks, machines, furniture should appear *flat to the camera*, no diagonal edges from depth, no rotation. This is the most common PixelLab failure — flag it explicitly.

#### B. Horizontal stretching / aspect distortion
A prop that should be portrait-oriented (paintings, cabinets, lamps, tall mirrors) is rendered wide and squished. Caused by `back-scaled` placement that stretches single sprites to fill `(width × bandHeight)` regardless of the source aspect. Visible as smeared / cartoonishly-wide objects.

#### C. Pixelation / low resolution
Asset edges look jagged, fuzzy, or blocky relative to its render size. Indicates the PixelLab call requested too-small dimensions, or autocrop tightened to a sub-pixel-grid. Especially common on items with fine detail (lamps, small machines).

#### D. Bad transparency / orphan background
A non-transparent rectangle or smudge is visible behind a prop that should be alpha-cut. Especially common for assets with dark/ambiguous edges (candleholders, glass items, dark furniture on dark walls).

#### E. Style drift
Asset doesn't match the rest of the room or the rest of the tower. Different shading style, different palette range, wildly different detail density. Usually means a regen batch dropped the anchor adjectives ("cozy modern", "semi-pixel-art clean 2D game asset") from the prompt.

#### F. 1994-nostalgia or SaaS-soulless
Same as before: too flat / too pixel-noisy → 1994. Too clean / too vector-y → SaaS. Aim for Townscaper / Mini Motorways / Disco Elysium UI.

### 2b. Density (sub-criterion of Quality, scored separately because it's specific)

Does the room feel inhabited, or empty?

- **5** — Multiple props at multiple positions; every variant feels populated even when accents roll absent.
- **4** — Hero piece + 2 accent layers; rooms feel deliberate.
- **3** — Hero piece + 1 accent; sparse but readable.
- **2** — Hero piece alone; rooms feel hollow.
- **1** — Even the hero is small/scaled-down; room feels empty.

Common cause of 1-2: too few `fg`/`fg2` layers in `ROOM_SPRITE_SPECS`, OR `presence` set too aggressively (e.g. 0.4 means 60% of variants skip the layer entirely → looks empty).

### 3. Diversity (second-most important — this is the user's #1 complaint)

Across the 6–8 variants, are differences visible *at a glance*?

- **5** — Every variant feels distinct. Palette shifts, prop alternation, layout changes. (Anchor: warehouse, office at their best.)
- **4** — 4–5 distinct looks across 6–8 variants.
- **3** — 2–3 distinct visual classes; rest are color-shifts of each other.
- **2** — Single look with minor tint variation. (Anchor: housekeeping today.)
- **1** — Indistinguishable; copy-paste with rotation only.

When scoring 1–2, name the missing diversity dimension from the LayerSpec API (so the fix is actionable):
- Missing `tintPalette` entries on hero or shell?
- No `pickFrom` for hero alternation (e.g. should have multiple `_01`/`_02`/`_03` variants)?
- No `presence < 1` accent layers (everything always renders, so all rooms have the same prop set)?
- No `jitter` (props always at exact same x)?
- `ShellPalette` chroma deltas too small to read against `BODY_BASE`?

### 4. Lit-state readability

Compare day vs night for this kind:

- Does the body visibly darken at night?
- Do window strips glow warmer at night, cooler at day?
- Does occupancy=0.15 vs 0.85 visibly change anything (lit windows, tenant hints)?
- Does any sprite look *wrong* at night (e.g. plant tint that flips weird, hero piece that vanishes)?

### 5. Stylistic fit

Does it sit comfortably next to its neighbors? Or does it look like it was pasted in from a different game?

- Particularly check freshly-generated rooms — PixelLab's style can drift across batches if the prompt anchor adjectives ("cozy modern workplace, semi-pixel-art clean 2D game asset style") were dropped.
- A high-fit kind blends with its row-neighbors via shared palette intensity, comparable detail density, similar perspective convention.

## Output format

Produce a markdown report. Save to `f:/tmp/room-review-<YYYY-MM-DD>.md` AND post the summary to chat.

```markdown
# Room review — <date>

## Captures
- [day, busy] f:/tmp/room-review-day.png
- [night, quiet] f:/tmp/room-review-night.png
- [golden hour] f:/tmp/room-review-golden.png

## Calibration
Anchored against user-confirmed strong examples: shop, data-center, warehouse.
Anchored against user-flagged weak examples: housekeeping, security (diversity).

## Per-kind scores

| Kind            | Path   | Recog | Quality | Density | Diversity | LitState | Fit | Notes |
|-----------------|--------|-------|---------|---------|-----------|----------|-----|-------|
| lobby           | sprite |   2   |    3    |    3    |     1     |    4     |  3  | Variants nearly identical; shell palette too tight. |
| office          | sprite |   5   |    4    |    4    |     5     |    4     |  5  | Strong baseline. |
| ...

## Failure-mode taxonomy (always include this section)

Group findings by **root cause**, not just by kind — identical fixes for many kinds are cheaper to apply in one pass. Use these buckets:

### A. Non-orthographic / 3D-perspective assets
List affected kinds. Action: regenerate with strict-orthographic prompt anchor.

### B. Horizontal stretching / aspect distortion
List affected kinds + which layer (paintings / cabinet / lamps band). Action: code change to placement OR switch the layer to an aspect-preserved mode.

### C. Pixelation / low resolution
List affected assets. Action: regenerate at 192×192 or 256×256.

### D. Bad transparency
List affected assets. Action: regenerate, fall back to manual bg-removal pass if PixelLab fails twice.

### E. Style drift
List affected assets. Action: regenerate with anchor adjectives restored.

### F. Empty rooms (Density 1-2)
List affected kinds. Action: ROOM_SPRITE_SPECS audit — add `fg2` slot, raise `presence`, generate 1-2 new accent props.

## Findings (sorted by severity)

### CRITICAL — fix before next polish pass
- **<kind>** (which scores triggered the flag)
  - Symptom: <what you see — reference both overview and per-kind close-up if relevant>
  - Failure-mode bucket: A / B / C / D / E / F (or a combination)
  - Likely cause: <LayerSpec field / ShellPalette / asset folder / specific drawer function>
  - Action: <concrete diff or generation step, with file path>

### IMPORTANT
- ...

### NICE-TO-HAVE
- ...

## Top 3 actions (concrete, ordered)

1. **<action>** — <file or asset path> — expected impact: <which scores move>
2. ...
3. ...

## States captured but NOT reviewed (if any)

If a state was missing or the dev server was down for one of the captures, list it here so the user knows the report is partial.

## Caveats

Always include a Caveats section that names which failure modes are *plausibly* present but unconfirmed at the available image resolution — so the user knows where to spot-check in browser.
```

## How to actually do the analysis

**Two phases**: pass 1 + pass 2 above produce the captures. Then a single vision subagent does the scoring + report.

When delegating, pass it the **full file list** (overview + per-kind close-ups) and the explicit failure-mode taxonomy. The subagent must not miss perspective/distortion issues just because they're not visible in the overview — that's why pass 2 exists.

```
Agent({
  description: "Score VibeScraper room screenshots",
  subagent_type: "general-purpose",
  prompt: "Review VibeScraper rooms. Two passes of captures:

    Pass 1 (overview, all kinds):
    - f:/tmp/room-review-day.png
    - f:/tmp/room-review-night.png
    - f:/tmp/room-review-golden.png

    Pass 2 (per-kind close-ups, flagged kinds only):
    - f:/tmp/room-review-zoom-<kind>.png   (one per flagged kind)

    Apply the rubric in .claude/skills/room-review/SKILL.md (Recognizability,
    Quality, Density, Diversity, LitState, Fit; 1-5 each). Anchor 5/diversity
    against shop/data-center/warehouse and 2/diversity against
    housekeeping/security.

    For Quality, scan for the 6 documented failure modes (A non-orthographic /
    3D-perspective, B horizontal stretching, C pixelation, D bad transparency,
    E style drift, F 1994/SaaS drift). Use the per-kind close-ups primarily
    for A-D — they're invisible in the overview pass.

    Output ONLY the markdown report exactly per the SKILL.md template,
    including the 'Failure-mode taxonomy' section grouping affected kinds by
    bucket. Save to f:/tmp/room-review-<YYYY-MM-DD>.md.

    Then return a 5-line summary naming the worst 3 kinds and the single
    highest-leverage fix."
})
```

Why subagent: vision reasoning over 27 kinds × 6 criteria × 3+ images is verbose and the structured output is what the user actually wants. The main conversation only sees the summary + the report path.

If the subagent gets stuck on cropping/zooming images (a common failure mode for vision agents on tall overview captures), the **main agent should fall back to doing the review directly** — read each image once and produce the report. The subagent attempt is an optimization, not a hard requirement.

## Wiring fixes back

After the report exists, the user often wants a fix. Two paths depending on what the report flagged:

- **Diversity issues** → the `LayerSpec` API in `room-sprite-renderer.ts` is the lever. Reference [add-room-art SKILL.md](../add-room-art/SKILL.md) "Diversity is required, not optional" section for the four orthogonal knobs (tintPalette / presence / pickFrom / jitter) and ShellPalette chroma deltas.
- **Quality / recognizability issues** → may need new sprite generation. Use `/add-room-art` to add new variants. Don't rebuild from scratch unless the existing batch is uniformly broken.

If the user invokes `/room-review` and the *previous* report still exists in `f:/tmp`, **read it first** before re-capturing. Compare scores delta-by-delta so the user sees what improved and what didn't.

## Anti-patterns

- ❌ Reviewing the running game instead of the showroom — that's exactly the noise we built the showroom to escape.
- ❌ Scoring without three states — recognizability problems hide in day-busy; lit-state problems only appear at night.
- ❌ Vague findings ("looks bad", "needs more variety") — every flag must name the LayerSpec field, ShellPalette dimension, or asset folder so the fix is mechanical.
- ❌ Skipping the calibration anchors — without shop/data-center/warehouse as your "5" reference, scores drift up over time and the report stops catching real regressions.
- ❌ Adding screenshots to git — they live in `f:/tmp` (gitignored).
