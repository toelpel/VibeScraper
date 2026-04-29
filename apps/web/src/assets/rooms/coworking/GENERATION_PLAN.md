# Coworking asset generation — outcome (2026-04-29)

4 PixelLab calls, 4/4 keepers (one slightly weak).

| Asset | Status | Notes |
|---|---|---|
| `shared_bench_01.png` | ✅ | Long communal workbench: 4 laptops + ergonomic mesh chairs + small plant. The collaborative-bench mode for hero. |
| `standing_desks_01.png` | ✅ | 3 adjustable height standing desks, each with laptop+monitor and tucked stools. Alt-hero for hero pickFrom. |
| `lounge_seating_01.png` | ⚠️ | Cream couch only — BG removal stripped the side table + notebook. Still works as back band. |
| `phone_booth_01.png` | ✅ | Tall narrow soundproof booth with glass door + chair + lamp inside, clean light wood paneling. |

Wall + floor: programmatic via `COWORKING_SHELL` (light birch/ash walls, honey-oak floor, cream specular).

Recipe: see `ROOM_SPRITE_SPECS.coworking` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).
- Back: `lounge_seating` (always present, alpha 0.92)
- Hero: `pickFrom: ["shared_bench", "standing_desks"]` — alternates per coworking seed
- FG (either corner): `phone_booth`, presence 0.45

### Diversity matrix per coworking instance
- 2 hero modes × ~50% phone_booth presence = 4 visible variants
- A 6-coworking column shows ~3 each of bench/standing-desk + ~3 with phone booth + ~3 without
