# Rooftop garden asset generation — outcome (2026-04-29)

3 PixelLab calls via new `create_object` API, 3/3 keepers.

| Asset | Status | Notes |
|---|---|---|
| `plant_array_01.png` | ✅ | Lush mixed garden — tall ficus, monstera, herb beds, succulents in steel + terracotta planters. Plant-mode hero variant. |
| `greenhouse_panels_01.png` | ✅ | Beautiful peaked-roof glass greenhouse module with white steel framing and visible plants inside. Greenhouse-mode hero variant. |
| `teak_bench_01.png` | ⚠️ | Bench shape OK but overall composition slightly off (planter looks like a small storage box). Acceptable as fg corner accent. |

Wall + floor: programmatic via `ROOFTOP_GARDEN_SHELL` (dusk-sky-blue walls reading as the sky behind the rooftop, terracotta paver floor, warm sunset glow accent).

Recipe: see `ROOM_SPRITE_SPECS["rooftop-garden"]` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).
- Hero: `pickFrom: ["plant_array", "greenhouse_panels"]` — open garden vs greenhouse mode per seed
- FG (either corner): `teak_bench`, presence 0.55
- No back layer — sky-blue wall already reads as the visible "background" for the rooftop

### Architectural note

This is the first room kind whose `wall` palette intentionally reads as **sky** rather than as an interior wall — the room is on the rooftop, so the structural "back wall" is open air. The dusk-blue tones in `ROOFTOP_GARDEN_SHELL.walls` give the room an outdoor ambient feel.

## Density + diversity pass (2026-04-30)

User feedback from /room-review: *"Kaum Diversität, sonst gut. Könnte grüner / mehr Pflanzen"*. The prior spec used `plant_array` on three layers (back/hero/fg) — same silhouette repeated. Two new assets + spec restructure.

| Asset | Action | Notes |
|---|---|---|
| `flower_bed_01.png` | **new** | Wide colorful flower bed in a wooden raised planter — roses/daffodils/lavender/daisies/tulips. Joins plant_array + greenhouse_panels in hero pickFrom for a third room mode. |
| `hanging_garden_01.png` | **new** | Wide trellis arch covered in cascading purple wisteria + climbing pink/white roses + ivy. Replaces the back-row plant_array clone — gives the rooftop garden visible vertical depth and breaks the "all green leaves" repetition. |

Spec: hero now picks from 3 modes (plant_array / greenhouse_panels / flower_bed). Back layer swapped from cloned plant_array to the new hanging_garden trellis. fg corner accent retained but presence trimmed slightly.
