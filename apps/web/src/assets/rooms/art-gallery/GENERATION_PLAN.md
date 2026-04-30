# Art gallery asset generation — outcome

## Initial pass (2026-04-29, via new create_object API)
3 PixelLab calls, 3/3 keepers.

| Asset | Status | Notes |
|---|---|---|
| `wall_paintings_01.png` | ✅ | 4 framed contemporary art pieces: abstract color field, minimal landscape, geometric, modern portrait. Excellent visual variety — reads as a real curated wall. |
| `sculpture_pedestal_01.png` | ✅ | White marble plinth with flowing organic bronze sculpture on top. Showcase-mode hero. |
| `viewing_bench_01.png` | ✅ | Long minimalist cream leather bench + small stack of art catalogues. Visitor-rest hero. |

## Sculpture variants (2026-04-30, follow-up to curated wall)

Two new sculpture variants added to the `sculpture_pedestal` role pool — when a room rolls the sculpture-mode hero (instead of viewing-bench), it picks deterministically from these three depending on the room seed.

| Asset | Style |
|---|---|
| `sculpture_pedestal_01.png` | Original: bronze organic sculpture on white marble plinth |
| `sculpture_pedestal_02.png` | **new** Classical Greek/Roman white marble bust on tall white plinth |
| `sculpture_pedestal_03.png` | **new** Modernist twisting bronze sculpture on low matte-black plinth |

No spec change required — `pickFrom: ["sculpture_pedestal", "viewing_bench"]` already plays through the variant pool via `pickAssetUrl(family, role, variantRoll)`. Adding `_02` and `_03` files automatically triples the sculpture-mode variety.

## Curated wall pass (2026-04-30, follow-up)

User feedback after the polish pass: "generier weitere Kunstwerke und Bilder und implementiere die eben implementierten Parameter auch für die Bilder". Three new paintings added as variants of the `wall_paintings` role + a new `pickPerTile` flag on `back-aspect-preserved` so each tile picks a different variant deterministically.

| Asset | Style | Frame |
|---|---|---|
| `wall_paintings_01.png` | Abstract geometric (warm reds + blues + mustard) | Ornate gilded gold |
| `wall_paintings_02.png` | Classical landscape (sunset over hills + lake + cypresses) | Dark walnut |
| `wall_paintings_03.png` | Modern minimalist portrait (terracotta skin, emerald background) | Slim matte black |
| `wall_paintings_04.png` | Color-field three-band (navy / cream / mustard, Rothko-style) | Slim white |

Renderer change: `back-aspect-preserved` placement gained `pickPerTile?: boolean`. When true, each tile resolves its own asset variant via `pickAssetUrl(family, role, variantRoll + i*7919)` — same role, different variant index per tile position. Tile size is recomputed per tile from its own texture so mixed-aspect variants don't all clone the first one's width.

Spec update: `placement: { kind: "back-aspect-preserved", topInset: 3, height: 14, repeat: true, maxCount: 3, pickPerTile: true }`. Combined with `maxCount: 3` and even-distribution mode, this gives exactly 3 paintings per gallery, each visibly different, with per-room variety in the mix (gallery #1 shows abstract+portrait+colorfield, gallery #2 shows landscape+abstract+colorfield, etc.).

This pattern is now reusable for any "curated wall" room — bookcases with different book-stack variants, metro platforms with different ad posters, etc.

## Polish pass (2026-04-30, /room-fix art-gallery)

Triggered by /room-review feedback: *"Bilder horizontal verzogen, Tisch/Desk unpassend. Etwas leer und wenig prunkvoll."*. Two assets needed regen and one new prop was added for prunkvoller Wirkung.

| Asset | Action | Reason |
|---|---|---|
| `wall_paintings_01.png` | regenerated | Old asset was a composite of 4 different paintings shown side-by-side with subtle 3/4 frame depth — when tiled across the back band via `back-aspect-preserved repeat:true`, the composite stretched into a smeared row. New: a SINGLE ornate gilded-gold-framed portrait-format painting in pure flat front elevation, designed for clean tiling. |
| `viewing_bench_01.png` | regenerated | Old version had 3/4 perspective on the bench seat. New: pure side elevation of an elegant low backless bench with tapered legs, cream cushion, and brass-tack accents — classic Frieze museum-bench silhouette. |
| `gallery_plant_01.png` | **new** | Tall monstera in a brass cylindrical planter, side profile. New `fg2` left-corner accent — adds prunkvolle, lived-in feel and breaks up the flat wall on the opposite side from the info plaque. |

Wall + floor: programmatic via `ART_GALLERY_SHELL` (pale gallery white-grey walls, polished concrete floor, warm spotlight halo accent).

Recipe: see `ROOM_SPRITE_SPECS["art-gallery"]` in [room-sprite-renderer.ts](../../../pixi/room-sprite-renderer.ts).
- Back: `wall_paintings` (always present, tiled with 6px gap — single painting repeats cleanly across the wall)
- Hero: `pickFrom: ["sculpture_pedestal", "viewing_bench"]` — showcase vs visitor-rest mode per seed. `maxHeightFrac: 0.65, maxWidthFrac: 0.32` so the wide bench doesn't balloon to ~50% room width while the tall narrow pedestal still uses its full height budget.
- FG (right corner): `info_plaque`, presence 0.7, `widthFrac 0.13, maxHeightFrac 0.65` (bumped ~30% so the plaque actually reads instead of vanishing)
- FG2 (left corner): `gallery_plant`, presence 0.65

### After-state verification (2026-04-30)

Captured 6 variants at day=0.5, occupancy=0.7. Paintings now read as a clean row of 3 ornate gilded artworks with proper aspect ratio. Hero alternation between bench and pedestal is visibly distinct. Plant adds a prunkvolle accent in ~65% of variants on the left.

Reference captures: `f:/tmp/room-fix-art-gallery-before.png` / `f:/tmp/room-fix-art-gallery-after.png`.
