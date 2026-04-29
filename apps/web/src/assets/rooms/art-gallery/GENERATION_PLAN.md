# Art gallery asset generation — outcome (2026-04-29)

3 PixelLab calls via new `create_object` API, 3/3 keepers.

| Asset | Status | Notes |
|---|---|---|
| `wall_paintings_01.png` | ✅ | 4 framed contemporary art pieces: abstract color field, minimal landscape, geometric, modern portrait. Excellent visual variety — reads as a real curated wall. |
| `sculpture_pedestal_01.png` | ✅ | White marble plinth with flowing organic bronze sculpture on top. Showcase-mode hero. |
| `viewing_bench_01.png` | ✅ | Long minimalist cream leather bench + small stack of art catalogues. Visitor-rest hero. |

Wall + floor: programmatic via `ART_GALLERY_SHELL` (pale gallery white-grey walls, polished concrete floor, warm spotlight halo accent).

Recipe: see `ROOM_SPRITE_SPECS["art-gallery"]` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).
- Back: `wall_paintings` (always present)
- Hero: `pickFrom: ["sculpture_pedestal", "viewing_bench"]` — showcase vs visitor-rest mode per seed
