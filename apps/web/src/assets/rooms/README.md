# Room sprite assets

Per-room PNG props consumed by `apps/web/src/pixi/room-sprite-renderer.ts`.

## Layout

One folder per room family. Filenames follow `<role>_<variant>.png`.

```
office/
  wall_01.png            full-room wall texture (tileable horizontally)
  floor_01.png           floor strip (drawn at the bottom of the room)
  window_strip_01.png    horizontal window band, alpha-cut frames
  desk_cluster_01.png    hero furniture (4-desk pod with monitors+chairs)
  desk_cluster_02.png    alternate hero furniture (deterministic variant)
  plant_01.png           accent prop (floor plant)
  light_overlay_01.png   lighting glow drawn additively on top
```

## Asset spec

- Front-view cutaway, slight perspective depth (~5° down-tilt to suggest a room
  carved into the tower facade).
- Transparent background everywhere except the explicit wall/floor pieces.
- Color/contrast tuned to read at small zoom (rooms are ~120px wide on screen
  at 1x camera zoom).
- Style: modernized SimTower — semi-pixel-art / clean 2D game asset, cozy not
  noisy, strong silhouettes.

## Pipeline

1. Generated via PixelLab MCP (`mcp__pixellab__create_map_object`).
2. Saved here. Vite picks them up at build time via `import.meta.glob` in
   `room-asset-loader.ts`.
3. `room-sprite-renderer.ts` composes them into a layered `RoomContainer`.
4. If a room kind has no folder (or the folder is empty), the renderer falls
   back to the legacy vector path in `room-renderer.ts`.

## Adding a new room kind

- Add a folder named after the asset family (not necessarily 1:1 with
  `RoomKind` — e.g. `service/` covers lobby + elevator + stairs + security +
  housekeeping).
- Drop in PNGs following the role naming above.
- Add a spec entry in `room-sprite-renderer.ts` `ROOM_SPRITE_SPECS` mapping
  the `RoomKind` to its asset folder + layer composition.
- The loader auto-discovers all PNGs; no per-file registration needed.
