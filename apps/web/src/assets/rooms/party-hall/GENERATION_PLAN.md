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

## End-game styling pass (2026-04-30)

User: *"end-game Räume die viel Style ausstrahlen sollen"*. 4 PixelLab calls + spec restructure.

| Asset | Action | Notes |
|---|---|---|
| `disco_ball_01.png` | **new** | Mirrored sphere with magenta/cyan/violet light rays radiating outward, hanging on a chrome chain. Renders on hero2 layer center-back. |
| `dance_floor_01.png` | **new** | Wide tileable floor band of glowing magenta/cyan/yellow/purple tiles with pinpoint highlights. Renders on the `floor` layer via floor-strip placement at full room width. |
| `vip_booth_01.png` | **new** | Burgundy velvet curved sofa + marble table + champagne bucket + gold-stanchion-and-rope barrier + glowing VIP sign. New hero pickFrom variant alongside dj_booth — VIP lounge mode vs DJ mode. |
| `dj_booth_02.png` | **new** | Modern professional DJ console: chrome turntables, mixer, laptop, headphones, mic stands, cyan LED ambient backlight. Joins dj_booth_01 in the role's variant pool. |

Spec changes: hero pickFrom = ["dj_booth", "vip_booth"]. fg + fg2 speaker_stack presence 0.7→0.85 (corners now nearly always anchored). hero gets `maxWidthFrac: 0.42` so the wide vip_booth doesn't balloon. New `floor` layer for dance_floor (alpha 0.9). New `hero2` layer for disco_ball (anchored center-back, presence 0.85). Disco lights band trimmed 12→10px.

## Iteration: ceiling fix + crowd + bouncer (2026-04-30)

User: *"Disco-Kugel müsste an die Decke (ist aktuell mitte des Raums). VIP-Lounge ist etwas gross — dafür darf es noch etwas mehr Assets im Raum haben."*

**Spec fix:** Disco ball moved from `hero-centered, bottomInset:18` (which anchors bottom-center, putting the ball mid-room) to `back-aspect-preserved, topInset:1` (anchors at top-center — actually hangs from the ceiling). Hero shrunk: maxHeightFrac 0.55→0.45, maxWidthFrac 0.42→0.34, bottomInset 1→6. VIP no longer dominates the silhouette.

| Asset | Action | Notes |
|---|---|---|
| `bouncer_01.png` | **new** | Tall security guard silhouette in black suit + sunglasses + crossed arms. Renders on `light` layer at right corner — stands guard in front of the right speaker stack, exactly like a real club entrance. |
| `crowd_silhouette_01.png` | **new** | Tileable row of dancing partygoers with raised arms. Renders on `wall` layer at mid-height across the dance floor — adds "the place is packed" energy. wall layer (z=0) is BEHIND every other element so the crowd sits behind the DJ/VIP without occluding the hero silhouette. |
