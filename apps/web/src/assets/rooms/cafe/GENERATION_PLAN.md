# Cafe asset generation — outcome (2026-04-29)

3 PixelLab calls, 2/3 keepers.

| Asset | Status | Notes |
|---|---|---|
| `espresso_bar_01.png` | ✅ | Substantial dark-wood counter with chrome espresso machine, pastry display, mugs and chalkboard menu visible behind. Reads as a third-wave coffee shop. |
| `wall_menu_01.png` | ✅ | Long blackboard with white chalk menu rows + warm fairy lights along top edge. |
| `cafe_table_pair_01.png` | ❌ | Empty — BG removal stripped white tablecloth. Pattern: white-on-white assets reliably fail. Skipped; FG slot inactive until regen. |

Wall + floor: programmatic via `CAFE_SHELL` (warm cinnamon/terracotta walls, walnut+honey floor with cream sheen).

Recipe: see `ROOM_SPRITE_SPECS.cafe` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).
- Back: `wall_menu` (always present, alpha 0.95)
- Hero: `espresso_bar` (jitter ±3px)
- FG (either corner): `cafe_table_pair`, presence 0.55 — currently inactive (asset missing)

## Future regen for cafe_table_pair

Avoid white-on-white. Try: "small dark wood bistro table with red-and-white checkered tablecloth, two simple wooden chairs". Color contrast against the asset's own surroundings prevents the BG-removal issue.
