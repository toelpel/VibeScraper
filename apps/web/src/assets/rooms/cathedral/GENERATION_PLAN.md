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

## End-game styling pass (2026-04-30)

User: *"end-game Räume die viel Style ausstrahlen sollen"*. Plus the older /room-review feedback *"Leer, alle Assets schlecht — alles neu generieren"*. 4 PixelLab calls + spec restructure into a 4-mode ceremonial space.

| Asset | Action | Notes |
|---|---|---|
| `chandelier_01.png` | **new** | Massive crystal-and-brass cathedral chandelier with tiered crystal pendants, candle glows, iron chain. Hangs from the ceiling on the new hero2 layer. |
| `organ_01.png` | **new** | Grand pipe organ — wooden console with multiple keyboards + organist bench supporting a mountain of vertical tin pipes in tiered heights. Joins altar/pews/wedding_arch as a hero pickFrom mode. |
| `stained_glass_02.png` | **new** | Gothic ROSE WINDOW: perfect circle with twelve radial petal-shaped segments in jewel tones (ruby/sapphire/emerald/amber/violet) and stone tracery. Joins stained_glass_01 in the variant pool — different cathedrals show different windows. |
| `wedding_arch_01.png` | **new** | Floral ceremony arch covered in white roses + pink peonies + ivy, flanked by two tall iron candle stands, with a bridal bouquet on a marble pedestal. The win-condition wedding setup. |

Spec: hero pickFrom = ["altar", "pews", "organ", "wedding_arch"] — 4 ceremony modes. New hero2 layer for the chandelier. fg/fg2 candelabra presence 0.65→0.85. maxWidthFrac on hero (0.4) to keep wide assets from ballooning. Stained-glass back band unchanged in mechanic but now picks from 2 variants per cathedral.

## Major restyle (2026-04-30)

User feedback: *"Kerzenständer hat keinen transparenten Hintergrund — können wir löschen/ersetzen. Orgel evtl. links/rechts platzieren. Stained_glass hübsch aber wirkt horizontal verzerrt — kleiner entlang der Wand 2-3x platzieren. Raum wirkt immer noch sehr leer."*

Four new assets + complete spec restructure into a properly populated 7-layer cathedral.

| Asset | Action | Notes |
|---|---|---|
| `floor_candelabra_01.png` | regenerated | Old version had non-transparent background. New: tall iron tripod with 5-arm candle holder + warm flames, alpha-cut crisp. |
| `choir_stalls_01.png` | **new** | Row of 3 dark walnut gothic choir stalls with pointed-arch backrests + red velvet kneelers. Rendered on `floor` layer behind the hero — dignified back-row backdrop. |
| `votive_candles_01.png` | **new** | Tiered iron rack of small lit votive candles on a wooden stand + prayer kneeler. Renders on `fg2` at the right side of the nave. |
| `heraldic_banner_01.png` | **new** | Tall ruby velvet processional banner with gold Chi-Rho + cross + tassels. Two banners flank the back wall via `wall` layer with maxCount:2. |

**Spec restructure:**

- `stained_glass`: was ONE stretched window (looked horizontally distorted). Now `back-aspect-preserved repeat:true maxCount:3 pickPerTile:true` — three smaller windows tiled along the back wall, each picking a different variant (rose window vs traditional pattern) per position.
- `chandelier`: was `hero-centered bottomInset:28` (mid-room). Now `back-aspect-preserved topInset:1` — actually hangs from the ceiling.
- `organ`: removed from hero pickFrom (was rotating with altar/pews/wedding_arch). Now lives permanently on the **left** side via `hero-zone xFrac:0.14` — every cathedral has an organ in its transept, just like real cathedrals.
- Hero pickFrom now: altar / pews / wedding_arch — purely ceremonial focal point on the central nave.
- New layers: wall (banners), floor (choir stalls), fg (organ), fg2 (votive candles), light (single floor candelabra). All 8 layer slots used, no clobbering.

The cathedral now has 8-9 visible elements per render: 3 windows + 2 banners + chandelier + 1 hero (altar/pews/arch) + organ + votive candles + choir stalls + floor candelabra. End-game monumental feel achieved.

## Majestic restyle (2026-04-30)

User feedback: *"Anderer Background wäre besser. Assets etwas lieblos verteilt. Teppich auf Boden? Soll fürstlich/majestätisch aussehen. Fenster überlagern sich mit den Fahnen."*

Three coordinated changes — palette, layout, new asset:

### 1. Shell palette → majestic burgundy/gold

`CATHEDRAL_SHELL` rewritten:
- Walls: warm sandstone → **deep burgundy/aubergine/wine** (5 tones). Stained-glass-tinted royalty.
- Floors: dark stone → **black + wine + obsidian marble**. Polished depth.
- Wainscot: brown trim → **gold-leaf tinted panels** (4 tones).
- floorAccent kept warm gold + brass.

### 2. New asset

| Asset | Notes |
|---|---|
| `aisle_carpet_01.png` | Long ruby velvet runner with gold-thread scrollwork edge borders + gold tassels. Rendered on `floor` layer via floor-strip placement (height 6px, full room width) — runs the length of the cathedral nave. |

### 3. New `back2` layer + curated layout

Added `back2` layer slot to the LayerSpec union and RoomNode (renders between `back` and `hero`). Cathedral now uses **9 distinct layers** with no clobbering:

- **wall**: heraldic_banner-LEFT at hero-zone xFrac:0.375 (precise gap between window-1 and window-2)
- **back2**: heraldic_banner-RIGHT at hero-zone xFrac:0.625 (precise gap between window-2 and window-3)
- **floor**: aisle_carpet (floor-strip)
- **back**: stained_glass × 3 (tiled, pickPerTile, maxCount:3 at xFrac 0.25/0.5/0.75)
- **hero**: altar/pews/wedding_arch pickFrom (centered on the runner)
- **hero2**: chandelier (ceiling-anchored)
- **fg**: organ (left transept, hero-zone xFrac:0.14)
- **fg2**: votive_candles (right side, hero-zone xFrac:0.86)
- **light**: floor_candelabra (hero-zone xFrac:0.32 — fixed near altar, no longer "either" random)

Banner-window overlap fixed: each banner is precisely 11% of inner.w wide and centered exactly between adjacent windows. No more visual collision.

The cathedral now feels properly fürstlich — deep burgundy stone, gold trim, ruby runner on black marble, three jewel-toned windows flanked by ceremonial banners, organ in the transept, votive candles for the faithful. End-game monumental.
