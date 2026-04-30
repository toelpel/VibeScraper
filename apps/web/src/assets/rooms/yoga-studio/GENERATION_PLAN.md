# Yoga studio asset generation — outcome

## Initial pass (2026-04-29, via new create_object API)
3 PixelLab calls, 3/3 keepers — all via the new **consistent-style** `create_object` API.

| Asset | Status | Notes |
|---|---|---|
| `yoga_mats_01.png` | ✅ | 3 rolled-out mats in muted earth-tones (terracotta/sage/cream) with folded towels and a river stone. Active-practice hero variant. |
| `meditation_altar_01.png` | ✅ | Wooden platform with indigo zafu cushion + 2 white candles + sukkulent + stone bowl. Contemplative-mode hero variant. |
| `shoji_wall_01.png` | ✅ | 4 traditional Japanese paper-screen sliding doors with warm light glowing through the rice paper. Strong silhouette. |

## Regeneration pass (2026-04-30, /room-fix yoga-studio)

Triggered by /room-review feedback: *"Liegen sehen nicht gut aus und passen nicht. Overall etwas leer."*. The original `yoga_mats_01.png` was a top-down 3D angled composition of three rolled-up mats stacked diagonally — read as sun-loungers, not yoga mats. Plus the room only had 1 fg layer with presence 0.55, so most variants looked sparse.

| Asset | Action | Reason |
|---|---|---|
| `yoga_mats_01.png` | regenerated | Old: top-down 3/4-perspective stacked rolled-up mats. New: strict side elevation showing 3 fully-unrolled flat mats laid side-by-side at floor level (terracotta/sage/cream), with folded blanket and yoga block as accents. |
| `bamboo_plant_01.png` | **new** | Tall bamboo in a low ceramic pot, side profile. New `fg2` accent on the left corner — gives the studio a vertical green silhouette to balance the horizontal mats. |

Wall + floor: programmatic via `YOGA_STUDIO_SHELL` (warm sand walls, light bamboo floor, cream specular).

Recipe: see `ROOM_SPRITE_SPECS["yoga-studio"]` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).
- Back: `shoji_wall` (always present)
- Hero: `pickFrom: ["yoga_mats", "meditation_altar"]` — practice vs contemplation mode per seed
- FG (right corner): `yoga_props`, presence 0.7 (bumped from 0.55)
- FG2 (left corner): `bamboo_plant`, presence 0.6 — independent corner gives 4 density permutations
- Hero `maxHeightFrac`: 0.5 → 0.6 (hero felt small against the wide 3-cell room)

### After-state verification (2026-04-30)

Captured 6 variants at day=0.5, occupancy=0.7. Mats now read clearly as flat yoga mats (not Liegen). Bamboo plant visible in ~60% of variants on the left, providing a green vertical accent. Meditation-altar variants still feel slightly sparse without the mats' horizontal anchor — could iterate with a second decorative item (incense or small fountain) in a future pass.

Reference captures: `f:/tmp/room-fix-yoga-studio-before.png` / `f:/tmp/room-fix-yoga-studio-after.png`.

### New API observation

The `create_object` consistent-style mode produces visibly more uniform output across a batch than the older `create_map_object` did. All three yoga assets share the same warm tone, line weight, and shading depth — they look like a coherent set rather than 3 individually-prompted images.
