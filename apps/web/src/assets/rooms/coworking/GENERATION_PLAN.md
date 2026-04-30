# Coworking asset generation — outcome

## Initial pass (2026-04-29)

4 PixelLab calls, 4/4 keepers (one slightly weak — `lounge_seating_01` was a 3/4-perspective composition that read as 3D in-room).

| Asset | Status | Notes |
|---|---|---|
| `shared_bench_01.png` | ✅ | Long communal workbench: 4 laptops + ergonomic mesh chairs + small plant. The collaborative-bench mode for hero. |
| `standing_desks_01.png` | (removed) | Generated as alt-hero, but read off-style next to the bench. Removed from the spec; file deleted. |
| `lounge_seating_01.png` | ⚠️ → ✅ | Original was a 3/4-perspective view of two armchairs + round coffee table — clear failure-mode A. Regenerated 2026-04-30. |
| `phone_booth_01.png` | ⚠️ → ✅ | Original was a 3D iso-box with a 3/4-angle person silhouette inside. Regenerated 2026-04-30. |

## Fix pass (2026-04-30) — `/room-fix coworking`

Triggered by `/room-review` flagging coworking with failure-modes A (3D perspective in `phone_booth` + `lounge_seating`) and C (rooms without booth+lounge appeared empty). 3 PixelLab calls.

| Asset | Status | Notes |
|---|---|---|
| `phone_booth_01.png` | ✅ regen | Flat front-elevation pod: birch frame, blue-tinted glass, interior chair + small desk lamp visible through pane, vent grille top, LED status bar. No human inside (humans were what triggered the 3/4 drift). Hero-first validated before batching. |
| `lounge_seating_01.png` | ✅ regen | Compact reading-nook: single cream armchair (strict side silhouette) + round oak side-table with mug + stack of books + tall brass floor lamp + small potted plant. Single-composition not row-of-items (avoids L2 grid drift). |
| `wall_collab_01.png` | ✅ new | Wide horizontal corkboard with pastel sticky-notes (yellow/blue/pink/green) and marker arrows. Dark slate frame. Used as a tile-able back band. |

## Recipe — see `ROOM_SPRITE_SPECS.coworking` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts)

- **Back:** `wall_collab` (back-aspect-preserved, repeat, height 7, alpha 0.92) — always present, fills upper wall, never stretches.
- **Hero:** `shared_bench` (hero-centered, maxHeightFrac 0.47).
- **FG (left corner):** `phone_booth` (presence 0.7).
- **FG2 (right corner):** `lounge_seating` (presence 0.8).

Wall + floor: programmatic via `COWORKING_SHELL` (light birch/ash walls, honey-oak floor, cream specular).

### Diversity matrix per coworking instance

- 1 hero × ~70% phone_booth × ~80% lounge × always wall_collab = up to 4 visible compositions (booth on/off × lounge on/off), with consistent back-band density across all rooms.

## Failure modes seen + fixed (2026-04-30)

- **A (perspective):** PixelLab returned 3/4 isometric on phone_booth and 3/4 perspective on lounge in the original pass. Fix: canonical strict-orthographic + technical-illustration anchor, plus "no human figure visible" on phone_booth (humans triggered 3/4 drift), plus "single-composition not multiple items" on lounge (rows trigger grid drift, see /room-fix L2).
- **C (empty):** Original spec had only 2 corner accents; rooms where neither rolled appeared empty. Fix: added always-on back-band `wall_collab` + bumped presence on both corners (0.5 → 0.7 booth, 0.7 → 0.8 lounge).
