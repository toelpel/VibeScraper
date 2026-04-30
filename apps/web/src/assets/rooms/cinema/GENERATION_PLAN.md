# Cinema asset generation — outcome

## Initial pass (2026-04-29, via create_object API)
3 PixelLab calls, 3/3 keepers.

| Asset | Status | Notes |
|---|---|---|
| `audience_seats_01.png` | ✅ | 4 rows of plush red velvet theater seats with dark wood armrests. Beautiful classic-cinema feel. Hero. |
| `movie_screen_01.png` | ⚠️→✅ | Came back as a sunset silhouette of two figures in a frame — actually reads charmingly as "a romance movie playing". Kept as back band, now part of a film-variety pool. |
| `popcorn_cart_01.png` | ✅→regen | Classic red-and-white striped popcorn cart. Replaced 2026-04-30 with cleaner version. |

## Diversity + polish pass (2026-04-30, /room-fix cinema)

User feedback from /room-review: *"Empty + popcorn machine looks bad + screen could be better"*. The room had ONE film silhouette + ONE popcorn cart shared by every cinema in the tower → monoculture. Fixed by adding 3 film variants + a wall poster + cleaner popcorn cart.

| Asset | Action | Notes |
|---|---|---|
| `movie_screen_02.png` | **new** | Sci-fi space movie: starfield, ringed planet, ship silhouette, colorful nebula glow. |
| `movie_screen_03.png` | **new** | Noir/action thriller: dark city skyline at night, neon signs, rain streaks, trenchcoat-figure silhouette under warm lamppost. |
| `movie_screen_04.png` | **new** | Cheerful animated adventure: green hills, blue sky, red hot-air balloon, distant castle silhouette — Pixar/Disney palette. |
| `popcorn_cart_01.png` | regenerated | Old version was a busy carnival-style cart that didn't read cleanly at small scale. New: minimal red enamel cart with glass dome + brass trim + small POPCORN sign. |
| `cinema_poster_01.png` | **new** | Vintage "STARDRIFT" mid-century movie poster — silhouettes against giant moons. Mounted on the left wall at mid-height (fg2 accent). Adds cinema-lobby feel. |

Movie-screen variety works through pickAssetUrl's deterministic variant selection: every cinema in the tower picks 1 of 4 films based on its room seed. No spec change needed beyond the assets — same role, multiple variants.

Recipe: see `ROOM_SPRITE_SPECS.cinema` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).
- Back: `movie_screen` (always present, 4 film variants picked per cinema)
- Hero: `audience_seats` (always present)
- FG (right corner): `popcorn_cart`, presence 0.65 (bumped from 0.5)
- FG2 (left wall, raised): `cinema_poster`, presence 0.7

### After-state verification (2026-04-30)

Captured 6 variants. Each cinema shows a different film silhouette playing on the back screen — visible as romance/sci-fi/noir/animated mix across the 6 variants. Stardrift poster reads on the left wall in ~70% of variants. Popcorn cart cleaner. Reference: `f:/tmp/room-fix-cinema-after.png`.

This is the first 5×2-cell sprite-rendered room. The shell scales correctly to 160×72 px world space; assets fit cleanly when scaled by `back-scaled` and `hero-centered` placements.
