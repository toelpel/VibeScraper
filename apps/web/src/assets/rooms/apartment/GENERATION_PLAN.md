# Apartment/Condo asset generation — outcome (2026-04-28)

3 PixelLab calls, 2/3 strong + 1 acceptable.

| Asset | Quality | Notes |
|---|---|---|
| `sofa_living_01.png` | ✅ | Beige 3-seat sofa + brass arc lamp + coffee table — very cozy |
| `window_strip_01.png` | ⚠️ | Came back minimal (just thin window panes, no visible curtains). Subtle but functional as back-band; kept rather than burning a regen. Future iteration: prompt with stronger curtain language ("heavy fabric drapes hanging across the bottom 70% of the window") |
| `plant_01.png` | ✅ | Fiddle-leaf fig in cream pot — clean silhouette |

Wall + floor: programmatic via `APARTMENT_SHELL` (warm beige/taupe walls, walnut/oak parquet floors).

Recipe: see `ROOM_SPRITE_SPECS.condo` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).
- Plant `presence: 0.6`, `corner: "either"` — alternates left/right
- Window tinted via `APARTMENT_WINDOW_TINTS`

## Iteration 2 (2026-04-28)

- **Replaced `sofa_living_01.png`** — new version has a true side-profile orthographic look (matches `add-room-art` skill's strict-orthographic standard). Old version had a slight 3/4 angle inconsistent with the surrounding assets.
- Added `bed_unit_01.png` — alternative hero used by 50% of condos via `pickFrom: ["sofa_living", "bed_unit"]`. Lets the hero deterministically alternate "living-mode" vs "sleeping-mode" per condo.id, so a vertical stack of condos in a tower reads as a real apartment building with mixed unit layouts.

## Iteration 3 (2026-04-28) — hotel reuse

- Added `luggage_cart_01.png` — used exclusively by the **hotel** recipe (not condo). Brass-frame bellhop cart with two stacked suitcases. Fits in either corner with `presence: 0.5` so half of hotel rooms have a luggage cart visible.

The `apartment` family folder now serves both **condo** and **hotel** recipes, with shared `window_strip` + `bed_unit` and recipe-specific accents (plant for condo, luggage_cart for hotel) plus distinct shell palettes (`APARTMENT_SHELL` warm beige; `HOTEL_SHELL` deeper cocoa with brass).

## Iteration 4 (2026-04-28) — boutique apartment refresh

User shared a reference of a premium grey-toned apartment with framed art, dark wood floor, sculptural plants. 3 PixelLab calls + recipe restructure + palette rewrite.

| Asset | Action | Notes |
|---|---|---|
| `sofa_living_01.png` | ✅ Replaced | New version is a complete living-room composition: dark charcoal-grey 3-seat sofa with cream pillows, side tables with brass lamps, mid-century coffee table, low rug under everything. Acts as a hero "scene" rather than a single piece. |
| `framed_art_01.png` | ✅ NEW | Wide framed mountain landscape in dark frame. Joins `back` layer's `pickFrom` so half of condos show art instead of windows. |
| `plant_01.png` | ✅ Replaced | Slimmer ficus in matte-charcoal pot — boutique-aesthetic; matches the shop's plant_01 stylistically. |

### Architecture change

The condo recipe's `back` layer now uses `pickFrom: ["window_strip", "framed_art"]` so adjacent condos in a vertical stack alternate between "outward-facing" (window) and "interior" (framed art) units. Combined with the existing hero `pickFrom: ["sofa_living", "bed_unit"]`, a 6-condo column produces 4 distinct visible variants per row × the per-instance accent rolls.

### Palette change (`APARTMENT_SHELL`)

Walls notably lighter (light cream/grey instead of warm beige) to match the reference's airy modern look. Floors darkened to rich walnut/espresso plank wood. Floor-accent specular shifted from honey to dark caramel.

`HOTEL_SHELL` unchanged — hotel keeps its warmer cocoa palette to differentiate from condo at a glance.

## Iteration 5 (2026-04-28) — kitchen_block as 3rd hero mode

Final 2 calls of the daily 40-budget. 1/2 kept.

| Asset | Outcome |
|---|---|
| `kitchen_block_01.png` | ✅ NEW — modern kitchen unit: cream upper cabinets, lower cabinets with built-in stainless oven, white fridge on the right, herb pot + jars + cutting board on the counter |
| `window_strip_01.png` regen | ❌ Discarded — came back looking like a closed cabinet door, not a curtain'd window. Original 615-byte minimal version retained |

### Recipe change

Condo hero is now `pickFrom: ["sofa_living", "bed_unit", "kitchen_block"]` — three-way deterministic alternation per condo seed. A 6-condo vertical stack now produces ~2 of each mode, so a tower reads as a real mixed-use apartment building (some kitchens, some living rooms, some bedrooms) instead of a monoculture.

Hotel recipe is **unaffected** — hotel keeps its forced `bed_unit` hero (no pickFrom), so adding kitchen_block to the asset folder doesn't show up in hotel rooms.

### Sizing fix

Condo `maxHeightFrac` reduced from `0.6 → 0.5` after user feedback that the bed was 10-20% larger than the other heroes. Root cause: `bed_unit_01.png`'s autocropped aspect ratio is more square than `sofa_living` (wide+short) or `kitchen_block` (wide+short), so it hit the height cap while the others were width-limited. Lowering the cap to 0.5 brings bed in line with the others without visibly shrinking sofa or kitchen.

Hotel keeps `maxHeightFrac: 0.6` — its bed is the only hero in a 1-cell room and SHOULD dominate.

## Reuse for `hotel`?
The apartment family folder is also a candidate parent for the `hotel` recipe — both are residential rooms. When wiring hotel later, consider sharing the `apartment` folder vs. creating a separate `hotel/`. Decision pending the visual difference (hotel = checkered tiled bed, etc.).
