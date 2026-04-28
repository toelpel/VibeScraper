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

## Reuse for `hotel`?
The apartment family folder is also a candidate parent for the `hotel` recipe — both are residential rooms. When wiring hotel later, consider sharing the `apartment` folder vs. creating a separate `hotel/`. Decision pending the visual difference (hotel = checkered tiled bed, etc.).
