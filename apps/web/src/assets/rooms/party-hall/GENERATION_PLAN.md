# Party hall asset generation — outcome (2026-04-29, via create_object API)

3 PixelLab calls, 3/3 keepers — strongest visual identity of the day.

| Asset | Status | Notes |
|---|---|---|
| `dj_booth_01.png` | ✅ | Sleek black DJ booth with vibrant magenta + cyan LED accent lines, fog wisp emerging from side. Pure nightclub energy. Hero. |
| `disco_lights_01.png` | ✅ | Mirror disco ball + 6 spotlights on black truss casting magenta and cyan light cones. Back band. |
| `speaker_stack_01.png` | ✅ | Tall stacked speaker tower with magenta accent lines. Used as fg AND fg2 (same asset, both corners) for symmetric stage layout. |

Wall + floor: programmatic via `PARTY_HALL_SHELL` (deep purple-black walls, dance-floor black, **vibrant magenta + cyan neon** accents).

Recipe: see `ROOM_SPRITE_SPECS["party-hall"]` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).

### Symmetric corner accent trick

Same `speaker_stack` asset is referenced in both `fg` (corner: "left") AND `fg2` (corner: "right") layers, both at presence 0.7. This produces a symmetric "speakers flanking the dance floor" look with high probability. With independent presence rolls, possible visible states:
- both speakers (49%) — the typical "loaded stage"
- only one speaker (42%) — asymmetric, still works
- no speakers (9%) — quieter / chill mode
