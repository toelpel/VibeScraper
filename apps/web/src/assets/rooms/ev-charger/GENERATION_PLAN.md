# EV-charger asset generation — outcome (2026-04-29, via create_object API)

2 PixelLab calls, 2/2 keepers.

| Asset | Status | Notes |
|---|---|---|
| `charging_station_01.png` | ✅ | Sleek modern EV charging post with cyan info screen + coiled cable + green leaf logo. Hero. |
| `parked_car_01.png` | ✅ | Sleek modern silver electric hatchback profile with charging port flap visible. FG accent (50% presence — half the time the bay is "in use"). |

Wall + floor: programmatic via `EV_CHARGER_SHELL` (pale eco-green walls, polished concrete floor, **electric-cyan accents**).

Recipe: see `ROOM_SPRITE_SPECS["ev-charger"]` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).

The 2-asset minimal design (just hero + fg, no back) works for 1-cell utility rooms — it stays clean and readable at small footprint.
