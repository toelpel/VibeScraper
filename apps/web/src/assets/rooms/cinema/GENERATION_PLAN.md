# Cinema asset generation — outcome (2026-04-29, via create_object API)

3 PixelLab calls, 3/3 keepers.

| Asset | Status | Notes |
|---|---|---|
| `audience_seats_01.png` | ✅ | 4 rows of plush red velvet theater seats with dark wood armrests. Beautiful classic-cinema feel. Hero. |
| `movie_screen_01.png` | ⚠️ | Came back as a movie poster (sunset silhouettes of two figures in a frame) rather than a blank white screen — but actually charming, reads as "a movie playing". Kept as back band. |
| `popcorn_cart_01.png` | ✅ | Classic red-and-white striped popcorn cart with yellow lightbulb sign + soda bucket. FG accent. |

Wall + floor: programmatic via `CINEMA_SHELL` (deep burgundy walls, theater-black floor, **warm popcorn-amber** accent).

Recipe: see `ROOM_SPRITE_SPECS.cinema` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).

This is the first 5×2-cell sprite-rendered room. The shell scales correctly to 160×72 px world space; assets fit cleanly when scaled by `back-scaled` and `hero-centered` placements.
