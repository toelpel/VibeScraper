# Rooftop bar asset generation — outcome (2026-04-29)

4 PixelLab calls via new `create_object` API, 4/4 keepers — strongest set of the day.

| Asset | Status | Notes |
|---|---|---|
| `bar_counter_01.png` | ✅ | Premium dark-wood bar with brass trim + 2 hanging Edison bulbs + back-shelf with cocktails and amber bottles + 3 metal bar stools. Reads as upscale rooftop bar instantly. |
| `string_lights_01.png` | ✅ | 8 warm Edison-bulb string lights on a slack wire with leafy vines wrapped around. Signature-feature back band. |
| `lounge_chairs_01.png` | ✅ | 2 navy mid-century lounge chairs + low square table with cocktail glasses. Independent fg accent. |
| `olive_planter_01.png` | ✅ | Tall concrete cylindrical planter with small olive tree. Independent fg2 accent. |

Wall + floor: programmatic via `ROOFTOP_BAR_SHELL` (deep twilight-blue walls reading as evening sky, dark wood deck floor, warm Edison-amber glow as accent).

Recipe: see `ROOM_SPRITE_SPECS["rooftop-bar"]` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).
- Back: `string_lights` (always present, alpha 0.95)
- Hero: `bar_counter` (no pickFrom — the bar IS the room)
- FG (left corner): `lounge_chairs`, presence 0.5
- FG2 (right corner): `olive_planter`, presence 0.5

### Diversity matrix

With 2 independent presence-rolled accents at 0.5 each, every rooftop-bar instance shows one of 4 visible states: bar only / bar+chairs / bar+planter / bar+chairs+planter. A 6-bar column reads as a varied venue with different seating layouts.

The string lights overhead are always-on — they're the room's signature visual element so consistency is a feature, not a bug.
