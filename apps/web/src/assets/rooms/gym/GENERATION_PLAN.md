# Gym asset generation

## Iteration 3 (2026-04-30) — full regeneration via /room-fix gym

User feedback (2026-04-30 review): "Alle Assets wirken nicht gut, falscher Stil, sind 3D und nicht front-facing." Iteration-1+2 assets retired; entire set regenerated from scratch using the canonical strict-orthographic prompt anchor.

### Calls (4 total — 1 iteration on hero)

| Asset | Calls | Notes |
|---|---|---|
| `treadmill_row_02.png` | 2 | First call returned a 5-treadmill 3+2 grid with 3/4 perspective — rejected. Iterated to "single treadmill, true 90-degree side profile, technical-illustration style"; that one passed. Mild residual perspective on belt blocks but reads cleanly as profile. |
| `weight_machine_02.png` | 1 | Vertical weight-stack tower + padded seat + press arm. Clean side profile. Steel + teal accents. |
| `mirror_wall_02.png` | 1 | Two adjacent teal-tinted mirror panels with diagonal reflection lines and a thicker frame between. Major upgrade from iteration-2's faint band. |

### Spec changes (room-sprite-renderer.ts)

The new `treadmill_row_02` is a SINGLE treadmill, not a 3-row composition like iteration-1's. To compensate for the smaller silhouette and avoid sparse rooms, the spec was tweaked:

```diff
- placement: hero-centered, maxHeightFrac: 0.7
+ placement: hero-centered, maxHeightFrac: 0.85

- weight_machine: presence: 0.5, widthFrac: 0.22
+ weight_machine: presence: 0.8, widthFrac: 0.28
```

The mirror_wall layer is unchanged (still `back-scaled, topInset: 3, height: 12`).

### Score delta vs. iteration-2

| Criterion | i2 | i3 | Δ |
|---|---|---|---|
| Recog | 3 | 4 | +1 |
| Quality | 1 | 4 | +3 |
| Density | 3 | 4 | +1 |
| Diversity | 5 | 4 | -1 (lost 3-treadmill iconicity) |
| LitState | 4 | 4 | 0 |
| Fit | 2 | 4 | +2 |

Net big wins: Quality (no more 3D perspective), Fit (assets stylistically consistent). Diversity drop is the tradeoff for the cleaner single-asset hero — could be recovered by generating a second hero variant (exercise bike / rowing machine) and adding `pickFrom`.

### Lessons for future /room-fix runs

1. **"Row of N items" prompts produce grids, not rows.** PixelLab interpreted "row of three treadmills" as "multiple treadmills" and arranged 3+2 grid with perspective. For multi-item compositions: either request a single item and tile it via the renderer, or generate a deliberately-side-elevation cross-section that the model will commit to.
2. **The strict-orthographic anchor needs framing context.** Adding "technical-illustration style: like a side elevation drawing, an architectural blueprint, or a classic 2D platformer game asset" pushed the model decisively toward profile views; the canonical anchor wording alone wasn't enough.
3. **Single-asset heroes need spec tuning.** When migrating from a wide-composition hero to a single-asset hero, expect to bump `maxHeightFrac` and bump accent `presence` to maintain perceived density.

### Recipe today

- `back: mirror_wall` — always present, alpha 0.88 (back-scaled, topInset 3, height 12)
- `hero` — `pickFrom: [treadmill_row, exercise_bike, rowing_machine]`, hero-centered, maxHeightFrac 0.85, jitter ±3px
- `fg: weight_machine` — fg-corner LEFT, widthFrac 0.28, maxHeightFrac 0.85, presence 0.7
- `fg2: dumbbell_rack` — fg-corner RIGHT, widthFrac 0.18, maxHeightFrac 0.78, presence 0.7

Wall + floor: programmatic via `GYM_SHELL` (cool slate/charcoal walls, near-black rubber floor, neon-cyan/mint accents).

Combinatorial diversity: 3 hero variants × 4 fg combinations (both / weight only / dumbbell only / neither) = up to 12 distinct compositions per gym, deterministic per room.id.

## Iteration 4 (2026-04-30) — diversity expansion

Added 3 more PixelLab assets to the existing iteration-3 set, no regenerations.

| Asset | Notes |
|---|---|
| `exercise_bike_01.png` | Spinning bike side profile — large flywheel front-center, saddle on rear post, handlebars + screen up front. Pedal arm visible. |
| `rowing_machine_01.png` | Long horizontal rail, sliding seat, flywheel + handle at one end. Mild residual perspective on seat detail but reads as rower. |
| `dumbbell_rack_01.png` | Wall-mounted 2-tier steel rack, hex dumbbells in graduated sizes (small top, large bottom). Steel + teal accent matching weight_machine. |

### Spec changes for diversity

```diff
- hero: { role: "treadmill_row", placement: hero-centered }
+ hero: { pickFrom: ["treadmill_row", "exercise_bike", "rowing_machine"], placement: hero-centered }

- fg: { role: "weight_machine", corner: "either", presence: 0.8 }
+ fg: { role: "weight_machine", corner: "left", presence: 0.7 }
+ fg2: { role: "dumbbell_rack", corner: "right", presence: 0.7 } // NEW

AssetRole type extended with: exercise_bike, rowing_machine, dumbbell_rack
```

### Score delta vs. iteration-3

| Criterion | i3 | i4 | Δ |
|---|---|---|---|
| Recog | 4 | 5 | +1 (multi-machine variety reads as gym faster) |
| Quality | 4 | 4 | 0 |
| Density | 4 | 5 | +1 (up to 4 visible items per room) |
| Diversity | 4 | 5 | +1 (12 distinct compositions) |
| LitState | 4 | 4 | 0 |
| Fit | 4 | 4 | 0 |

### PixelLab quota for the full gym fix

Total burn across iterations 3+4: **7 calls** (1 rejected hero + 1 hero retry + 1 weight + 1 mirror + 3 diversity additions). Within the documented "3-8 per kind" budget.

### Reusable insight

Even with 6+ generations using the same anchor wording, **no style drift was observed** — all assets share the same steel + teal aesthetic, same selective-outline level, same medium shading. The "technical-illustration / blueprint / 2D platformer" framing in the prompt holds remarkably well across calls. This validates the strict-orthographic pipeline for future per-kind regenerations.
