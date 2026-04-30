# Library asset generation — outcome

## Initial pass (2026-04-29)
4 PixelLab calls, 4/4 keepers — strongest set of the 5-room batch.

| Asset | Status | Notes |
|---|---|---|
| `reading_table_01.png` | ✅ | Long dark wood table + 3 classic green-shade banker's lamps + open books. Reads as a Reading Room. |
| `study_carrels_01.png` | ✅ | Row of 3 partitioned study carrels with lamps + open books + chairs. Alt-hero (study-mode). |
| `bookshelf_wall_01.png` | ✅ | Floor-to-ceiling bookshelves packed with multicolor book spines (reds, blues, greens, creams). |
| `armchair_01.png` | ✅ | Classic oxblood-leather wingback armchair with brass tacks + side table + green-lamp. |

## Regeneration pass (2026-04-30, /room-fix library)

Triggered by /room-review feedback: *"Stuhl ist 3D und nicht front-facing, ebenso das kleine Möbel"*. Three assets regenerated as strict orthographic side elevations + one new accent prop introduced.

| Asset | Action | Reason |
|---|---|---|
| `armchair_01.png` | regenerated | Old version had 3/4 perspective on the side table next to the armchair. New: pure front profile, wingback shape clearly readable, side-table eliminated to keep the silhouette clean. |
| `reading_table_01.png` | regenerated | Old version had mild perspective on table edge + lamps. New: flat front elevation, lamps purely silhouetted as green-shade + brass-stem from the side. |
| `study_carrels_01.png` | regenerated | Old version had partition depth implied via 3/4 angle. New: each carrel is a flat front-on rectangle with lamp + book on top, reads as repeating pattern. |
| `library_globe_01.png` | **new** | Antique brass globe on dark wood stand. New `fg2` accent on the left corner — adds rotational variety opposite the armchair. |

Wall + floor: programmatic via `LIBRARY_SHELL` (deep walnut walls, dark hardwood floor, **green banker-lamp glow** as floorAccent — uniquely scholarly).

Recipe: see `ROOM_SPRITE_SPECS.library` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).
- Back: `bookshelf_wall` (always present, alpha 0.95) — fills the back wall like a real library
- Hero: `pickFrom: ["reading_table", "study_carrels"]` — open-table vs partitioned-study mode
- FG (right corner): `armchair`, presence 0.65
- FG2 (left corner): `library_globe`, presence 0.55 — second independent corner gives 4-way density variation per variant

### Why bookshelf as back-wall (not hero)

Same architectural pattern as shop's `shelf_wall`: when the entire back wall is the defining visual element of the room (shop = product shelving, library = books), it goes in the `back` layer. Hero is the "activity surface" (reading table or study carrels) that sits in front.

### After-state verification (2026-04-30)

Captured 6 variants at day=0.5, occupancy=0.7. All 6 read as distinct compositions: armchair-only, globe-only, both-corners, hero-only mix between reading table and study carrels. Front-facing perspective complaint resolved. Density adequate; rooms feel populated without being cluttered.

Reference captures: `f:/tmp/room-fix-library-before.png` / `f:/tmp/room-fix-library-after.png`.
