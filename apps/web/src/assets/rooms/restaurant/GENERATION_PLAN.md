# Restaurant asset generation — outcome

## Initial pass (2026-04-28)
3 PixelLab calls, all succeeded.

| Asset | Quality | Notes |
|---|---|---|
| `table_group_01.png` | ✅ | 4 bistro tables in a row (asked 2×2, got 1×4 — both work for `hero-centered` placement) |
| `pendant_lamps_01.png` | ✅ | 4 industrial pendants with brass shades + warm bulb glow |
| `bar_counter_01.png` | ✅ | Dark wood bar w/ stools and bottle shelf — strong silhouette |

Wall + floor: programmatic via `RESTAURANT_SHELL` (warm burgundy/sienna walls, dark hardwood floors, copper specular highlights).

## Iterations 2-3 (2026-04-28)

- Added `wine_rack_01.png` (right corner, `fg2` layer, `presence: 0.35`). Bar moved to fixed left corner.
- table_group regenerated multiple times — PixelLab kept defaulting to bird's-eye on round tables. Third attempt with explicit "side ELEVATION view" wording finally produced strict side-view.

## Wall-decor + bug-fix pass (2026-04-30, follow-up)

User feedback after the quality pass: *"Sieht noch leer aus (z.Bsp. auch an den Wänden könnte man ein Bild oder eine grüne vertical-garden-wall implementieren?)"*. Investigation revealed two compounding issues:

1. **Bug in earlier spec**: `bar_counter` and `pendant_lamps` both lived on the `back` layer. `mountLayer` clears the layer container at the start of each call → the second back spec wiped the first → the bar was actually invisible the whole time. The "empty" feeling was largely from the missing bar.
2. **No wall-décor**: nothing filled the upper-back wall area between the lamps and the floor furniture.

Two new assets + a layer-routing fix:

| Asset | Action | Notes |
|---|---|---|
| `vertical_garden_01.png` | **new** | Tileable lush living-wall pattern — multiple greens, ferns, ivy, occasional flower highlights. Renders on the `wall` layer at alpha 0.3 so it adds biophilic atmosphere without drowning out the bistro furniture. |
| `chalkboard_menu_01.png` | **new** | Wall-mounted "MENU DU JOUR" chalkboard with handwritten daily specials (Soupe, Boeuf, Tarte). Mounted on the right wall at fg layer, presence 0.7. |
| Bar layer | moved | `bar_counter` moved from `back` → `fg2` (the layer was unused). Bar is now visible at the floor on the left, paired across from the chalkboard on the right. |

Recipe: see `ROOM_SPRITE_SPECS.restaurant` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).
- Wall: `vertical_garden` (tiling, alpha 0.3) — entire room background
- Back: `pendant_lamps` (tiled, maxCount:4)
- Hero: `table_group`
- FG (right wall, raised): `chalkboard_menu`, presence 0.7
- FG2 (left, floor): `bar_counter`, always present

### After-state verification (2026-04-30)

All 5 elements now coexist correctly. Bar visible. Chalkboard reads. Garden adds subtle green texture in the wall gaps. Reference: `f:/tmp/room-fix-restaurant-after3.png`.

## Quality pass (2026-04-30, /room-fix restaurant)

Triggered by /room-review feedback: *"Tische zu pixelig, Lampen zu groß und pixelig"*. Both hero assets had been generated at low source resolution earlier; when scaled into a 36px-tall room band, the lamps lost detail and the table-group looked smeared.

| Asset | Action | Reason |
|---|---|---|
| `pendant_lamps_01.png` | regenerated at 160px | Old: 96-128px source, scaled to height 5px = pixelated dot-shapes. New: 160px source with crisp brass-bell silhouette, cord, warm rim glow. Spec bumped band height 5→7 + `maxCount: 4` so we get 4 visibly distinct lamps instead of 6+ packed shoulder-to-shoulder. |
| `table_group_01.png` | regenerated at 192px | Old: low-res strip. New: clean side elevation of 3 round bistro tables on pedestal bases with chairs flanking, vases/candles on top. Crisp at the rendered scale. |

Recipe: see `ROOM_SPRITE_SPECS.restaurant` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).
- Bar `presence: 1` (back-layer, anchored LEFT corner)
- Pendant lamps tinted via `RESTAURANT_PENDANT_TINTS`, `back-aspect-preserved` with `maxCount:4`
- Hero `table_group` with `jitter.x: 4`

### After-state verification (2026-04-30)

Captured 6 variants at day=0.5, occupancy=0.7. Lamps now show clear brass-bell silhouette with warm rim glow. Tables read as crisp bistro setup. No more pixelation. Reference: `f:/tmp/room-fix-restaurant-before.png` / `room-fix-restaurant-after.png`.
