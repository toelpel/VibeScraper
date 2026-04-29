# Metro asset generation — outcome (2026-04-29, via create_object API)

3 PixelLab calls, 3/3 keepers — strongest set of the day.

| Asset | Status | Notes |
|---|---|---|
| `train_arriving_01.png` | ✅ | **Spectacular** — sleek silver subway car with "M11 CENTRAL STATION" sign, open doors with overhead handles visible inside, yellow safety stripe on platform edge. Reads instantly as a metro station. |
| `ticket_kiosk_01.png` | ✅ | Small sleek ticket vending machine with cyan touchscreen showing route map. Compact corner accent. |
| `platform_signage_01.png` | ✅ | Modern wood+steel bench with route map signpost showing colored line routes + small trash bin. Back element. |

Wall + floor: programmatic via `METRO_SHELL` (charcoal subway-tile walls, concrete platform floor, **safety-yellow stripe** + cool cyan station-light accent).

Recipe: see `ROOM_SPRITE_SPECS.metro` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).
- Back: `platform_signage` (always present)
- Hero: `train_arriving` (the train IS the station)
- FG (either corner): `ticket_kiosk`, presence 0.6

Metro is a 6×1-cell room — the widest single-floor room in the game. The 256-px-wide `train_arriving` asset scales beautifully to fill the 192-px-world inner width.
