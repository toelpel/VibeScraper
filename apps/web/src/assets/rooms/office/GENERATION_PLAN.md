# Office asset generation — outcome (2026-04-28)

**PixelLab calls used:** 5 / 40 daily quota.

## What landed

| Asset | Source | Notes |
|---|---|---|
| `wall_01.png` | _programmatic_ | Drawn directly in `room-sprite-renderer.ts` `drawShell()`. PixelLab's transparency removal stripped the wall fill (it expects discrete objects, not textures). |
| `floor_01.png` | _programmatic_ | Same reason — drawn in `drawShell()` as a concrete strip with a warm specular highlight along the top edge. |
| `window_strip_01.png` | **PixelLab** `create_map_object` | 128×32, two clean window panels with anodized aluminum frames + cool blue-grey glass. Used scale-to-fit (not tiled), since the asset already contains a complete repeating motif. |
| `desk_cluster_01.png` | **PixelLab** `create_map_object` | 192×192, four-desk pod with monitors + ergonomic chairs. Side view with slight 3/4 perspective. |
| `plant_01.png` | **PixelLab** `create_map_object` | 64×64, monstera in charcoal cylindrical pot. Clean silhouette. |
| `light_overlay_01.png` | _omitted_ | Soft glow turned out to clash with pixel-art aesthetic. Skipped — the warm window strip + iso-shading already give the room mood. |

## Why we didn't generate wall + floor

PixelLab's `create_map_object` is documented as "transparent background game objects". The transparency-removal pass treats the *entire image* as something to isolate from a non-existent background, which means a uniform "wall texture" gets stripped to a tiny remnant or empty canvas. Two failed generations confirmed this — we pivoted to programmatic wall/floor in `drawShell()` for full color/lighting control.

If we ever want true bitmap walls/floors with PixelLab, the right tool is `create_sidescroller_tileset` — it's purpose-built for tileable terrain. But for our needs, programmatic is faster, cheaper, and gives perfect color-matching to the existing visual style.

## Asset prompt template that worked

```
{One-line description of the object}
Side view, slight 3/4 perspective.
Standalone object, transparent background, no other objects, no floor, no wall.
Cozy modern workplace, semi-pixel-art clean 2D game asset style.
```

Parameters that gave the best result:
- `view: "side"` (mandatory for our front-view cutaway rooms)
- `outline: "selective outline"` (clean game-asset look without heavy black outlines on every shape)
- `shading: "medium shading"`
- `detail: "high detail"` for hero pieces, `"medium detail"` for accents

## Pipeline gotcha

PixelLab returns square images even when you request a non-square `width`/`height`. The image content is centered in the square; transparent margins fill the rest. The loader's `autoCropTexture()` rebuilds each loaded texture with a tight `frame` so anchors operate on the visible content (sprites no longer "float" above the floor).

## Iteration 2 (2026-04-28)

Added `water_cooler_01.png` as a left-corner accent (`fg2` layer, `presence: 0.4`). Office accent diversity now reads as 4 visible states: neither / plant only / cooler only / both. Plant moved from `corner: "either"` to `corner: "right"` so the two accents don't overlap.

## Next room

When generating the next room kind:
1. Add a folder under `apps/web/src/assets/rooms/<family>/`.
2. Generate 2-4 hero props via `create_map_object` (NOT walls/floors — those go in `drawShell()`).
3. Add a recipe entry to `ROOM_SPRITE_SPECS` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).
4. The loader auto-discovers PNGs via `import.meta.glob`. No code change needed in the loader.
