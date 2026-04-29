# Cathedral asset generation — outcome (2026-04-29, via create_object API)

3 PixelLab calls, 3/3 keepers — atemberaubende Visuals.

| Asset | Status | Notes |
|---|---|---|
| `altar_01.png` | ✅ | Stone altar with brass candelabra + gold chalice + altar cloth + holy book on lectern. Hero variant 1 (ceremony mode). |
| `pews_01.png` | ✅ | 3 rows of dark oak church pews with red velvet cushions + brass kneelers + prayer books. Hero variant 2 (congregation mode). |
| `stained_glass_01.png` | ✅ | Full rose-window stained glass with intricate geometric segments in vibrant jewel tones (blues, ruby, emerald, gold) and gothic stone tracery. Spectacular back element. |

Wall + floor: programmatic via `CATHEDRAL_SHELL` (warm sandstone walls, polished dark stone floor, **warm candlelight glow** as floor accent).

Recipe: see `ROOM_SPRITE_SPECS.cathedral` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).
- Back: `stained_glass` (always present, fills full back wall)
- Hero: `pickFrom: ["altar", "pews"]` — ceremony vs congregation per cathedral seed

This is the SECOND 5×2-cell sprite-rendered room (after cinema). Shell scales correctly to large dimensions, and the stained-glass back band reads as the spectacular back wall the cathedral deserves.
