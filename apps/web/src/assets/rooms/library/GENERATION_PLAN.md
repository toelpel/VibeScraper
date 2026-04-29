# Library asset generation — outcome (2026-04-29)

4 PixelLab calls, 4/4 keepers — strongest set of the 5-room batch.

| Asset | Status | Notes |
|---|---|---|
| `reading_table_01.png` | ✅ | Long dark wood table + 3 classic green-shade banker's lamps + open books. Reads as a Reading Room. |
| `study_carrels_01.png` | ✅ | Row of 3 partitioned study carrels with lamps + open books + chairs. Alt-hero (study-mode). |
| `bookshelf_wall_01.png` | ✅ | Floor-to-ceiling bookshelves packed with multicolor book spines (reds, blues, greens, creams). |
| `armchair_01.png` | ✅ | Classic oxblood-leather wingback armchair with brass tacks + side table + green-lamp. |

Wall + floor: programmatic via `LIBRARY_SHELL` (deep walnut walls, dark hardwood floor, **green banker-lamp glow** as floorAccent — uniquely scholarly).

Recipe: see `ROOM_SPRITE_SPECS.library` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).
- Back: `bookshelf_wall` (always present, alpha 0.95) — fills the back wall like a real library
- Hero: `pickFrom: ["reading_table", "study_carrels"]` — open-table vs partitioned-study mode
- FG (either corner): `armchair`, presence 0.5

### Why bookshelf as back-wall (not hero)

Same architectural pattern as shop's `shelf_wall`: when the entire back wall is the defining visual element of the room (shop = product shelving, library = books), it goes in the `back` layer. Hero is the "activity surface" (reading table or study carrels) that sits in front.
