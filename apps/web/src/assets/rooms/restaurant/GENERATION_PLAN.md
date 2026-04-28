# Restaurant asset generation — outcome (2026-04-28)

3 PixelLab calls, all succeeded.

| Asset | Quality | Notes |
|---|---|---|
| `table_group_01.png` | ✅ | 4 bistro tables in a row (asked 2×2, got 1×4 — both work for `hero-centered` placement) |
| `pendant_lamps_01.png` | ✅ | 4 industrial pendants with brass shades + warm bulb glow |
| `bar_counter_01.png` | ✅ | Dark wood bar w/ stools and bottle shelf — strong silhouette |

Wall + floor: programmatic via `RESTAURANT_SHELL` (warm burgundy/sienna walls, dark hardwood floors, copper specular highlights).

Recipe: see `ROOM_SPRITE_SPECS.restaurant` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).
- Bar has `presence: 0.45` (anchored to LEFT corner now)
- Pendant lamps tinted via `RESTAURANT_PENDANT_TINTS`
- Hero `jitter.x: 4`

## Iteration 2 (2026-04-28)

- Added `wine_rack_01.png` (right corner, `fg2` layer, `presence: 0.35`). Bar moved to fixed left corner so the two accents don't overlap.
- **Tried regenerating `table_group_01.png`** with stricter "no perspective" wording — PixelLab interprets round tables as bird's-eye-view by default and refused to honor the orthographic constraint. Kept the original; table_group is the one asset where some perspective is acceptable since chairs read better with depth.

## Iteration 3 (2026-04-28) — table_group finally orthographic

Third regen attempt with explicit "side ELEVATION view, like a side-view architectural drawing" + "tables only from the side" + repeated negative constraints worked. New `table_group_01.png` shows 4 tables in side elevation with chair backrests visible behind, all on the same baseline. Replaces the original asset; consistent with the rest of the library now.
