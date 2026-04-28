# Office asset generation plan (PixelLab MCP)

**Budget:** 6 generations (well under the 40/day quota — leaves 34 for retries
and other room kinds today).

**Tool:** `mcp__pixellab__create_map_object` for everything except
`wall_01` and `floor_01`, which need seamless horizontal tiling — for those
try `create_sidescroller_tileset` first; fall back to `create_map_object`
with explicit "tileable horizontally, no asymmetric features at left/right
edges" wording in the prompt.

**Style anchor (paste into every prompt):**
> Modernized SimTower front-view cutaway, semi-pixel-art / clean 2D game
> asset style, slight 5° down-tilt suggesting a room carved into a tower
> facade, cozy not noisy, strong silhouette, readable at 120px wide on
> screen. Cool office palette (charcoal + warm beige + soft cyan accents).

## Asset list

| # | Filename                  | Tool              | Background  | Size hint    | Description                                                                                                                                                                          |
|---|---------------------------|-------------------|-------------|--------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| 1 | `wall_01.png`             | sidescroller_tile | opaque      | 64×64        | Modern office interior wall: warm-grey paint, faint vertical seams, subtle wainscoting at the bottom. Tileable horizontally and vertically.                                          |
| 2 | `floor_01.png`            | sidescroller_tile | opaque      | 128×16       | Polished concrete office floor, faint specular sheen on the front edge. Tileable horizontally.                                                                                       |
| 3 | `window_strip_01.png`     | map_object        | transparent | 128×24       | Repeating dark anodized window frame with cool blue-grey glass; subtle sky reflection. Frames anchored at the seams so it tiles without breaks.                                      |
| 4 | `desk_cluster_01.png`     | map_object        | transparent | 128×96       | 4-desk office pod: two facing pairs of L-desks with thin-bezel monitors and ergonomic chairs. Slight 3/4 perspective so monitor screens are visible. Cool tones.                     |
| 5 | `plant_01.png`            | map_object        | transparent | 32×64        | Tall floor plant (monstera or fiddle-leaf-fig) in a charcoal cylinder pot. Big readable leaves, soft inner shadow under the foliage.                                                 |
| 6 | `light_overlay_01.png`    | map_object        | transparent | 128×96       | Soft warm bloom: warm-white center fading radially to fully transparent at edges. Used as additive lighting layer. No hard edges, no visible light fixtures.                         |

## Prompt template

```
{style anchor}
{asset description from table}
Transparent background. {tileable note if applicable.}
No text, no logos, no UI overlays.
```

## After generation

1. Download each PNG and save to this folder with the exact filename above.
2. Reload the dev server — Vite picks up the new files automatically via
   `import.meta.glob` in `room-asset-loader.ts`.
3. Verify a placed office room renders with the new sprites (legacy vector
   path is automatically skipped for kinds where wall+floor assets exist).
4. If any asset looks wrong: delete the PNG to fall back to vector for that
   slot, regenerate with a refined prompt.

## Retry strategy

- If the desk cluster is too noisy: regenerate with "minimalist 4-desk pod,
  two pairs of desks, no clutter, no people".
- If wall/floor tiles show seams: regenerate with the wording "perfectly
  tileable, repeating, no asymmetric features at edges" — or fall back to
  pure Pixi gradients in `room-sprite-renderer.ts` for those slots.
