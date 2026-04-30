/**
 * Sprite-composed per-room renderer. Replaces the legacy vector path in
 * `room-renderer.ts` for room kinds that have artwork in `assets/rooms/`.
 *
 * Per-room scene tree (one RoomContainer instance per `room.id`):
 *
 *   RoomContainer (positioned at the room's world coords)
 *     ├── shellGfx       Graphics — body rect, iso-top, right-wall, outline
 *     ├── wallLayer      Container — wall texture (tileable horizontally)
 *     ├── floorLayer     Container — floor strip at the bottom
 *     ├── backLayer      Container — back-prop sprites (e.g. window strip)
 *     ├── heroLayer      Container — hero furniture (centered, 1 sprite)
 *     ├── fgLayer        Container — foreground props (e.g. plant)
 *     └── lightLayer     Container — additive lighting glow
 *
 * Variant choice is deterministic per `room.id` so save/load is stable.
 *
 * Adding a new room kind:
 *   1. Drop PNGs into `assets/rooms/<family>/<role>_<variant>.png`
 *      (filenames documented in `assets/rooms/README.md`).
 *   2. Add an entry to `ROOM_SPRITE_SPECS` mapping the `RoomKind` to its
 *      asset family + layer composition.
 *   3. That's it — the loader auto-discovers PNGs and `canRender()` flips
 *      to true once the spec entry exists *and* at least the wall+floor
 *      assets are present.
 */

import { CELL_PX, FLOOR_PX, ROOM_SPECS, type PlacedRoom, type RoomKind } from "@vibescraper/shared";
import { Container, Graphics, Sprite, TilingSprite, type Texture } from "pixi.js";
import {
  familyHasAssets,
  getCachedTexture,
  hasRole,
  pickAssetUrl,
  warmFamily,
  type AssetFamily,
} from "./room-asset-loader.js";
import { Rng, seedFromId } from "./room-variants.js";

/** Same shape as the legacy renderer's context — passed straight through. */
export interface RoomRenderContext {
  dayPhase: number;
  occupancy: number;
  elapsed: number;
}

/**
 * How a single asset role should be placed inside the room's bounding box.
 * Coordinates are pixel-space within the inner area (wall+floor layers
 * draw inside the same box; the shell graphics draws the outer frame).
 */
type Placement =
  | { kind: "wall-tile" } // tile horizontally, full inner width × full inner height
  | { kind: "floor-strip"; height: number } // anchored to bottom, full width
  | { kind: "window-band"; topInset: number; height: number } // tile horizontally inside a band
  | { kind: "back-scaled"; topInset: number; height: number } // scale single sprite to fit band
  | {
      // Aspect-preserving band placement. Use this for portrait-oriented assets
      // (paintings, cabinets, lamps) that would visibly smear sideways under
      // `back-scaled` (which fills the full band width regardless of aspect).
      //
      // The asset is scaled to fit the band's `height` exactly; its width is
      // derived from its native aspect ratio. Then:
      //  - `repeat: false` → one copy, horizontally centered in the band.
      //  - `repeat: true`  → multiple copies tiled across the band with `gap`
      //                      pixels between, evenly distributed (so the row of
      //                      copies is centered as a group).
      //
      // Pick `repeat: true` for "many lamps / many paintings across a wide
      // wall" situations and `repeat: false` for "single large fixture".
      kind: "back-aspect-preserved";
      topInset: number;
      height: number;
      repeat?: boolean;
      gap?: number;
      /** Hard cap on number of copies. When set, copies are distributed
       * evenly across the FULL inner width (not clustered as a centered
       * tight row). Use for "two cabinets flanking the room" rather than
       * "as many as fit packed in the middle". */
      maxCount?: number;
      /** Pick a different asset variant per tile (deterministic per tile
       * index). Used for galleries: each painting on the wall is a
       * different artwork, not 4 copies of the same one. Requires the
       * role to have multiple variants in the asset folder. */
      pickPerTile?: boolean;
    }
  | {
      kind: "hero-centered";
      bottomInset: number;
      maxHeightFrac: number;
      /** Optional cap on width as fraction of inner width. Useful when a
       * `pickFrom` mixes a tall narrow asset with a wide low one — scaling
       * by height alone lets the wide asset balloon horizontally. */
      maxWidthFrac?: number;
    }
  | {
      // Hero-style placement at an arbitrary horizontal position. Used for
      // multi-zone rooms (e.g. condo with kitchen + bed/sofa zones) so the
      // room reads as a real apartment with multiple functional areas
      // instead of a single centered piece floating in empty space.
      kind: "hero-zone";
      /** Horizontal anchor center as fraction of inner width (0=left edge, 1=right edge). */
      xFrac: number;
      bottomInset: number;
      /** Width cap as fraction of inner width — keeps the zone in its lane. */
      maxWidthFrac: number;
      maxHeightFrac: number;
    }
  | {
      kind: "fg-corner";
      corner: "left" | "right" | "either";
      bottomInset: number;
      widthFrac: number;
      /**
       * Safety cap on sprite height. Without it, tall-thin assets (plants,
       * water coolers, wine racks) get scaled by `widthFrac` alone, then
       * grow vertically to whatever their aspect ratio dictates — often
       * filling the whole room and dominating the silhouette. Set this to
       * keep them visually scaled like accents.
       */
      maxHeightFrac?: number;
    }
  | { kind: "light-overlay" }; // covers the inner area, additive

interface LayerSpec {
  /**
   * Which container the resulting display object goes into. Layers `fg`
   * and `fg2` are both foreground-prop slots — use both when a recipe
   * wants two independently-presence-rolled accents (typically one anchored
   * to the left corner, one to the right) so neither clobbers the other.
   * `hero` and `hero2` are parallel main-prop slots — use both for two-zone
   * rooms (e.g. apartment with kitchen-zone left + bed/sofa-zone right).
   */
  layer: "wall" | "floor" | "back" | "back2" | "hero" | "hero2" | "fg" | "fg2" | "light";
  /**
   * Asset role to render. If `pickFrom` is set, this is the fallback used
   * when the seed picks an unavailable variant; otherwise it's the role.
   */
  role: string;
  /**
   * Optional alternative roles. If set, the per-instance Rng picks one
   * (uniformly) from this list — used for hero alternation like
   * "sofa OR bed in this condo". Gives a clean either/or with zero overlap.
   */
  pickFrom?: readonly string[];
  placement: Placement;
  /** Optional alpha — defaults to 1 (or 0.6 for light-overlay). */
  alpha?: number;
  /**
   * Per-instance tint palette. The Rng picks one entry per `room.id` and
   * applies it as `Sprite.tint`. Use subtle shifts (close-to-white tones)
   * for hero pieces; bigger ranges for accent pieces like plants.
   */
  tintPalette?: readonly number[];
  /**
   * Probability this layer is rendered for any given room. Default 1.
   * < 1 means some rooms skip this layer entirely (e.g. ~30% of offices
   * have no plant), which adds visible diversity at zero asset cost.
   */
  presence?: number;
  /** Max position jitter in inner-pixels, sampled per-instance. */
  jitter?: { x?: number; y?: number };
}

/**
 * Per-instance variation for the programmatic shell (wall + floor).
 * Sampled deterministically per `room.id` so the same office always has
 * the same wall color across save/load.
 */
interface ShellPalette {
  /** Wall base colors — Rng picks one. Should be a tight family. */
  walls: readonly number[];
  /** Floor base colors — Rng picks one. */
  floors: readonly number[];
  /** Floor specular-highlight color (top edge of floor strip). */
  floorAccent: readonly number[];
  /** Wainscoting line color. */
  wainscot: readonly number[];
}

interface RoomSpriteSpec {
  family: AssetFamily;
  /** Layers in draw order (lowest first). */
  layers: ReadonlyArray<LayerSpec>;
  /** Optional shell palette; without it `drawShell` uses default greys. */
  shell?: ShellPalette;
}

/**
 * Default shell palette used when a kind doesn't specify one. Neutral
 * warm-greys that work for most interior rooms.
 */
const DEFAULT_SHELL: ShellPalette = {
  walls: [0x4a4438],
  floors: [0x2a2a30],
  floorAccent: [0xb89870],
  wainscot: [0x6a5a3a],
};

/**
 * Office-family palette. Wider spread than feels safe, on purpose: at 64px
 * room width the variation only reads if the chroma deltas are big enough
 * to survive the dark room body underneath. A "barely-distinguishable"
 * palette in isolation looks dead-uniform in the actual scene.
 */
const OFFICE_SHELL: ShellPalette = {
  walls: [
    0x554840, // warm tan
    0x4a4640, // neutral cool grey
    0x504236, // brownish
    0x584a3a, // dusty beige
    0x423e36, // dark olive-grey
    0x504846, // pale stone
    0x584a44, // mocha
  ],
  floors: [
    0x2a2a30, // charcoal
    0x282830, // near-black
    0x322a26, // warm dark brown
    0x2a2a3a, // slate
    0x363028, // dark mahogany
  ],
  floorAccent: [
    0xb89870, // warm gold (default)
    0xc8a878, // amber
    0xa88860, // bronze
    0x88a0c0, // cool blue (cold-light office)
    0xc8b088, // pale beige
  ],
  wainscot: [
    0x6a5a3a, 0x705a40, 0x685038, 0x6a604a, 0x504a3a,
  ],
};

/** Plant tints — wider hue spread for visible diversity. */
const PLANT_GREENS: readonly number[] = [
  0xffffff, // no tint
  0xc8e8b8, // bright fresh green
  0xb8d8c8, // cool sage
  0xe8d8a0, // warm autumnal
  0xb0c8a8, // dusty
  0xe0c8a0, // golden hour
];

/** Window strip tints — tonal shifts simulating different light/time conditions. */
const OFFICE_WINDOW_TINTS: readonly number[] = [
  0xffffff,
  0xd8e0f0, // cooler / morning
  0xf8e8c8, // warmer / afternoon
  0xe0e8e8, // overcast
  0xf0e0d8, // dusk
];

/**
 * Restaurant family: warm copper/red walls, dark hardwood floor.
 * Restaurants are dining rooms — palette pulls toward warm "appetite" tones.
 */
const RESTAURANT_SHELL: ShellPalette = {
  walls: [
    0x4a2820, // dark burgundy
    0x583028, // brick red
    0x4a3624, // warm sienna
    0x542a1c, // oxblood
    0x42301c, // dark mahogany
    0x504030, // chestnut
  ],
  floors: [
    0x2c1a10, // espresso
    0x301a0c, // dark walnut
    0x281612, // black cherry
    0x36241a, // toasted walnut
  ],
  floorAccent: [
    0xc89058, // amber polish
    0xd8a060, // copper glow
    0xb87840, // bronze
    0xc8a070, // pale candlelight
  ],
  wainscot: [
    0x6a4028, 0x704830, 0x685028, 0x80583a,
  ],
};

/** Restaurant accent tints — pendant lamps and bar bottles in warm hues. */
const RESTAURANT_PENDANT_TINTS: readonly number[] = [
  0xffffff,
  0xfff0c8, // pale gold
  0xffe0a0, // amber
  0xffd098, // brass
];

/**
 * Apartment/condo family — premium domestic palette modeled after the
 * user's reference (cream/grey walls, dark warm wood floor, dark frame
 * around each unit). Walls are notably lighter than the iteration-1
 * version to match the modern apartment look; floors are darker / richer
 * (the dark plank wood from the reference) with subtle warm sheen.
 */
const APARTMENT_SHELL: ShellPalette = {
  walls: [
    0x6a6256, // warm light grey
    0x70685a, // cream-tinted grey
    0x6c6458, // pale taupe
    0x746a5c, // light cocoa
    0x685c50, // dusty mushroom
    0x726a5c, // soft beige
    0x6c625a, // dove
  ],
  floors: [
    0x2c1c10, // dark walnut plank
    0x32200e, // espresso oak
    0x281810, // ebony hardwood
    0x361c0c, // dark mahogany
    0x2c1810, // burnt umber
  ],
  floorAccent: [
    0xa88058, // warm wood sheen
    0xb88c60, // amber polish
    0x886848, // dark caramel
    0xa88060, // chestnut highlight
  ],
  wainscot: [
    0x383028, 0x402c20, 0x342820, 0x3a2c20, 0x2c2018,
  ],
};

/** Apartment plant tints — natural greens, similar to office but warmer. */
const APARTMENT_PLANT_TINTS: readonly number[] = [
  0xffffff,
  0xc0e0a8, // bright spring
  0xb8d0b8, // sage
  0xe0d8a0, // dried
  0xc0c8b0, // cool olive
];

/** Apartment window tints — residential warm light vs cool morning. */
const APARTMENT_WINDOW_TINTS: readonly number[] = [
  0xffffff,
  0xfff0d8, // golden hour
  0xe8e0f0, // morning blue
  0xf8e8d0, // dusk
];

/**
 * Service family: lobbies, reception, security, housekeeping. Cool neutral
 * palette — feels institutional but not sterile. Slightly cooler greys
 * than office to differentiate at a glance.
 */
const SERVICE_SHELL: ShellPalette = {
  walls: [
    0x404448, // slate
    0x484a50, // pale steel
    0x42464a, // pewter
    0x4a4c50, // warm grey
    0x383c40, // charcoal
  ],
  floors: [
    0x202428, // dark slate
    0x1c2024, // near-black
    0x242830, // navy-grey
    0x282c30, // gunmetal
  ],
  floorAccent: [
    0x88a0c0, // cool blue (lobby light)
    0xa0b8d0, // pale cyan
    0xc8b88a, // brass (warm lobby)
    0x9aa8b8, // silver
  ],
  wainscot: [
    0x6a7080, 0x707888, 0x60687a, 0x788090,
  ],
};

/** Service-area plant tints — sparse range, feels deliberate. */
const SERVICE_PLANT_TINTS: readonly number[] = [
  0xffffff,
  0xc0d8c8, // muted sage
  0xb8c8b8, // institutional green
];

/**
 * Cafe family shell — third-wave coffee shop palette: warm earth-tone walls
 * (terracotta/cinnamon), polished medium-wood floor with cream specular,
 * brass-toned wainscot. Reads as inviting and warm, distinct from the
 * darker boutique-shop palette (which is charcoal+cream).
 */
const CAFE_SHELL: ShellPalette = {
  walls: [
    0x4a3a2c, // warm cinnamon
    0x4e3a2a, // terracotta
    0x52402e, // burnt sienna
    0x483428, // chocolate
    0x504030, // chestnut warm
    0x4c3a2e, // cocoa
  ],
  floors: [
    0x3a2818, // medium walnut plank
    0x402c1a, // honey oak
    0x382616, // dark walnut
    0x442e1c, // chestnut floor
  ],
  floorAccent: [
    0xd8b888, // cream sheen
    0xe8c890, // pale gold
    0xc8a878, // warm wheat
    0xd0b080, // honey highlight
  ],
  wainscot: [
    0x886040, 0x906848, 0x806038, 0x986840,
  ],
};

/**
 * Coworking family shell — modern open-plan workspace palette: light
 * birch/ash walls (lighter than office's warm-greys), pale honey wood
 * floor, soft warm accents. Reads as "creative" vs office's "corporate".
 */
const COWORKING_SHELL: ShellPalette = {
  walls: [
    0x6c685c, // pale birch
    0x726e60, // soft ash
    0x66625a, // warm grey-beige
    0x747066, // light taupe
    0x686458, // dove-warm
    0x70685a, // sandstone
  ],
  floors: [
    0x4a3a26, // honey oak
    0x523e26, // walnut light
    0x44321e, // amber
    0x4e3a22, // chestnut
  ],
  floorAccent: [
    0xd8b886, // pale wheat
    0xc8a878, // honey highlight
    0xe0c098, // cream sheen
    0xc0a878, // muted gold
  ],
  wainscot: [
    0x988060, 0xa08868, 0x907858, 0x988868,
  ],
};

/**
 * Data-center family shell — industrial server-room palette: very dark
 * steel walls (almost black with cool tint), near-black raised floor,
 * cyan/cool LED accents. Stark and technical to differentiate immediately
 * from any other commercial room.
 */
const DATA_CENTER_SHELL: ShellPalette = {
  walls: [
    0x1c2028, // gunmetal
    0x202430, // dark steel-blue
    0x181c24, // near-black with blue tint
    0x222630, // graphite
    0x1a1e26, // ink
  ],
  floors: [
    0x0c0e14, // raised-floor black
    0x101218, // almost-black
    0x141820, // dark navy-grey
    0x0e1018, // jet
  ],
  floorAccent: [
    0x40c0e0, // electric cyan (LED reflection)
    0x60a8c8, // cool blue
    0x80b0c8, // muted steel-blue
    0x508098, // dim teal
  ],
  wainscot: [
    0x404858, 0x485060, 0x384050, 0x506068,
  ],
};

/**
 * Library family shell — traditional study palette: deep warm wood walls,
 * dark hardwood floor, brass-and-green-shade accents. Cozy + scholarly.
 * Distinctly warmer than apartment (more saturated) and darker than cafe.
 */
const LIBRARY_SHELL: ShellPalette = {
  walls: [
    0x3a2c1e, // deep walnut
    0x3e2e20, // chestnut wood
    0x342618, // dark mahogany
    0x402e1e, // burnt umber
    0x382816, // espresso wood
    0x3c2a1c, // chocolate wood
  ],
  floors: [
    0x281a0e, // dark hardwood
    0x2c1c10, // espresso plank
    0x241608, // ebony
    0x301e10, // dark cherry
  ],
  floorAccent: [
    0x6ab098, // green banker-lamp glow
    0xb89058, // brass polish
    0x88a878, // muted lamp green
    0xa88860, // copper highlight
  ],
  wainscot: [
    0x584030, 0x644834, 0x4c3828, 0x6a4c38,
  ],
};

/**
 * Clinic family shell — clean medical palette: very pale clinical walls
 * (off-white with cool tint), light grey floor with mint specular
 * highlights. Reads as sterile and professional.
 */
const CLINIC_SHELL: ShellPalette = {
  walls: [
    0x8a8e94, // clinical pale grey
    0x8e9298, // off-white grey
    0x868a90, // pale steel
    0x90969a, // dove-cool
    0x888c92, // light pewter
  ],
  floors: [
    0x484c50, // medium grey clinical floor
    0x444a4e, // dark grey
    0x4c5054, // pale slate
    0x40454a, // graphite
  ],
  floorAccent: [
    0xb0e0d0, // mint sheen
    0xa8c8d8, // pale aqua
    0xc8d8d8, // cool cream
    0x90c0c0, // muted teal
  ],
  wainscot: [
    0x707880, 0x788088, 0x687078, 0x808890,
  ],
};

/**
 * Yoga studio family shell — wellness palette: warm cream/sand walls,
 * pale natural-bamboo floor with soft warm sheen. Calm and grounded,
 * like a Japanese-Scandinavian fusion studio.
 */
const YOGA_STUDIO_SHELL: ShellPalette = {
  walls: [
    0x6c604c, // warm sand
    0x70604a, // muted ochre
    0x685c48, // dusty cream
    0x726852, // pale taupe
    0x6e6450, // beige stone
  ],
  floors: [
    0x5a3e22, // light bamboo
    0x624026, // honey wood
    0x523a20, // pale walnut
    0x66422a, // amber bamboo
  ],
  floorAccent: [
    0xe0c8a0, // warm cream sheen
    0xc8b088, // honey highlight
    0xd8b888, // pale gold
    0xe8d0a8, // candlelight
  ],
  wainscot: [
    0x886848, 0x907048, 0x806038, 0x886040,
  ],
};

/**
 * Podcast studio family shell — recording-room palette: very dark walls
 * (acoustic-foam vibe), near-black floor, warm amber LED accents (the
 * ON-AIR sign + console meter glow). Distinctly broody and tech-y.
 */
const PODCAST_STUDIO_SHELL: ShellPalette = {
  walls: [
    0x1c1818, // deep charcoal
    0x201c1c, // near-black
    0x1a1616, // ink black
    0x241e1e, // dark espresso
    0x18151a, // void
  ],
  floors: [
    0x100c0c, // black studio floor
    0x14100e, // dark slate
    0x161210, // graphite
    0x0e0a0a, // jet
  ],
  floorAccent: [
    0xf8b060, // warm amber (ON-AIR glow)
    0xe8a050, // copper
    0x60c8a0, // mint LED (console meter)
    0xc88840, // burnt orange
  ],
  wainscot: [
    0x383034, 0x40383c, 0x302828, 0x483a3a,
  ],
};

/**
 * Art gallery family shell — minimalist white-cube palette: pure pale
 * gallery walls, light polished concrete floor, soft warm spotlight
 * halos as accent. Reads as "high-art institution".
 */
const ART_GALLERY_SHELL: ShellPalette = {
  walls: [
    0x9a948c, // pale gallery white-grey
    0xa098a0, // cool white-cube
    0x968c84, // bone
    0xa49c94, // mushroom-pale
    0x988e88, // dove
  ],
  floors: [
    0x504a44, // polished concrete
    0x4c4640, // dark concrete
    0x544c46, // pale concrete
    0x484236, // graphite floor
  ],
  floorAccent: [
    0xe8dac8, // warm spotlight halo
    0xf0e0d0, // cream sheen
    0xe0d0c0, // pale gold
    0xd8d0c0, // soft cream
  ],
  wainscot: [
    0x686060, 0x706864, 0x605a58, 0x787068,
  ],
};

/**
 * Rooftop garden family shell — outdoor sky palette: pale sky-blue walls
 * (the "wall" reads as the sky behind the rooftop), light terracotta-tile
 * floor, warm sunset accent. Bright and outdoorsy.
 */
const ROOFTOP_GARDEN_SHELL: ShellPalette = {
  walls: [
    0x4a6878, // dusk sky blue
    0x506e80, // pale dusk
    0x52768a, // muted azure
    0x456478, // deeper sky
    0x507888, // pale teal-sky
  ],
  floors: [
    0x4a3220, // terracotta paver
    0x523828, // brick
    0x442a18, // warm earth
    0x563824, // copper-brown
  ],
  floorAccent: [
    0xe8a868, // sunset glow
    0xf0b878, // golden hour
    0xd89860, // copper sheen
    0xe8b888, // peach light
  ],
  wainscot: [
    0x886848, 0x907040, 0x6c5038, 0x947848,
  ],
};

/**
 * Rooftop bar family shell — moody upscale evening palette: deep navy/
 * twilight walls (sky background), dark wood deck floor, warm amber
 * accent (Edison bulb / cocktail glow).
 */
const ROOFTOP_BAR_SHELL: ShellPalette = {
  walls: [
    0x182438, // deep twilight blue
    0x1c2840, // night sky
    0x162032, // ink-blue
    0x202c44, // dusk navy
    0x141c2c, // midnight
  ],
  floors: [
    0x2c1c10, // dark wood deck
    0x301e10, // espresso planks
    0x281a0e, // mahogany deck
    0x322014, // walnut planks
  ],
  floorAccent: [
    0xf8a850, // warm Edison amber
    0xe89040, // copper bulb
    0xf0b870, // golden glow
    0xc88040, // burnt orange light
  ],
  wainscot: [
    0x504030, 0x584834, 0x483828, 0x584434,
  ],
};

/**
 * Warehouse family shell — industrial concrete palette: bare concrete walls,
 * sealed concrete floor with subtle floor-marking yellow accent.
 */
const WAREHOUSE_SHELL: ShellPalette = {
  walls: [
    0x484440, // industrial concrete
    0x4c4844, // raw concrete
    0x504c48, // pale concrete
    0x44403c, // dark concrete
    0x504a44, // weathered grey
  ],
  floors: [
    0x383430, // sealed dark concrete
    0x3c3834, // graphite floor
    0x322e2a, // worn grey
    0x403c38, // pale concrete
  ],
  floorAccent: [
    0xf0c040, // safety yellow stripe
    0xc8b830, // muted yellow
    0xa8a8a0, // industrial silver
    0xe0a830, // amber paint marking
  ],
  wainscot: [
    0x686460, 0x70685c, 0x605c58, 0x807868,
  ],
};

/**
 * EV-charger family shell — modern electric-mobility palette: clean white
 * walls with a subtle eco-green tint, polished concrete floor, electric-
 * cyan accents (charge indicators, signage).
 */
const EV_CHARGER_SHELL: ShellPalette = {
  walls: [
    0x788478, // pale eco-green
    0x808c80, // sage stone
    0x747e74, // muted green-grey
    0x7c887c, // mint stone
    0x848c80, // pale olive
  ],
  floors: [
    0x404848, // polished concrete
    0x444c4c, // pale slate
    0x383e3e, // graphite
    0x484e4c, // pewter
  ],
  floorAccent: [
    0x40e0c0, // electric cyan
    0x60c8a0, // mint LED
    0x88e0c8, // pale aqua
    0x40c8b0, // teal LED
  ],
  wainscot: [
    0x68786c, 0x708070, 0x607060, 0x788878,
  ],
};

/**
 * Cinema family shell — dark theater palette: deep maroon-burgundy walls
 * (classic theater absorption), near-black floor, warm popcorn-amber
 * accent (concession spotlights / aisle lights).
 */
const CINEMA_SHELL: ShellPalette = {
  walls: [
    0x301014, // deep burgundy
    0x381418, // wine-red shadow
    0x281014, // dark maroon
    0x3c1820, // ruby
    0x321218, // crimson dusk
  ],
  floors: [
    0x100808, // theater black
    0x140c0c, // near-black with red tint
    0x181010, // dark crimson
    0x0c0808, // jet
  ],
  floorAccent: [
    0xf8a040, // warm popcorn amber
    0xe89030, // brass aisle light
    0xf8c060, // golden glow
    0xc88030, // copper
  ],
  wainscot: [
    0x582028, 0x682830, 0x501c20, 0x6c3034,
  ],
};

/**
 * Party-hall family shell — high-energy nightclub palette: deep purple-
 * black walls, near-black dance floor, vibrant magenta + cyan neon accents.
 */
const PARTY_HALL_SHELL: ShellPalette = {
  walls: [
    0x18102c, // deep purple-black
    0x1c1230, // ink violet
    0x140e28, // ultraviolet shadow
    0x201438, // dark plum
    0x180c2a, // night purple
  ],
  floors: [
    0x080610, // dance floor black
    0x0c0814, // near-black
    0x100a18, // ink black
    0x060410, // jet
  ],
  floorAccent: [
    0xf040b8, // vibrant magenta neon
    0x40c8f0, // electric cyan
    0xa040f8, // ultraviolet
    0xf060d0, // hot pink LED
  ],
  wainscot: [
    0x402858, 0x483068, 0x382048, 0x4c3870,
  ],
};

/**
 * Cathedral family shell — sacred-space palette: warm sandstone walls,
 * polished dark stone floor, brass+candlelight accent. Reads as grand
 * and reverent, distinct from other rooms.
 */
const CATHEDRAL_SHELL: ShellPalette = {
  walls: [
    // Richer majestic palette — deep aubergine/burgundy stone with stained-
    // glass-tinted variations. Old palette was warm sandstone (too plain
    // and tavern-like for an end-game sacred space).
    0x3c2a30, // deep burgundy stone
    0x322832, // aubergine vault
    0x40303a, // royal purple shadow
    0x4a3838, // wine-tinted limestone
    0x382a2e, // garnet-stone
  ],
  floors: [
    0x1a1014, // black marble polished
    0x201418, // deep wine marble
    0x161018, // obsidian
    0x241420, // royal-violet stone
  ],
  floorAccent: [
    0xffd060, // bright candlelight glow
    0xf8b030, // polished brass
    0xfee090, // pale gold halo
    0xe0a040, // amber spotlight
  ],
  wainscot: [
    // Gold-leaf tinted wainscot panels — adds royal trim along the walls.
    0xa07a40, 0xb88848, 0x886030, 0xc89860,
  ],
};

/**
 * Metro family shell — modern subway palette: clean charcoal-tile walls,
 * concrete platform floor, **safety-yellow stripe** accent (the platform
 * edge marking) plus subtle cyan station-light glow.
 */
const METRO_SHELL: ShellPalette = {
  walls: [
    0x3c4048, // charcoal subway tile
    0x40444c, // dark slate
    0x383c44, // graphite
    0x44484e, // pale charcoal
    0x383c40, // ink steel
  ],
  floors: [
    0x282c30, // concrete platform
    0x2c3034, // dark concrete
    0x303438, // pale concrete
    0x242830, // graphite floor
  ],
  floorAccent: [
    0xf0c040, // safety-yellow platform stripe
    0x60c8d8, // station-light cyan
    0xe8b830, // muted amber
    0x80b0c0, // pale cyan
  ],
  wainscot: [
    0x586068, 0x606870, 0x505860, 0x687078,
  ],
};

/**
 * Hotel family shell. Sits in the same `apartment/` asset folder as condo
 * but uses a warmer, more saturated palette to read as "hospitality" vs
 * "domestic". Slightly darker walls (cozy night-stay feel), warmer floors
 * with brass accents.
 */
const HOTEL_SHELL: ShellPalette = {
  walls: [
    0x40342a, // deep warm brown
    0x4a3a2c, // rich chestnut
    0x382c22, // espresso
    0x4c3c30, // cocoa
    0x42342a, // burnt umber
    0x483828, // dark caramel
  ],
  floors: [
    0x2a1a14, // dark mahogany
    0x301c10, // deep walnut
    0x281814, // ebony
    0x322014, // dark cherry
  ],
  floorAccent: [
    0xd8a060, // brass polish
    0xc8a070, // warm amber
    0xb88858, // copper
    0xc8a878, // honey
  ],
  wainscot: [
    0x6a4828, 0x705034, 0x6a4030, 0x80583a,
  ],
};

/**
 * Shop family shell — boutique storefront palette: dark charcoal frame
 * walls (the storefront's structural lacquered surround), light polished
 * cream floor (gallery-like), warm gold/wood accents on the floor sheen.
 * Inspired by upscale ground-floor boutiques like the user's TREND & CO.
 * reference: dark frame around bright cream interior with wood accents.
 */
const SHOP_SHELL: ShellPalette = {
  walls: [
    0x1c1814, // deep charcoal-brown (storefront frame)
    0x201a16, // espresso black
    0x18140f, // near-black with warm tint
    0x241c16, // dark coffee
    0x1c1a16, // warm graphite
  ],
  floors: [
    0x584a3a, // warm beige tile (much lighter than other rooms)
    0x6a5a44, // pale honey
    0x504434, // sand
    0x604c38, // wheat
  ],
  floorAccent: [
    0xe8d8b8, // bright cream sheen (polished marble)
    0xf0e0c0, // ivory
    0xd8c8a0, // pale gold
    0xe0d0a8, // soft wheat highlight
  ],
  wainscot: [
    0xa08858, 0xb09060, 0x988050, 0xa89868,
  ],
};

/**
 * Gym family shell. Cool, slightly industrial — dark grey walls, near-black
 * rubber-floor look with neon-cyan accents (modern wellness gym feel).
 */
const GYM_SHELL: ShellPalette = {
  walls: [
    0x2c3038, // charcoal
    0x303440, // slate blue
    0x282c34, // gunmetal
    0x343844, // dark slate
    0x2a2e36, // ink
  ],
  floors: [
    0x18181c, // rubber black
    0x1c1c20, // near-black
    0x202024, // dark graphite
    0x18181a, // pure dark
  ],
  floorAccent: [
    0x40c0d0, // neon cyan
    0x60d8a8, // mint
    0x808890, // brushed steel
    0x50b0c8, // electric teal
  ],
  wainscot: [
    0x484c58, 0x505460, 0x404450, 0x586068,
  ],
};

// ═══════════════════════════════════════════════════════════════════════════
// UNTERGRUND-FAMILIEN — Shell-Paletten für die 7 Tiefgeschoss-Räume.
// Gemeinsamer Fokus: warme, leicht entsättigte Töne mit erkennbarem
// Sodium-/Glühlampen-Charakter (kein Tageslicht). Bewusst etwas dunkler
// als oberirdische Familien — der Untergrund-Glow + Inneninhalte heben
// sich dann scharf ab.
// ═══════════════════════════════════════════════════════════════════════════

const SPEAKEASY_SHELL: ShellPalette = {
  walls: [
    0x3a1a18, // tiefes oxblood
    0x2a1014, // wein-rot
    0x42201a, // brick / dunkles Mahagoni
    0x361418, // schwarz-kirsche
    0x4a2418, // sienna
    0x301a1c, // burgund-violett
    0x381c14, // dunkles Kastanie
  ],
  floors: [
    0x1a0c08, // espresso
    0x14080a, // black cherry
    0x20100c, // dunkles Walnuss
    0x180a08, // schwarz
  ],
  floorAccent: [
    0xc89058, // bernstein
    0xb87848, // kupfer
    0xc88a3a, // rotgold
    0xd8a060, // honig
  ],
  wainscot: [
    0xc88a3a, 0xa86a28, 0xc89058, 0x8a5828, 0xb88040,
  ],
};

const WINE_CELLAR_SHELL: ShellPalette = {
  walls: [
    0x2c1e16, // dunkles Stein
    0x322218, // warmer Sandstein
    0x281a14, // tiefer Schiefer
    0x3a281c, // gewölbe-braun
    0x2a1c14, // burgund-stein
    0x342418, // gebrannter Lehm
  ],
  floors: [
    0x180e08, // kerker-schwarz
    0x1c1208, // dunkler Stein
    0x14100a, // grube
    0x20140c, // erdig
  ],
  floorAccent: [
    0xa07040, 0xb88050, 0x886040, 0xa86848,
  ],
  wainscot: [
    0x584030, 0x6a4838, 0x4a3024, 0x5a3c2a,
  ],
};

const BOILER_ROOM_SHELL: ShellPalette = {
  walls: [
    0x2a1c14, // verrußtes Backstein
    0x301f18, // sandsteinrot
    0x261812, // ziegel-dunkel
    0x352218, // industriell-braun
    0x281a16, // ofenraum-warm
  ],
  floors: [
    0x141008, // verrußter Beton
    0x18120c, // schmutziger Beton
    0x100c08, // schwarz
    0x1a140e, // ölglanz
  ],
  floorAccent: [
    0xff8a3a, // glut
    0xc86838, // rost
    0xa85028, // brauner glow
    0xd87830, // ofenglow
  ],
  wainscot: [
    0x4a3624, 0x5a3a26, 0x42301c, 0x6a4a30,
  ],
};

const WORKSHOP_SHELL: ShellPalette = {
  walls: [
    0x3a2a1a, // werkstatt-holzbraun
    0x322418, // gealtertes holz
    0x423018, // pegboard-braun
    0x36281a, // kiefer-dunkel
    0x4a3220, // tabak
  ],
  floors: [
    0x1c140c, // werkstatt-beton
    0x201810, // sägespäne-braun
    0x18120a, // schmutz
    0x251a10, // braun-grau
  ],
  floorAccent: [
    0xc8a050, // gelbe sicherheitsmarkierung
    0xa88030, // rost-orange
    0xb89858, // sägespäne-gelb
    0xa86c30, // werkstatt-gold
  ],
  wainscot: [
    0x6a4828, 0x5a3820, 0x7a5a30, 0x584028,
  ],
};

const LAUNDRY_SHELL: ShellPalette = {
  walls: [
    0x3a4858, // fliesen-graublau
    0x32404e, // tiefes industrie-blau
    0x404a58, // hellgrau-blau
    0x384452, // Petroleum
    0x303c48, // navy stone
  ],
  floors: [
    0x18202a, // dunkler kachelboden
    0x1c2430, // marine
    0x202832, // tiefes blau-grau
    0x14181f, // schwarz
  ],
  floorAccent: [
    0xa8d8e0, // wasser-glanz
    0xc8e8f0, // weiß-blau
    0x88c0d0, // hellblau
    0xa0d0d8, // mint
  ],
  wainscot: [
    0x9aaab8, 0xa8b8c4, 0x88a0a8, 0x98aab0,
  ],
};

const PARKING_SHELL: ShellPalette = {
  walls: [
    0x3a3024, // beton-warm
    0x302a20, // tiefer beton
    0x453a28, // sodium-getöntes beton
    0x3c3026, // rauher beton
    0x342a1e, // schmutz-grau
  ],
  floors: [
    0x140e08, // asphalt-dunkel
    0x180f0a, // tiefer asphalt
    0x1c130c, // ölfleck
    0x100c08, // schwarz
  ],
  floorAccent: [
    0xf5c451, // gelbe stellplatzlinie
    0xd8a83a, // gold
    0xb88830, // tiefes gold
    0xe8b042, // hell-gelb
  ],
  wainscot: [
    0x6a5840, 0x5a4838, 0x705a3a, 0x584430,
  ],
};

const STORAGE_SHELL: ShellPalette = {
  walls: [
    0x382a1c, // warm-dunkles braun
    0x2e2218, // tiefes braun
    0x402c1a, // tabak
    0x342416, // schokolade
    0x3a2a1a, // holz-dunkel
  ],
  floors: [
    0x1a1208, // tief-braun
    0x1e160c, // schmutz
    0x141008, // schwarz
    0x22180e, // ocker-dunkel
  ],
  floorAccent: [
    0xc89058, // bernstein
    0xb88040, // gold-bronze
    0xa87830, // honig
    0xd8a060, // sahne
  ],
  wainscot: [
    0x6a4828, 0x5a3a20, 0x7a5a30, 0x584028,
  ],
};

/**
 * Per-kind layer recipe. New room kinds register here.
 *
 * Heuristics:
 *  - The wall and floor are required. Without them, `canRender()` returns
 *    false and the kind falls through to the vector renderer.
 *  - Hero furniture is preferred but optional — a room with just a wall +
 *    floor + window strip still looks like a room.
 *  - For multi-floor rooms (cinema, party-hall) the wall tiles vertically
 *    too via the wall-tile placement.
 */
const ROOM_SPRITE_SPECS: Partial<Record<RoomKind, RoomSpriteSpec>> = {
  // Office uses 3 PixelLab assets (window_strip, desk_cluster, plant) on
  // top of a programmatic wall+floor painted by `drawShell()`. The wall
  // and floor are not sprite-based because PixelLab's create_map_object
  // strips solid-fill backgrounds during transparency removal — so we
  // paint them ourselves for full control of color/lighting.
  office: {
    family: "office",
    shell: OFFICE_SHELL,
    layers: [
      {
        layer: "back",
        role: "window_strip",
        placement: { kind: "back-scaled", topInset: 3, height: 12 },
        alpha: 0.92,
        tintPalette: OFFICE_WINDOW_TINTS,
      },
      {
        layer: "hero",
        // Two-way alternation: typical workspace (desks) vs meeting room.
        // A column of offices in a tower shows mixed working modes per floor.
        role: "desk_cluster",
        pickFrom: ["desk_cluster", "meeting_room"],
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.62 },
        jitter: { x: 4 },
      },
      {
        layer: "fg",
        role: "plant",
        // Right corner. Width reduced to ~18% with maxHeightFrac cap so the
        // tall plant aspect ratio doesn't blow up vertically.
        placement: {
          kind: "fg-corner",
          corner: "right",
          bottomInset: 1,
          widthFrac: 0.18,
          maxHeightFrac: 0.85,
        },
        presence: 0.5,
        tintPalette: PLANT_GREENS,
        jitter: { x: 1 },
      },
      {
        layer: "fg2",
        role: "water_cooler",
        placement: {
          kind: "fg-corner",
          corner: "left",
          bottomInset: 1,
          widthFrac: 0.13,
          maxHeightFrac: 0.85,
        },
        presence: 0.4,
      },
    ],
  },

  // 3-cell-wide dining room. Bar sits at the back-left against the wall;
  // tables fill the floor in front of it. Pendant lamps hang along the top
  // ceiling band. Tables intentionally smaller (0.4 maxHeightFrac, was 0.55)
  // — the bistro group was dominating the silhouette and clashing stylistically
  // with the rest of the room.
  // Z-order: bar_counter is on the BACK layer so the front-facing tables
  // render on top of it (bar visually behind tables, like a real bistro
  // where you walk past the bar to reach a table).
  restaurant: {
    family: "restaurant",
    shell: RESTAURANT_SHELL,
    layers: [
      {
        // Vertical garden / living wall as full-room wallpaper. Sits behind
        // everything so bar/lamps/tables stay visually dominant. Lower alpha
        // keeps the room palette warm — the garden adds biophilic texture
        // without competing with the bistro furniture.
        layer: "wall",
        role: "vertical_garden",
        placement: { kind: "wall-tile" },
        // 0.3 alpha keeps the biophilic feel without drowning out the
        // bistro furniture. At higher alpha the green dominates and bar
        // / tables / lamps stop reading.
        alpha: 0.3,
      },
      {
        layer: "back",
        role: "pendant_lamps",
        // Aspect-preserved + tiled — the source PNG is a single pendant.
        // Height bumped from 5→7 with the higher-res regen so each lamp has
        // visible detail (cord + shade + warm rim glow) instead of reading
        // as a blurred dot. Even-distributed maxCount:4 prevents the band
        // from packing 6+ lamps shoulder-to-shoulder.
        placement: { kind: "back-aspect-preserved", topInset: 1, height: 7, repeat: true, maxCount: 4 },
        alpha: 0.95,
        tintPalette: RESTAURANT_PENDANT_TINTS,
      },
      {
        layer: "hero",
        role: "table_group",
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.4 },
        jitter: { x: 4 },
      },
      {
        // Chalkboard daily-menu mounted on the right wall, raised toward
        // the upper portion. Bistro signature piece.
        layer: "fg",
        role: "chalkboard_menu",
        placement: {
          kind: "fg-corner",
          corner: "right",
          bottomInset: 9,
          widthFrac: 0.14,
          maxHeightFrac: 0.4,
        },
        presence: 0.7,
      },
      {
        // Bar moved off `back` (where it was clobbered by pendant_lamps —
        // mountLayer wipes the layer container per call, so the second back
        // spec destroyed the first). fg2 is otherwise unused for restaurant
        // and lets the bar render at the floor as intended.
        layer: "fg2",
        role: "bar_counter",
        placement: { kind: "fg-corner", corner: "left", bottomInset: 1, widthFrac: 0.3, maxHeightFrac: 0.55 },
        presence: 1,
        jitter: { x: 1 },
      },
    ],
  },

  // 2-cell residential unit. Sofa/lamp hero, residential window with
  // curtains in back, optional plant in a corner.
  condo: {
    family: "apartment",
    shell: APARTMENT_SHELL,
    layers: [
      {
        // Back wall alternates between a window strip ("outward-facing"
        // unit) and framed art ("interior" unit) per condo seed. Adds
        // strong vertical-stack diversity without extra asset cost beyond
        // the one new framed_art asset.
        layer: "back",
        role: "window_strip",
        pickFrom: ["window_strip", "framed_art"],
        placement: { kind: "back-scaled", topInset: 3, height: 13 },
        alpha: 0.92,
        tintPalette: APARTMENT_WINDOW_TINTS,
      },
      // Two-zone layout: every condo has a kitchen on the left + a living
      // OR sleeping zone on the right. Simple disjoint role lists guarantee
      // no duplicates (kitchen+kitchen, sofa+sofa, etc. are impossible by
      // construction). Mirrors a real studio apartment: kitchen on one
      // wall, bed/couch on the other.
      {
        layer: "hero",
        // Left zone: kitchen always. Every condo has one.
        role: "kitchen_block",
        placement: {
          kind: "hero-zone",
          xFrac: 0.27,
          bottomInset: 1,
          maxWidthFrac: 0.46,
          maxHeightFrac: 0.55,
        },
        jitter: { x: 1 },
      },
      {
        layer: "hero2",
        // Right zone: alternates between sofa (living-mode condo) and bed
        // (bedroom-mode condo) per seed. ~50/50 across a vertical stack.
        role: "sofa_living",
        pickFrom: ["sofa_living", "bed_unit"],
        placement: {
          kind: "hero-zone",
          xFrac: 0.73,
          bottomInset: 1,
          maxWidthFrac: 0.46,
          maxHeightFrac: 0.55,
        },
        jitter: { x: 1 },
      },
      {
        layer: "fg",
        role: "plant",
        placement: {
          kind: "fg-corner",
          corner: "either",
          bottomInset: 1,
          widthFrac: 0.14,
          maxHeightFrac: 0.7,
        },
        presence: 0.5,
        tintPalette: APARTMENT_PLANT_TINTS,
        jitter: { x: 1 },
      },
    ],
  },

  // 1-cell ground-floor entry. Reception desk hero, framed wall art back,
  // optional plant accent. The earlier `seating_bench` back layer was
  // removed — back-scaled stretched it across the 32px-wide single cell
  // and the result read as "weird flat table behind the desk". The new
  // `lobby_art` is a small portrait panel mounted high on the wall, which
  // doesn't compete with the hero silhouette.
  lobby: {
    family: "service",
    shell: SERVICE_SHELL,
    layers: [
      {
        layer: "back",
        role: "lobby_art",
        // back-aspect-preserved with repeat:false centers a single panel
        // at its native aspect — no horizontal smearing.
        placement: { kind: "back-aspect-preserved", topInset: 2, height: 10, repeat: false },
        alpha: 0.95,
        presence: 0.7,
      },
      {
        layer: "hero",
        // Two upscale lobby hero variants: concierge_desk (reception mode)
        // vs armchair_pair (lounge-seating mode). Both are boutique-hotel
        // aesthetic with marble + brass. Replaced the original lobby_desk
        // (didn't read well visually).
        role: "concierge_desk",
        pickFrom: ["concierge_desk", "armchair_pair"],
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.7 },
        jitter: { x: 2 },
        presence: 0.85,
      },
      {
        layer: "fg",
        role: "lobby_plant",
        placement: {
          kind: "fg-corner",
          corner: "either",
          bottomInset: 1,
          widthFrac: 0.22,
          maxHeightFrac: 0.9,
        },
        presence: 0.6,
        tintPalette: SERVICE_PLANT_TINTS,
      },
    ],
  },

  // Hotel shares the `apartment` asset folder (window_strip + bed_unit) but
  // uses the warmer HOTEL_SHELL palette and replaces the optional plant
  // accent with a hotel-specific luggage_cart. Bed is forced (no sofa
  // alternation) — hotel rooms are sleeping rooms by definition.
  hotel: {
    family: "apartment",
    shell: HOTEL_SHELL,
    layers: [
      {
        layer: "back",
        role: "window_strip",
        placement: { kind: "back-scaled", topInset: 3, height: 13 },
        alpha: 0.92,
        tintPalette: APARTMENT_WINDOW_TINTS,
      },
      {
        layer: "hero",
        role: "bed_unit",
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.6 },
        jitter: { x: 2 },
      },
      {
        layer: "fg",
        role: "luggage_cart",
        placement: {
          kind: "fg-corner",
          corner: "either",
          bottomInset: 1,
          widthFrac: 0.16,
          maxHeightFrac: 0.7,
        },
        // Half of hotel rooms have a luggage cart waiting — feels like an
        // active hotel without making every room look identical.
        presence: 0.5,
        jitter: { x: 1 },
      },
    ],
  },

  // 2-cell retail unit, modeled after a real boutique storefront: shelving
  // covers the full back wall, the checkout counter is the central hero in
  // front of those shelves, and an optional plant accents a corner.
  // Architectural change vs iteration 1 (where shelf_wall was the hero):
  // this matches how players actually experience a shop — first-floor
  // storefronts read as one continuous bay, not isolated pieces of furniture.
  shop: {
    family: "shop",
    shell: SHOP_SHELL,
    layers: [
      {
        // Shelf array spans the full back wall. Scaled to the inner box
        // height so a 2-cell shop reads as one continuous shelving bay.
        // (Briefly tried back-aspect-preserved repeat:false 2026-04-30 to
        // avoid horizontal squish — but the empty wainscot left/right of
        // the centered shelf made shops look hollow. Original back-scaled
        // gives full horizontal+vertical coverage which reads as a real
        // store; the slight distortion is acceptable.)
        layer: "back",
        role: "shelf_wall",
        placement: { kind: "back-scaled", topInset: 2, height: 26 },
        alpha: 0.95,
      },
      {
        // Two shop layouts: cash-counter (transaction-focused) vs clothing
        // rack display (showroom-focused). Picked per shop seed for variety
        // across multiple shops in a tower.
        layer: "hero",
        role: "checkout_counter",
        pickFrom: ["checkout_counter", "clothing_rack"],
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.5 },
        jitter: { x: 2 },
      },
      {
        // Tall plant in either corner — like the boutique reference, plants
        // accent the bay seams.
        layer: "fg",
        role: "plant",
        placement: {
          kind: "fg-corner",
          corner: "either",
          bottomInset: 1,
          widthFrac: 0.16,
          maxHeightFrac: 0.85,
        },
        presence: 0.6,
      },
    ],
  },

  // 2-cell wellness room. Mirror band on back wall, treadmill row hero,
  // optional weight rack in a corner.
  gym: {
    family: "gym",
    shell: GYM_SHELL,
    layers: [
      {
        layer: "back",
        role: "mirror_wall",
        placement: { kind: "back-scaled", topInset: 3, height: 12 },
        alpha: 0.88,
      },
      {
        layer: "hero",
        role: "treadmill_row",
        // pickFrom rotates per-instance through the cardio-machine variants:
        // treadmill / exercise bike / rowing machine. All three are single
        // side-profile assets in the same orthographic style, so the hero
        // silhouette varies meaningfully across rooms while staying coherent.
        // maxWidthFrac caps the wide treadmill/rower so they don't fill the
        // entire 3-cell room — leaves visual breathing room and keeps the
        // weight/dumbbell corner accents readable.
        pickFrom: ["treadmill_row", "exercise_bike", "rowing_machine"],
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.7, maxWidthFrac: 0.55 },
        jitter: { x: 3 },
      },
      {
        layer: "fg",
        role: "weight_machine",
        // Fixed left-corner so it doesn't compete for canvas with the
        // dumbbell rack on the right (fg2). presence 0.7 still varies.
        placement: {
          kind: "fg-corner",
          corner: "left",
          bottomInset: 1,
          widthFrac: 0.28,
          maxHeightFrac: 0.85,
        },
        presence: 0.7,
        jitter: { x: 1 },
      },
      {
        layer: "fg2",
        role: "dumbbell_rack",
        // Fixed right-corner counterpart to weight_machine. Independent
        // presence so each variant can show: both / weight only / dumbbell
        // only / neither — yields 4 distinct foreground compositions on
        // top of the 3 hero variants.
        placement: {
          kind: "fg-corner",
          corner: "right",
          bottomInset: 1,
          widthFrac: 0.18,
          maxHeightFrac: 0.78,
        },
        presence: 0.7,
        jitter: { x: 1 },
      },
    ],
  },

  // 1-cell vertical transport. Sprite renders the static shaft frame
  // (rails + cable + counterweight + pulley); the moving cab is drawn on
  // top of `roomSprites` by `person-sim.ts` into the `elevators` Graphics
  // layer, so the sprite layer must NOT include a cab — only the shaft.
  "elevator-shaft": {
    family: "service",
    shell: SERVICE_SHELL,
    layers: [
      {
        layer: "back",
        role: "elevator_shaft",
        // Fill the full inner area (no top inset beyond the iso edge).
        placement: { kind: "back-scaled", topInset: 0, height: 30 },
        alpha: 0.95,
      },
    ],
  },

  // 1-cell vertical transport. Static asset, no moving parts overlaid.
  stairs: {
    family: "service",
    shell: SERVICE_SHELL,
    layers: [
      {
        layer: "hero",
        role: "stairs",
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.95 },
      },
    ],
  },

  // 2-cell third-wave coffee shop. Espresso bar is the central hero, a
  // wall-mounted chalkboard menu band sits in the back, optional bistro
  // table accent in a corner.
  cafe: {
    family: "cafe",
    shell: CAFE_SHELL,
    layers: [
      {
        layer: "back",
        role: "wall_menu",
        placement: { kind: "back-scaled", topInset: 2, height: 10 },
        alpha: 0.95,
      },
      {
        layer: "hero",
        // Two cafe layouts: barista bar (worker side) vs customer counter
        // seating (patron side) — alternates per cafe seed.
        role: "espresso_bar",
        pickFrom: ["espresso_bar", "barista_counter_seating"],
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.55 },
        jitter: { x: 3 },
      },
      {
        layer: "fg",
        role: "cafe_table_pair",
        placement: {
          kind: "fg-corner",
          corner: "either",
          bottomInset: 1,
          widthFrac: 0.28,
          maxHeightFrac: 0.6,
        },
        presence: 0.55,
        jitter: { x: 1 },
      },
    ],
  },

  // 3-cell modern open-plan workspace. Hero is the shared workbench. Phone
  // booth pod (regenerated 2026-04-30 as flat front-elevation) takes the
  // left corner. Lounge nook (regenerated 2026-04-30: armchair + side-table
  // + brass floor lamp + plant in flat profile) sits in the right corner.
  // Collab whiteboard with sticky notes tiles across the back wall to fight
  // emptiness — uses back-aspect-preserved so it never stretches.
  coworking: {
    family: "coworking",
    shell: COWORKING_SHELL,
    layers: [
      {
        layer: "back",
        role: "wall_collab",
        placement: { kind: "back-aspect-preserved", topInset: 2, height: 7, repeat: true, gap: 5 },
        alpha: 0.92,
      },
      {
        layer: "hero",
        role: "shared_bench",
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.47 },
        jitter: { x: 4 },
      },
      {
        layer: "fg",
        role: "phone_booth",
        placement: {
          kind: "fg-corner",
          corner: "left",
          bottomInset: 1,
          widthFrac: 0.18,
          maxHeightFrac: 0.85,
        },
        presence: 0.7,
        jitter: { x: 1 },
      },
      {
        layer: "fg2",
        role: "lounge_seating",
        placement: {
          kind: "fg-corner",
          corner: "right",
          bottomInset: 1,
          widthFrac: 0.36,
          maxHeightFrac: 0.5,
        },
        presence: 0.8,
        jitter: { x: 1 },
      },
    ],
  },

  // 2-cell server room. Hero alternates between server-rack rows and a
  // mainframe operator console. Cable tray runs as a back band overhead.
  // Cooling unit accents a corner.
  "data-center": {
    family: "data-center",
    shell: DATA_CENTER_SHELL,
    layers: [
      {
        layer: "back",
        role: "cable_tray",
        placement: { kind: "back-scaled", topInset: 1, height: 6 },
        alpha: 0.95,
      },
      {
        layer: "hero",
        role: "server_racks",
        // No maxWidthFrac — the data-center hero deliberately fills the
        // 1-cell room horizontally + vertically. The "wall of servers"
        // density is the room's defining visual signature; cropping it
        // leaves the room reading as empty.
        pickFrom: ["server_racks", "mainframe_console"],
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.7 },
        jitter: { x: 3 },
      },
      {
        layer: "fg",
        role: "cooling_unit",
        placement: {
          kind: "fg-corner",
          corner: "either",
          bottomInset: 1,
          widthFrac: 0.16,
          maxHeightFrac: 0.85,
        },
        presence: 0.5,
      },
    ],
  },

  // 3-cell quiet study room. Hero alternates between an open reading table
  // and a row of partitioned study carrels. Bookshelf wall fills the back,
  // wingback armchair anchors the right corner, antique globe stand the left.
  // All hero/fg sprites regenerated 2026-04-30 as flat front-elevations
  // (originals had 3/4 perspective on chairs and side-tables).
  library: {
    family: "library",
    shell: LIBRARY_SHELL,
    layers: [
      {
        layer: "back",
        role: "bookshelf_wall",
        placement: { kind: "back-scaled", topInset: 2, height: 18 },
        alpha: 0.95,
      },
      {
        layer: "hero",
        role: "reading_table",
        pickFrom: ["reading_table", "study_carrels"],
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.55 },
        jitter: { x: 3 },
      },
      {
        layer: "fg",
        role: "armchair",
        placement: {
          kind: "fg-corner",
          corner: "right",
          bottomInset: 1,
          widthFrac: 0.24,
          maxHeightFrac: 0.7,
        },
        presence: 0.65,
        jitter: { x: 1 },
      },
      {
        layer: "fg2",
        role: "library_globe",
        placement: {
          kind: "fg-corner",
          corner: "left",
          bottomInset: 1,
          widthFrac: 0.12,
          maxHeightFrac: 0.55,
        },
        presence: 0.55,
        jitter: { x: 1 },
      },
    ],
  },

  // 2-cell medical exam room. Hero alternates between general examination
  // bed and dental chair (different specialty). Glass-front medical
  // cabinets tile across the back wall, IV stand / xray viewer accents
  // anchor the two corners.
  clinic: {
    family: "clinic",
    shell: CLINIC_SHELL,
    layers: [
      {
        layer: "back",
        role: "medical_cabinet",
        // Two cabinets flanking the back wall (left & right thirds). Earlier
        // unbounded tile produced 5-6 cabinets which read as a pharmacy
        // shelf, not a clinic. maxCount:2 with even-distribution mode
        // anchors them at 1/3 and 2/3 of the wall instead.
        placement: { kind: "back-aspect-preserved", topInset: 2, height: 14, repeat: true, maxCount: 2 },
        alpha: 0.93,
      },
      {
        layer: "hero",
        role: "examination_bed",
        pickFrom: ["examination_bed", "dental_chair"],
        // Shrunk from 0.55 — assets felt oversized vs. room footprint.
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.45 },
        jitter: { x: 3 },
      },
      {
        layer: "fg",
        role: "iv_stand",
        placement: {
          kind: "fg-corner",
          corner: "right",
          bottomInset: 1,
          widthFrac: 0.13,
          // Shrunk from 0.85 — IV stand was towering over the exam bed.
          maxHeightFrac: 0.65,
        },
        presence: 0.65,
      },
      {
        layer: "fg2",
        role: "xray_viewer",
        placement: {
          kind: "fg-corner",
          corner: "left",
          // Wall-mounted, anchored to the upper portion of the wall.
          bottomInset: 8,
          widthFrac: 0.14,
          maxHeightFrac: 0.45,
        },
        presence: 0.6,
      },
    ],
  },

  // 3-cell wellness studio. Shoji-screen back wall, hero alternates between
  // a row of flat yoga mats (active practice mode) and a meditation altar
  // (contemplative mode). Bamboo-plant fg2 anchors the opposite corner from
  // the yoga-props block — gives the room two independent corners and
  // breaks the "minimalist but empty" feel of the prior single-fg layout.
  "yoga-studio": {
    family: "yoga-studio",
    shell: YOGA_STUDIO_SHELL,
    layers: [
      {
        layer: "back",
        role: "shoji_wall",
        placement: { kind: "back-scaled", topInset: 2, height: 18 },
        alpha: 0.95,
      },
      {
        layer: "hero",
        role: "yoga_mats",
        pickFrom: ["yoga_mats", "meditation_altar"],
        // Bumped from 0.5 — hero feels small against the wide 3-cell room.
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.6 },
        jitter: { x: 3 },
      },
      {
        layer: "fg",
        role: "yoga_props",
        placement: {
          kind: "fg-corner",
          corner: "right",
          bottomInset: 1,
          widthFrac: 0.18,
          maxHeightFrac: 0.4,
        },
        presence: 0.7,
      },
      {
        layer: "fg2",
        role: "bamboo_plant",
        placement: {
          kind: "fg-corner",
          corner: "left",
          bottomInset: 1,
          widthFrac: 0.10,
          maxHeightFrac: 0.7,
        },
        presence: 0.6,
      },
    ],
  },

  // 2-cell recording studio. Acoustic foam back wall always present (was
  // missing before — the void back was the main reason the room felt
  // empty). Hero alternates between mic setup (interview mode) and
  // mixing console (production mode). Guitar stand on right, illuminated
  // ON AIR sign on the left wall — instantly recognizable studio
  // iconography.
  "podcast-studio": {
    family: "podcast-studio",
    shell: PODCAST_STUDIO_SHELL,
    layers: [
      {
        layer: "back",
        role: "foam_wall",
        placement: { kind: "back-scaled", topInset: 2, height: 16 },
        alpha: 0.95,
      },
      {
        layer: "hero",
        role: "mic_setup",
        pickFrom: ["mic_setup", "mixing_console"],
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.6 },
        jitter: { x: 3 },
      },
      {
        layer: "fg",
        role: "guitar_stand",
        placement: {
          kind: "fg-corner",
          corner: "right",
          bottomInset: 1,
          widthFrac: 0.13,
          maxHeightFrac: 0.7,
        },
        presence: 0.65,
      },
      {
        layer: "fg2",
        role: "on_air_sign",
        placement: {
          kind: "fg-corner",
          corner: "left",
          // Wall-mounted, raised toward the ceiling like a real ON AIR sign.
          bottomInset: 9,
          widthFrac: 0.16,
          maxHeightFrac: 0.28,
        },
        presence: 0.7,
      },
    ],
  },

  // 3-cell white-cube gallery. Wall paintings (back band) are the always-
  // present defining element — single ornate painting tiled across the
  // wall. Hero alternates between sculpture pedestal (showcase mode) and
  // viewing bench (visitor-rest mode). Tall potted plant fg2 lifts the
  // opposite corner from the info plaque — gives the gallery a more
  // prunkvoll, lived-in feel.
  "art-gallery": {
    family: "art-gallery",
    shell: ART_GALLERY_SHELL,
    layers: [
      {
        layer: "back",
        role: "wall_paintings",
        // Curated wall: exactly 3 paintings evenly distributed across the
        // gallery wall, each tile picking a different artwork from the
        // wall_paintings variant pool (abstract / landscape / portrait /
        // color-field). Per-room variety comes from the tile-seed offset:
        // gallery #1 might show landscape+portrait+abstract, gallery #2
        // might show portrait+colorfield+landscape, etc.
        placement: { kind: "back-aspect-preserved", topInset: 3, height: 14, repeat: true, maxCount: 3, pickPerTile: true },
        alpha: 0.95,
      },
      {
        layer: "hero",
        role: "sculpture_pedestal",
        pickFrom: ["sculpture_pedestal", "viewing_bench"],
        // maxWidthFrac caps horizontal size so the wide viewing-bench asset
        // doesn't balloon to ~50% room width while still letting the
        // tall-narrow sculpture pedestal use its full height budget.
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.65, maxWidthFrac: 0.32 },
        jitter: { x: 3 },
      },
      {
        layer: "fg",
        role: "info_plaque",
        placement: {
          kind: "fg-corner",
          corner: "right",
          bottomInset: 1,
          // Bumped ~30% so the plaque actually reads as a gallery info card
          // rather than vanishing in the corner.
          widthFrac: 0.13,
          maxHeightFrac: 0.65,
        },
        presence: 0.7,
      },
      {
        layer: "fg2",
        role: "gallery_plant",
        placement: {
          kind: "fg-corner",
          corner: "left",
          bottomInset: 1,
          widthFrac: 0.12,
          maxHeightFrac: 0.7,
        },
        presence: 0.65,
      },
    ],
  },

  // 3-cell open-air rooftop garden. No back wall (the sky-blue shell is
  // the back). Hero alternates between a lush plant array and a glass
  // greenhouse module. The wide cross-section needs a lot more greenery —
  // we add a back-row plant cluster (tinted to vary), a left-corner plant
  // accent, and bump the teak bench to always-present so the room reads
  // as a real garden instead of a mostly-empty terrace.
  "rooftop-garden": {
    family: "rooftop-garden",
    shell: ROOFTOP_GARDEN_SHELL,
    layers: [
      {
        // Back row: hanging trellis arch with cascading wisteria + climbing
        // roses. Replaces the prior plant_array clone — was producing the
        // same silhouette in 3 layers ("everything looks like a bush").
        // Aspect-preserved so the wide trellis spans the back band cleanly.
        layer: "back",
        role: "hanging_garden",
        placement: { kind: "back-aspect-preserved", topInset: 1, height: 16, repeat: false },
        alpha: 0.92,
      },
      {
        layer: "hero",
        // Three hero modes: lush plant array (default), glass greenhouse,
        // colorful flower bed. Per-room variant from the seed gives a
        // mix of "wild garden / curated greenhouse / cottage flowerbed"
        // aesthetics across multiple rooftop-garden instances in the tower.
        role: "plant_array",
        pickFrom: ["plant_array", "greenhouse_panels", "flower_bed"],
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.7 },
        jitter: { x: 4 },
      },
      {
        layer: "fg",
        role: "plant_array",
        placement: {
          kind: "fg-corner",
          corner: "left",
          bottomInset: 1,
          widthFrac: 0.22,
          maxHeightFrac: 0.55,
        },
        presence: 0.7,
        tintPalette: [0xffffff, 0xb8d8a8, 0xcce0a8, 0xa8c898],
        jitter: { x: 1 },
      },
      {
        layer: "fg2",
        role: "teak_bench",
        placement: {
          kind: "fg-corner",
          corner: "right",
          bottomInset: 1,
          widthFrac: 0.28,
          maxHeightFrac: 0.45,
        },
        presence: 1,
        jitter: { x: 1 },
      },
    ],
  },

  // 3-cell upscale rooftop bar. String lights run as a back band overhead.
  // Bar counter is the hero. Lounge chairs (left) and olive planter (right)
  // are independent presence-rolled accents.
  "rooftop-bar": {
    family: "rooftop-bar",
    shell: ROOFTOP_BAR_SHELL,
    layers: [
      {
        // String lights still always overhead.
        layer: "back",
        role: "string_lights",
        placement: { kind: "back-scaled", topInset: 1, height: 6 },
        alpha: 0.95,
      },
      {
        // Hanging trailing plants drop from the ceiling between the lights
        // and the floor. 3 cascades evenly distributed give the bar a lush
        // green canopy feel without occluding the bar/lounge silhouettes.
        // Hero2 layer = renders in front of back but behind hero/fg/fg2.
        layer: "hero2",
        role: "hanging_plants",
        placement: { kind: "back-aspect-preserved", topInset: 5, height: 12, repeat: true, maxCount: 3 },
        alpha: 0.92,
      },
      {
        layer: "hero",
        // Two hero modes: full bar counter (drinks-mode) or a small high-top
        // cocktail table with two stools (lounge-mode). Per-room variation
        // makes a tower with multiple rooftop bars feel curated.
        role: "bar_counter",
        pickFrom: ["bar_counter", "cocktail_table"],
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.55, maxWidthFrac: 0.42 },
        jitter: { x: 4 },
      },
      {
        layer: "fg",
        role: "lounge_chairs",
        placement: {
          kind: "fg-corner",
          corner: "left",
          bottomInset: 1,
          widthFrac: 0.28,
          maxHeightFrac: 0.5,
        },
        presence: 0.75,
        jitter: { x: 1 },
      },
      {
        layer: "fg2",
        role: "olive_planter",
        placement: {
          kind: "fg-corner",
          corner: "right",
          bottomInset: 1,
          widthFrac: 0.14,
          maxHeightFrac: 0.75,
        },
        presence: 0.75,
      },
    ],
  },

  // 1-cell industrial storage. Tall steel rack at the back, pallet stack as
  // hero, optional forklift accent.
  warehouse: {
    family: "warehouse",
    shell: WAREHOUSE_SHELL,
    layers: [
      {
        layer: "back",
        role: "rack_wall",
        placement: { kind: "back-scaled", topInset: 1, height: 26 },
        alpha: 0.95,
      },
      {
        layer: "hero",
        role: "boxes_stack",
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.6 },
        jitter: { x: 2 },
      },
      {
        layer: "fg",
        role: "forklift",
        placement: {
          kind: "fg-corner",
          corner: "either",
          bottomInset: 1,
          widthFrac: 0.32,
          maxHeightFrac: 0.55,
        },
        presence: 0.45,
        jitter: { x: 1 },
      },
    ],
  },

  // 1-cell EV charging bay. The car is the visual hero (it's what the
  // player recognizes); the charging post is a smaller accent next to it.
  // Sizes per user feedback: charging_station ~60% smaller than before
  // (was maxHeightFrac 0.85), parked_car ~60% larger (was widthFrac 0.55,
  // maxHeightFrac 0.4). Anchored to opposite fixed corners so they never
  // overlap — car left, charger right, both always render.
  "ev-charger": {
    family: "ev-charger",
    shell: EV_CHARGER_SHELL,
    layers: [
      {
        layer: "hero",
        role: "parked_car",
        placement: {
          kind: "fg-corner",
          corner: "left",
          bottomInset: 1,
          widthFrac: 0.84,
          maxHeightFrac: 0.61,
        },
        presence: 1,
        jitter: { x: 2 },
      },
      {
        layer: "fg",
        role: "charging_station",
        placement: {
          kind: "fg-corner",
          corner: "right",
          bottomInset: 1,
          widthFrac: 0.46,
          maxHeightFrac: 0.85,
        },
        presence: 1,
        jitter: { x: 1 },
      },
    ],
  },

  // 5-cell × 2-floor entertainment venue. Movie screen fills the back —
  // four `movie_screen_*` variants in the asset folder give different
  // films per cinema (sci-fi, noir, animated, romance) via pickAssetUrl's
  // deterministic variant selection. Audience seating fills the hero,
  // popcorn cart anchors right corner, framed movie poster fg2 on left
  // wall lifts the cinema-lobby feel.
  cinema: {
    family: "cinema",
    shell: CINEMA_SHELL,
    layers: [
      {
        layer: "back",
        role: "movie_screen",
        placement: { kind: "back-scaled", topInset: 3, height: 28 },
        alpha: 0.95,
      },
      {
        layer: "hero",
        role: "audience_seats",
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.55 },
        jitter: { x: 4 },
      },
      {
        layer: "fg",
        role: "popcorn_cart",
        placement: {
          kind: "fg-corner",
          corner: "right",
          bottomInset: 1,
          widthFrac: 0.16,
          maxHeightFrac: 0.5,
        },
        presence: 0.65,
        jitter: { x: 2 },
      },
      {
        // Vintage framed movie poster on the left wall. Mid-height anchor
        // so it sits between audience seating and the back curtain.
        layer: "fg2",
        role: "cinema_poster",
        placement: {
          kind: "fg-corner",
          corner: "left",
          bottomInset: 8,
          widthFrac: 0.12,
          maxHeightFrac: 0.4,
        },
        presence: 0.7,
      },
    ],
  },

  // 5-cell × 2-floor end-game nightclub. Maximum style. The illuminated
  // dance floor pulses across the bottom; disco lights tile the upper
  // band; a giant disco ball hangs center-stage; hero alternates between
  // a high-end DJ booth (dance mode) and a velvet VIP booth (lounge
  // mode); speaker stacks anchor both corners. End-game rooms in
  // VibeScraper should radiate energy from every layer.
  "party-hall": {
    family: "party-hall",
    shell: PARTY_HALL_SHELL,
    layers: [
      {
        // Glowing dance-floor band along the floor — full-room width tile.
        layer: "floor",
        role: "dance_floor",
        placement: { kind: "floor-strip", height: 5 },
        alpha: 0.9,
      },
      {
        layer: "back",
        role: "disco_lights",
        // Multiple lamps across the ballroom, not one stretched lamp.
        placement: { kind: "back-aspect-preserved", topInset: 1, height: 10, repeat: true, gap: 6 },
        alpha: 0.95,
      },
      {
        // Tileable crowd silhouette across the dance floor — packed-club
        // energy behind the hero. wall layer renders deepest (z=0) so it
        // sits BEHIND every other element (disco lights, dance floor,
        // hero, etc). Anchored mid-floor so the silhouettes appear at
        // dancer height.
        layer: "wall",
        role: "crowd_silhouette",
        placement: { kind: "back-aspect-preserved", topInset: 38, height: 22, repeat: true, gap: 0 },
        alpha: 0.78,
      },
      {
        // Giant disco ball hanging from the ceiling. back-aspect-preserved
        // anchors at TOP (topInset from inner top) instead of bottom-anchor
        // hero-centered — that way the ball actually hangs from above
        // instead of floating mid-room.
        layer: "hero2",
        role: "disco_ball",
        placement: { kind: "back-aspect-preserved", topInset: 1, height: 22, repeat: false },
        presence: 0.9,
      },
      {
        layer: "hero",
        // Two end-game hero modes: high-end DJ booth (with the new dj_booth
        // and the original as variants) vs VIP velvet booth. Each
        // party-hall in the tower picks a different vibe. Hero shrunk
        // from 0.55 → 0.45 maxHeightFrac so VIP doesn't dominate.
        role: "dj_booth",
        pickFrom: ["dj_booth", "vip_booth"],
        placement: { kind: "hero-centered", bottomInset: 6, maxHeightFrac: 0.45, maxWidthFrac: 0.34 },
        jitter: { x: 4 },
      },
      {
        layer: "fg",
        role: "speaker_stack",
        placement: {
          kind: "fg-corner",
          corner: "left",
          bottomInset: 1,
          widthFrac: 0.10,
          maxHeightFrac: 0.85,
        },
        presence: 0.85,
      },
      {
        layer: "fg2",
        role: "speaker_stack",
        placement: {
          kind: "fg-corner",
          corner: "right",
          bottomInset: 1,
          widthFrac: 0.10,
          maxHeightFrac: 0.85,
        },
        presence: 0.85,
      },
      {
        // Bouncer silhouette in suit + sunglasses, standing guard near
        // the right entrance. light layer (z=top) so bouncer renders in
        // front of the right speaker stack — visually standing guard at
        // the door, exactly like real clubs.
        layer: "light",
        role: "bouncer",
        placement: { kind: "fg-corner", corner: "right", bottomInset: 1, widthFrac: 0.06, maxHeightFrac: 0.6 },
        presence: 0.75,
      },
    ],
  },

  // 1-cell security station. Shares the SERVICE_SHELL with lobby. CCTV
  // monitor wall in back, security desk as hero.
  security: {
    family: "service",
    shell: SERVICE_SHELL,
    layers: [
      {
        layer: "back",
        role: "security_cctv",
        placement: { kind: "back-scaled", topInset: 2, height: 14 },
        alpha: 0.95,
      },
      {
        layer: "hero",
        role: "security_desk",
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.65 },
        jitter: { x: 2 },
      },
      {
        layer: "fg",
        role: "security_coffee",
        placement: {
          kind: "fg-corner",
          corner: "either",
          bottomInset: 1,
          widthFrac: 0.18,
          maxHeightFrac: 0.55,
        },
        presence: 0.5,
      },
    ],
  },

  // 1-cell housekeeping closet. Shares SERVICE_SHELL. Linen shelf at back,
  // housekeeping cart as hero.
  housekeeping: {
    family: "service",
    shell: SERVICE_SHELL,
    layers: [
      {
        layer: "back",
        role: "linen_shelf",
        placement: { kind: "back-scaled", topInset: 2, height: 24 },
        alpha: 0.95,
      },
      {
        layer: "hero",
        role: "housekeeping_cart",
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.7 },
        jitter: { x: 2 },
      },
      {
        layer: "fg",
        role: "mop_bucket",
        placement: {
          kind: "fg-corner",
          corner: "either",
          bottomInset: 1,
          widthFrac: 0.18,
          maxHeightFrac: 0.55,
        },
        presence: 0.5,
      },
    ],
  },

  // 6-cell × 2-floor end-game sacred space. Maximum gothic atmosphere:
  // three smaller stained-glass windows tiled along the back (used to be
  // ONE huge stretched window — looked horizontally distorted), choir
  // stalls behind the altar, heraldic banners flanking, a grand
  // chandelier hanging from the ceiling, organ on the left, votive
  // candle stand on the right, and a floor candelabra accent.
  cathedral: {
    family: "cathedral",
    shell: CATHEDRAL_SHELL,
    layers: [
      {
        // Banner-LEFT precisely placed in the gap BETWEEN window-1 and
        // window-2 (xFrac 0.375 = position 72/192). Earlier maxCount:2
        // even-distribution put banners at 1/3 and 2/3 (64/128) which
        // overlapped the windows by ~8px on each side.
        layer: "wall",
        role: "heraldic_banner",
        placement: { kind: "hero-zone", xFrac: 0.375, bottomInset: 38, maxHeightFrac: 0.7, maxWidthFrac: 0.11 },
        alpha: 0.95,
      },
      {
        // Banner-RIGHT placed in the gap BETWEEN window-2 and window-3
        // (xFrac 0.625 = position 120/192).
        layer: "back2",
        role: "heraldic_banner",
        placement: { kind: "hero-zone", xFrac: 0.625, bottomInset: 38, maxHeightFrac: 0.7, maxWidthFrac: 0.11 },
        alpha: 0.95,
      },
      {
        // Long ruby-velvet aisle carpet runner along the entire nave.
        // floor-strip placement anchors at the bottom and tiles across
        // the full inner width — the carpet runs the length of the
        // cathedral aisle, exactly as in real ceremonial spaces.
        layer: "floor",
        role: "aisle_carpet",
        placement: { kind: "floor-strip", height: 6 },
        alpha: 0.96,
      },
      {
        // Three stained-glass windows tiled across the back wall.
        // Per-tile picks via pickPerTile rotate through the variant pool
        // (rose window + traditional pattern) so each cathedral shows a
        // curated mix of windows.
        layer: "back",
        role: "stained_glass",
        placement: { kind: "back-aspect-preserved", topInset: 2, height: 22, repeat: true, maxCount: 3, pickPerTile: true },
        alpha: 0.95,
      },
      {
        // Massive crystal chandelier hanging from the ceiling. back-
        // aspect-preserved anchors at TOP — actually hangs from above.
        layer: "hero2",
        role: "chandelier",
        placement: { kind: "back-aspect-preserved", topInset: 1, height: 28, repeat: false },
        presence: 0.9,
      },
      {
        layer: "hero",
        // Three ceremony modes (organ moved off-center to fg layer):
        // altar / pews / wedding arch. Center-stage on the nave aisle,
        // standing on the runner.
        role: "altar",
        pickFrom: ["altar", "pews", "wedding_arch"],
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.55, maxWidthFrac: 0.32 },
        jitter: { x: 4 },
      },
      {
        // Pipe organ on the LEFT side of the cathedral (real cathedrals
        // place organs in transepts/balconies, not on the nave).
        layer: "fg",
        role: "organ",
        placement: { kind: "hero-zone", xFrac: 0.14, bottomInset: 1, maxHeightFrac: 0.85, maxWidthFrac: 0.16 },
        presence: 1,
      },
      {
        // Votive candle stand on the right — pilgrims light candles
        // here. Mirrors the organ position across the nave.
        layer: "fg2",
        role: "votive_candles",
        placement: { kind: "hero-zone", xFrac: 0.86, bottomInset: 1, maxHeightFrac: 0.55, maxWidthFrac: 0.14 },
        presence: 1,
      },
      {
        // Floor candelabra anchored at the FRONT-LEFT just inside the
        // organ — flanks the altar's left side. Fixed position (not
        // random "either" corner) so the layout feels curated.
        layer: "light",
        role: "floor_candelabra",
        placement: { kind: "hero-zone", xFrac: 0.32, bottomInset: 1, maxHeightFrac: 0.55, maxWidthFrac: 0.05 },
        presence: 1,
      },
    ],
  },

  // 6-cell × 1-floor transit hub. Train arriving at platform is the hero,
  // bench-and-signage forms the back, ticket kiosk accents a corner.
  metro: {
    family: "metro",
    shell: METRO_SHELL,
    layers: [
      {
        layer: "back",
        role: "platform_signage",
        placement: { kind: "back-scaled", topInset: 4, height: 14 },
        alpha: 0.9,
      },
      {
        layer: "hero",
        role: "train_arriving",
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.85 },
        jitter: { x: 4 },
      },
      {
        layer: "fg",
        role: "ticket_kiosk",
        placement: {
          kind: "fg-corner",
          corner: "either",
          bottomInset: 1,
          widthFrac: 0.10,
          maxHeightFrac: 0.85,
        },
        presence: 0.6,
      },
    ],
  },

  // ═════════════════════════════════════════════════════════════════════
  // UNTERGRUND (Phase 3.4) — alle 7 Räume mit jeweils 1-3 PixelLab-Assets
  // plus dem programmatischen Shell-Layer für Wand/Boden. Untergrund-Räume
  // bekommen automatisch das `isUnderground=true`-Flag im Render-Context
  // (set in `drawRoom` in room-renderer.ts), das die Tag/Nacht-Dimming
  // deaktiviert und auf einen warmen Sockel-Hellwert setzt.
  // ═════════════════════════════════════════════════════════════════════

  // Speakeasy: 3-Zellen-Bar im Tiefgeschoss. Backbar an der Rückwand, Theke
  // davor, OPEN-Schild als FG-Akzent in einer Ecke. Höchste Hospitality-
  // Mietrate im Spiel — soll sichtbar "fancy" sein.
  speakeasy: {
    family: "speakeasy",
    shell: SPEAKEASY_SHELL,
    layers: [
      {
        // Backbar als komplette Wand: aspect-preserved + repeat:true, damit
        // sich das Flaschen-Regal-Motiv über den ganzen Bay zieht ohne
        // horizontal gestreckt zu wirken.
        layer: "back",
        role: "backbar_bottles",
        placement: { kind: "back-aspect-preserved", topInset: 1, height: 24, repeat: true, maxCount: 3 },
        alpha: 0.97,
      },
      {
        // Logensitz LINKS hinten — Hero2 als Wand-Akzent. Lederbanket mit
        // Bistrotisch + Lampe gibt der Bar einen "Sitzecke"-Vibe und macht
        // sie einladend statt nur "Theke ohne Gäste".
        layer: "hero2",
        role: "booth_seat",
        placement: {
          kind: "hero-zone",
          xFrac: 0.18,
          bottomInset: 1,
          maxWidthFrac: 0.32,
          maxHeightFrac: 0.7,
        },
        presence: 1,
        jitter: { x: 1 },
      },
      {
        layer: "hero",
        role: "copper_bar",
        // Bar etwas schmaler + nach rechts versetzt, damit der Booth links
        // Platz bekommt. xFrac bei `hero-zone` würde die Hero-Slot-Logik
        // brechen — also via maxWidthFrac einschränken und mit jitter.x
        // klein halten.
        placement: { kind: "hero-zone", xFrac: 0.62, bottomInset: 1, maxWidthFrac: 0.6, maxHeightFrac: 0.42 },
        jitter: { x: 1 },
      },
      {
        // Barhocker direkt vor der Theke. fg-Slot unten rechts.
        layer: "fg2",
        role: "bar_stools",
        placement: {
          kind: "fg-corner",
          corner: "right",
          bottomInset: 1,
          widthFrac: 0.4,
          maxHeightFrac: 0.32,
        },
        presence: 0.95,
        jitter: { x: 1 },
      },
      {
        // OPEN-Schild oben rechts — der Bar-Marker. Höher gesetzt damit es
        // nicht mit den Stools kollidiert.
        layer: "fg",
        role: "neon_open_sign",
        placement: {
          kind: "fg-corner",
          corner: "right",
          bottomInset: 16,
          widthFrac: 0.14,
          maxHeightFrac: 0.28,
        },
        presence: 0.85,
      },
    ],
  },

  // Wine-Cellar: 2-Zellen Gewölbe. Wein-Regal links, Fass rechts, Kerzen
  // als Hero-Lichtpunkt in der Mitte (presence < 1 für Diversität).
  "wine-cellar": {
    family: "wine-cellar",
    shell: WINE_CELLAR_SHELL,
    layers: [
      {
        // Wein-Regal X-Pattern als wandfüllende Tile: aspect-preserved +
        // repeat:true. Das Original-PNG hat 3×4 Diamanten — getilt entstehen
        // 6-8 Diamanten über die ganze Breite, die echte Weinkeller-Wand.
        layer: "back",
        role: "wine_rack_x",
        placement: { kind: "back-aspect-preserved", topInset: 1, height: 24, repeat: true, maxCount: 3 },
        alpha: 0.97,
      },
      {
        layer: "hero",
        role: "oak_barrel",
        placement: { kind: "hero-zone", xFrac: 0.72, bottomInset: 1, maxWidthFrac: 0.5, maxHeightFrac: 0.55 },
        jitter: { x: 1 },
      },
      {
        // Verkostungstisch links: rustikaler Holztisch mit Kerze, offener
        // Weinflasche, halbvollem Glas. Ersetzt den zuvor freistehenden
        // Kerzenleuchter — der wirkt jetzt integriert in eine Sitzgelegenheit.
        layer: "fg",
        role: "wine_tasting_table",
        placement: {
          kind: "fg-corner",
          corner: "left",
          bottomInset: 1,
          widthFrac: 0.26,
          maxHeightFrac: 0.55,
        },
        presence: 0.95,
        jitter: { x: 1 },
      },
      {
        // Wein-Kisten gestapelt — leicht versetzt, presence reduziert da der
        // Tisch jetzt das primäre fg-Element ist.
        layer: "fg2",
        role: "wine_crates",
        placement: {
          kind: "fg-corner",
          corner: "left",
          bottomInset: 1,
          widthFrac: 0.18,
          maxHeightFrac: 0.5,
        },
        presence: 0.55,
        jitter: { x: 2 },
      },
    ],
  },

  // Boiler-Room: 2-Zellen Singleton. Tank zentral, Rohre an Wand, Kohle
  // als selten-präsenter FG-Akzent.
  "boiler-room": {
    family: "boiler-room",
    shell: BOILER_ROOM_SHELL,
    layers: [
      {
        // Rohre aspect-preserved + tile: die 4-Pipe-Tile wiederholt sich
        // entlang der Wand, lässt es nach echter Industrie-Versorgung aussehen.
        layer: "back",
        role: "pipe_array",
        placement: { kind: "back-aspect-preserved", topInset: 1, height: 9, repeat: true, maxCount: 3 },
        alpha: 0.95,
      },
      {
        layer: "hero",
        role: "boiler_tank",
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.92, maxWidthFrac: 0.55 },
        jitter: { x: 2 },
      },
      {
        // Kohle-Haufen mit Schaufel — atmosphärisches Detail
        layer: "fg",
        role: "coal_pile",
        placement: {
          kind: "fg-corner",
          corner: "left",
          bottomInset: 1,
          widthFrac: 0.22,
          maxHeightFrac: 0.45,
        },
        presence: 0.85,
      },
    ],
  },

  // Workshop: 2-Zellen. Pegboard hinten, Werkbank vorne als Hero.
  workshop: {
    family: "workshop",
    shell: WORKSHOP_SHELL,
    layers: [
      {
        // Pegboard aspect-preserved + tile: das Werkzeug-Pattern wiederholt
        // sich, als wäre es ein durchgehendes Pegboard-Brett über die Wand.
        layer: "back",
        role: "pegboard_tools",
        placement: { kind: "back-aspect-preserved", topInset: 1, height: 20, repeat: true, maxCount: 3 },
        alpha: 0.97,
      },
      {
        layer: "hero",
        role: "workbench_vise",
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.5, maxWidthFrac: 0.55 },
        jitter: { x: 2 },
      },
      {
        // Werkzeug-Schubladenwagen rechts: füllt die Ecke, klassischer
        // Werkstatt-Look (rote Drawers).
        layer: "fg",
        role: "tool_chest",
        placement: {
          kind: "fg-corner",
          corner: "right",
          bottomInset: 1,
          widthFrac: 0.22,
          maxHeightFrac: 0.7,
        },
        presence: 0.85,
        jitter: { x: 1 },
      },
    ],
  },

  // Laundry: 2-Zellen. Waschmaschinen-Reihe als Hero, Wäschekorb als FG.
  laundry: {
    family: "laundry",
    shell: LAUNDRY_SHELL,
    layers: [
      {
        layer: "hero",
        role: "washer_row",
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.85, maxWidthFrac: 0.7 },
        jitter: { x: 2 },
      },
      {
        layer: "fg",
        role: "linen_basket",
        placement: {
          kind: "fg-corner",
          corner: "right",
          bottomInset: 1,
          widthFrac: 0.18,
          maxHeightFrac: 0.5,
        },
        presence: 0.85,
      },
      {
        // Bügelbrett auf der linken Seite — komplettiert den Wäscherei-Look
        layer: "fg2",
        role: "ironing_board",
        placement: {
          kind: "fg-corner",
          corner: "left",
          bottomInset: 1,
          widthFrac: 0.2,
          maxHeightFrac: 0.65,
        },
        presence: 0.7,
        jitter: { x: 1 },
      },
    ],
  },

  // Parking: 4-Zellen. Auto-Reihe als Hero, P-Schild als FG-Akzent links.
  parking: {
    family: "parking",
    shell: PARKING_SHELL,
    layers: [
      {
        layer: "hero",
        role: "parked_cars_row",
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.55, maxWidthFrac: 0.78 },
        jitter: { x: 4 },
      },
      {
        layer: "fg",
        role: "parking_p_sign",
        placement: {
          kind: "fg-corner",
          corner: "left",
          bottomInset: 1,
          widthFrac: 0.10,
          maxHeightFrac: 0.65,
        },
        presence: 0.85,
      },
      {
        // Ölfässer in der rechten Ecke — typischer Tiefgaragen-Detail
        layer: "fg2",
        role: "oil_drum",
        placement: {
          kind: "fg-corner",
          corner: "right",
          bottomInset: 1,
          widthFrac: 0.12,
          maxHeightFrac: 0.5,
        },
        presence: 0.7,
        jitter: { x: 1 },
      },
    ],
  },

  // Storage: 2-Zellen. Regal-Hero, kein FG (vector-ähnlich, schlicht).
  storage: {
    family: "storage",
    shell: STORAGE_SHELL,
    layers: [
      {
        layer: "back",
        role: "storage_rack",
        placement: { kind: "back-aspect-preserved", topInset: 1, height: 26, repeat: true, maxCount: 3 },
        alpha: 0.97,
      },
      {
        // Hubwagen vorne als Hero-Akzent
        layer: "hero",
        role: "pallet_jack",
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.5, maxWidthFrac: 0.55 },
        jitter: { x: 2 },
        presence: 0.85,
      },
    ],
  },
};

const BODY_BASE = 0x101828;
const ISO_DEPTH = 3;
const ISO_TOP = 2;

/**
 * Holds the per-room display tree + remembers which texture URLs it currently
 * has bound, so re-render is a fast no-op when nothing changed.
 */
class RoomNode {
  readonly container: Container;
  readonly shellGfx: Graphics;
  readonly wallLayer: Container;
  readonly floorLayer: Container;
  readonly backLayer: Container;
  /** Secondary back-band layer — sits between back and hero. Used by rooms
   * that need TWO independently-clobbered back elements (e.g. cathedral
   * stained-glass windows + choir stalls behind the altar). */
  readonly back2Layer: Container;
  readonly heroLayer: Container;
  readonly hero2Layer: Container;
  readonly fgLayer: Container;
  readonly fg2Layer: Container;
  readonly lightLayer: Container;
  /** url-of-each-layer signature. Used to detect "needs reload". */
  boundUrls = new Map<string, string>();

  constructor() {
    this.container = new Container();
    this.shellGfx = new Graphics();
    this.wallLayer = new Container();
    this.floorLayer = new Container();
    this.backLayer = new Container();
    this.back2Layer = new Container();
    this.heroLayer = new Container();
    this.hero2Layer = new Container();
    this.fgLayer = new Container();
    this.fg2Layer = new Container();
    this.lightLayer = new Container();
    this.lightLayer.blendMode = "add";
    this.container.addChild(
      this.shellGfx,
      this.wallLayer,
      this.floorLayer,
      this.backLayer,
      this.back2Layer,
      this.heroLayer,
      this.hero2Layer,
      this.fgLayer,
      this.fg2Layer,
      this.lightLayer,
    );
  }

  layerFor(name: LayerSpec["layer"]): Container {
    switch (name) {
      case "wall": return this.wallLayer;
      case "floor": return this.floorLayer;
      case "back": return this.backLayer;
      case "back2": return this.back2Layer;
      case "hero": return this.heroLayer;
      case "hero2": return this.hero2Layer;
      case "fg": return this.fgLayer;
      case "fg2": return this.fg2Layer;
      case "light": return this.lightLayer;
    }
  }

  destroy() {
    this.container.destroy({ children: true });
  }
}

export interface RoomSpriteRenderer {
  /** Should the caller skip this kind in the legacy Graphics path? */
  canRender(kind: RoomKind): boolean;
  /** Create or refresh the sprite tree for one room. Idempotent. */
  upsertRoom(room: PlacedRoom, ctx: RoomRenderContext): void;
  /** Drop nodes whose room no longer exists. Call once per redraw. */
  retain(liveIds: ReadonlySet<string>): void;
  /** Tear down everything. */
  destroy(): void;
}

export interface RoomSpriteRendererOptions {
  /** Container the per-room nodes are added to. */
  parent: Container;
  /**
   * Fired after a family's textures finish loading. The scene should call
   * `redrawRooms()` so any rooms that drew only their programmatic shell
   * during the warm-up window pick up their sprites. Critical on save-load:
   * `redrawRooms` runs synchronously with empty caches, so without this
   * callback rooms stay as bare shells until the next user-triggered redraw.
   */
  onAssetsReady?: () => void;
}

export function createRoomSpriteRenderer(opts: RoomSpriteRendererOptions): RoomSpriteRenderer {
  const nodes = new Map<string, RoomNode>();
  const warmedFamilies = new Set<AssetFamily>();

  /**
   * Sprite path is only taken when:
   *  (a) a spec exists for the kind,
   *  (b) the family folder has at least one PNG, AND
   *  (c) at least one of the spec's layers has a matching asset.
   *
   * Wall + floor are drawn programmatically by `drawShell()` so we don't
   * require them as assets — PixelLab's create_map_object strips solid
   * backgrounds during transparency removal, so they wouldn't survive the
   * round-trip anyway. As long as at least one prop role has artwork
   * (window/hero/plant/etc.) the sprite path is preferred.
   */
  function canRender(kind: RoomKind): boolean {
    const spec = ROOM_SPRITE_SPECS[kind];
    if (!spec) return false;
    if (!familyHasAssets(spec.family)) return false;
    for (const ls of spec.layers) {
      if (hasRole(spec.family, ls.role)) return true;
    }
    return false;
  }

  function upsertRoom(room: PlacedRoom, ctx: RoomRenderContext): void {
    const spec = ROOM_SPRITE_SPECS[room.kind];
    if (!spec) return;

    // Background-warm the family the first time we see it. This is async;
    // any sprites whose textures aren't ready yet just don't render this
    // frame (the shell + wall fallback color will show through). Next
    // redraw picks them up from cache.
    if (!warmedFamilies.has(spec.family)) {
      warmedFamilies.add(spec.family);
      warmFamily(spec.family).then(() => opts.onAssetsReady?.()).catch(() => {});
    }

    let node = nodes.get(room.id);
    if (!node) {
      node = new RoomNode();
      nodes.set(room.id, node);
      opts.parent.addChild(node.container);
    }

    const roomSpec = ROOM_SPECS[room.kind];
    const w = roomSpec.width * CELL_PX;
    const h = roomSpec.height * FLOOR_PX;
    const x = room.x * CELL_PX;
    const y = -(room.floor + roomSpec.height) * FLOOR_PX;
    node.container.position.set(x, y);

    // One Rng per room — we draw all variation samples from it in a fixed
    // order (shell → per-layer presence → tint → jitter) so the look stays
    // stable across renders even if the layer list grows.
    const rng = new Rng(seedFromId(room.id));
    drawShell(node.shellGfx, w, h, spec.shell ?? DEFAULT_SHELL, rng);

    const inner = {
      x: 1,
      y: ISO_TOP + 2,
      w: w - 1 - ISO_DEPTH,
      h: h - ISO_TOP - 4,
    };
    composeLayers(node, spec, inner, rng, ctx);
  }

  /**
   * Redraw the shell graphics: outer body rect, programmatic wall + floor,
   * iso-top highlight, right-wall shadow, outline. This mirrors the early
   * portion of the legacy `drawRoom()` so sprite-rendered and vector-rendered
   * rooms blend together visually at the room boundaries — and on top of
   * that paints a warm-grey wall + concrete floor strip so the sprite path
   * doesn't need PixelLab assets for those (transparency removal would
   * strip them anyway).
   */
  function drawShell(g: Graphics, w: number, h: number, palette: ShellPalette, rng: Rng) {
    g.clear();
    // Pull all palette picks first so the seed-stream stays stable when we
    // later add more layers on top.
    const wallColor = rng.pick(palette.walls);
    const floorColor = rng.pick(palette.floors);
    const accentColor = rng.pick(palette.floorAccent);
    const wainscotColor = rng.pick(palette.wainscot);

    // Body base — same dark tone as the vector renderer for visual continuity.
    g.rect(0, 0, w, h).fill({ color: BODY_BASE });

    // Programmatic wall: warm-grey paint with a soft top-to-bottom gradient
    // (faked via two horizontal bands, since Pixi v8 Graphics has no native
    // gradient fill). The lower band darkens the picked color by ~25% to
    // suggest ambient occlusion at the floor.
    const wallTop = ISO_TOP + 1;
    const floorH = Math.max(4, Math.min(7, h * 0.16));
    const wallH = h - wallTop - floorH;
    g.rect(0, wallTop, w, Math.floor(wallH * 0.55)).fill({
      color: wallColor,
      alpha: 0.85,
    });
    g.rect(0, wallTop + Math.floor(wallH * 0.55), w, Math.ceil(wallH * 0.45)).fill({
      color: darken(wallColor, 0.18),
      alpha: 0.88,
    });
    const wainscotY = wallTop + Math.floor(wallH * 0.66);
    g.rect(2, wainscotY, w - 2 - ISO_DEPTH, 0.6).fill({ color: wainscotColor, alpha: 0.55 });

    // Programmatic floor strip with a warm specular line on top.
    const floorY = h - floorH;
    g.rect(0, floorY, w, floorH).fill({ color: floorColor, alpha: 0.95 });
    g.rect(0, floorY, w, 0.6).fill({ color: accentColor, alpha: 0.45 });

    g.rect(0, h - 3, w, 3).fill({ color: 0x000000, alpha: 0.4 });
    g.rect(0, 0, w, ISO_TOP).fill({ color: 0x2a3450, alpha: 0.85 });
    g.rect(w - ISO_DEPTH, ISO_TOP, ISO_DEPTH, h - ISO_TOP).fill({
      color: 0x000000,
      alpha: 0.28,
    });
    g.rect(0, 0, 1, 2).fill({ color: 0x4a5478, alpha: 0.9 });
    g.rect(0, 0, w, h).stroke({ color: 0x050810, width: 1, alpha: 0.9 });
  }

  /** Multiply-darken an 0xRRGGBB color by `amount` (0=no change, 1=black). */
  function darken(color: number, amount: number): number {
    const k = Math.max(0, Math.min(1, 1 - amount));
    const r = Math.round(((color >> 16) & 0xff) * k);
    const g = Math.round(((color >> 8) & 0xff) * k);
    const b = Math.round((color & 0xff) * k);
    return (r << 16) | (g << 8) | b;
  }

  function composeLayers(
    node: RoomNode,
    spec: RoomSpriteSpec,
    inner: { x: number; y: number; w: number; h: number },
    rng: Rng,
    _ctx: RoomRenderContext,
  ) {
    for (const ls of spec.layers) {
      // ALL Rng samples for this layer happen in a fixed order, even if the
      // layer ends up not rendering — otherwise toggling `presence` would
      // shift downstream layer seeds and break determinism. We sample
      // first, then decide.
      const presenceRoll = ls.presence === undefined ? 1 : rng.next();
      const variantRoll = rng.int(0, 1_000_000);
      // pickFrom: deterministic alternative-role pick (e.g. sofa OR bed for
      // condo hero). Always sample so seed stream stays stable even if the
      // recipe later adds/removes pickFrom entries.
      const pickFromIdx = ls.pickFrom && ls.pickFrom.length > 0
        ? rng.int(0, ls.pickFrom.length - 1)
        : 0;
      const role = ls.pickFrom && ls.pickFrom.length > 0
        ? ls.pickFrom[pickFromIdx] ?? ls.role
        : ls.role;
      const tint = ls.tintPalette ? rng.pick(ls.tintPalette) : 0xffffff;
      const jx = ls.jitter?.x ? Math.round((rng.next() * 2 - 1) * ls.jitter.x) : 0;
      const jy = ls.jitter?.y ? Math.round((rng.next() * 2 - 1) * ls.jitter.y) : 0;
      // For fg-corner with corner="either", flip a coin so the prop alternates
      // between left and right corners across instances. We always sample
      // here (even if the layer ends up not present) to keep determinism.
      const cornerFlip = rng.next() < 0.5;

      const present = ls.presence === undefined ? true : presenceRoll < ls.presence;
      if (!present) {
        clearLayer(node, ls.layer);
        node.boundUrls.delete(role);
        continue;
      }
      const url = pickAssetUrl(spec.family, role, variantRoll);
      if (!url) {
        clearLayer(node, ls.layer);
        node.boundUrls.delete(role);
        continue;
      }
      const tex = getCachedTexture(url);
      if (!tex) {
        // Texture not loaded yet — skip; warmFamily will resolve and the
        // next redraw will pick it up. Don't clobber any previously bound
        // sprite (fewer pop-in flickers when ctx changes mid-load).
        continue;
      }
      // Per-tile texture picker for back-aspect-preserved with pickPerTile.
      // Returns a different variant for each tile index by perturbing the
      // variantRoll seed. Falls back to the pre-resolved url/tex when a
      // picked variant isn't loaded yet.
      const pickTile = (i: number): Texture | null => {
        const tileSeed = (variantRoll + i * 7919) >>> 0;
        const tileUrl = pickAssetUrl(spec.family, role, tileSeed);
        if (!tileUrl) return tex;
        const tileTex = getCachedTexture(tileUrl);
        return tileTex ?? tex;
      };
      mountLayer(node, ls, tex, inner, tint, jx, jy, cornerFlip, pickTile);
      node.boundUrls.set(role, url);
    }
  }

  function clearLayer(node: RoomNode, name: LayerSpec["layer"]): void {
    const layer = node.layerFor(name);
    layer.removeChildren().forEach((c) => c.destroy());
  }

  function mountLayer(
    node: RoomNode,
    ls: LayerSpec,
    tex: Texture,
    inner: { x: number; y: number; w: number; h: number },
    tint: number,
    jx: number,
    jy: number,
    cornerFlip: boolean,
    /** Optional: returns a per-tile texture for back-aspect-preserved tiles
     * with `pickPerTile: true`. Falls back to `tex` if not provided. */
    pickTile?: (i: number) => Texture | null,
  ) {
    const layer = node.layerFor(ls.layer);
    layer.removeChildren().forEach((c) => c.destroy());

    switch (ls.placement.kind) {
      case "wall-tile": {
        const ts = new TilingSprite({ texture: tex, width: inner.w, height: inner.h });
        ts.position.set(inner.x, inner.y);
        ts.alpha = ls.alpha ?? 1;
        ts.tint = tint;
        layer.addChild(ts);
        return;
      }
      case "floor-strip": {
        const sh = ls.placement.height;
        const ts = new TilingSprite({ texture: tex, width: inner.w, height: sh });
        ts.position.set(inner.x, inner.y + inner.h - sh);
        ts.alpha = ls.alpha ?? 1;
        ts.tint = tint;
        layer.addChild(ts);
        return;
      }
      case "window-band": {
        const bh = ls.placement.height;
        const ts = new TilingSprite({ texture: tex, width: inner.w, height: bh });
        ts.position.set(inner.x, inner.y + ls.placement.topInset);
        ts.alpha = ls.alpha ?? 1;
        ts.tint = tint;
        layer.addChild(ts);
        return;
      }
      case "back-scaled": {
        // Single-instance scale-to-fit. Used when the source sprite already
        // contains the full repeating motif (e.g. a window strip that
        // already shows two windows in 128px) — tiling would just multiply
        // the gap-padding-in-the-asset, scaling fits it cleanly to the room.
        const sp = new Sprite(tex);
        sp.width = inner.w;
        sp.height = ls.placement.height;
        sp.position.set(inner.x, inner.y + ls.placement.topInset);
        sp.alpha = ls.alpha ?? 1;
        sp.tint = tint;
        layer.addChild(sp);
        return;
      }
      case "back-aspect-preserved": {
        // Scale to band-height; preserve the texture's native aspect ratio.
        // Then either center one copy, or tile copies across the band.
        // Solves the "tall painting smeared into a wide rectangle" problem
        // that `back-scaled` produces on portrait-oriented assets.
        const bh = ls.placement.height;
        const scale = bh / tex.height;
        const spriteW = tex.width * scale;
        const top = inner.y + ls.placement.topInset;
        const repeat = ls.placement.repeat !== false; // default true
        if (!repeat) {
          const sp = new Sprite(tex);
          sp.scale.set(scale);
          sp.position.set(inner.x + (inner.w - spriteW) / 2, top);
          sp.alpha = ls.alpha ?? 1;
          sp.tint = tint;
          layer.addChild(sp);
          return;
        }
        // Tile mode: figure out how many copies fit, distribute centered.
        const gap = ls.placement.gap ?? 4;
        const fitN = Math.max(1, Math.floor((inner.w + gap) / (spriteW + gap)));
        const maxCount = ls.placement.maxCount;
        const n = maxCount != null ? Math.min(fitN, Math.max(1, maxCount)) : fitN;
        // Per-tile picker: each tile gets its own variant (e.g. gallery wall
        // showing landscape + portrait + abstract instead of 3 of the same).
        // Sprite size is recomputed per tile from its own texture so mixed-
        // aspect variants don't all clone the first one's width.
        const usePerTile = ls.placement.pickPerTile === true && pickTile;
        const tileTex = (i: number): Texture => (usePerTile ? (pickTile(i) ?? tex) : tex);
        const tileScale = (t: Texture): number => bh / t.height;
        const tileWidth = (t: Texture): number => t.width * tileScale(t);
        if (maxCount != null) {
          // Evenly-distributed mode: copies spread across the full inner
          // width at (i+1)/(n+1). Used when we want flanking placement
          // (e.g. clinic: two cabinets, one on each side, gap in the middle).
          for (let i = 0; i < n; i++) {
            const t = tileTex(i);
            const sp = new Sprite(t);
            sp.scale.set(tileScale(t));
            const cx = inner.x + inner.w * ((i + 1) / (n + 1));
            sp.position.set(cx - tileWidth(t) / 2, top);
            sp.alpha = ls.alpha ?? 1;
            sp.tint = tint;
            layer.addChild(sp);
          }
          return;
        }
        // Centered tight cluster: pre-compute total width across all tiles
        // (mixed-aspect-aware when pickPerTile is on).
        let totalW = (n - 1) * gap;
        const tileTexs: Texture[] = [];
        for (let i = 0; i < n; i++) {
          const t = tileTex(i);
          tileTexs.push(t);
          totalW += tileWidth(t);
        }
        let cursor = inner.x + (inner.w - totalW) / 2;
        for (let i = 0; i < n; i++) {
          const t = tileTexs[i]!;
          const sp = new Sprite(t);
          sp.scale.set(tileScale(t));
          sp.position.set(cursor, top);
          sp.alpha = ls.alpha ?? 1;
          sp.tint = tint;
          layer.addChild(sp);
          cursor += tileWidth(t) + gap;
        }
        return;
      }
      case "hero-centered": {
        const sp = new Sprite(tex);
        const maxH = inner.h * ls.placement.maxHeightFrac;
        const maxW = inner.w * (ls.placement.maxWidthFrac ?? 1);
        const scale = Math.min(maxH / tex.height, maxW / tex.width);
        sp.scale.set(scale);
        sp.anchor.set(0.5, 1);
        sp.position.set(
          inner.x + inner.w / 2 + jx,
          inner.y + inner.h - ls.placement.bottomInset + jy,
        );
        sp.alpha = ls.alpha ?? 1;
        sp.tint = tint;
        layer.addChild(sp);
        return;
      }
      case "hero-zone": {
        // Hero piece anchored at a specific horizontal fraction (xFrac), with
        // both width AND height caps so neighboring zones in the same room
        // don't overlap. Used by the condo recipe's two-zone layout
        // (e.g. kitchen on left, bed on right).
        const sp = new Sprite(tex);
        const maxH = inner.h * ls.placement.maxHeightFrac;
        const maxW = inner.w * ls.placement.maxWidthFrac;
        const scale = Math.min(maxH / tex.height, maxW / tex.width);
        sp.scale.set(scale);
        sp.anchor.set(0.5, 1);
        sp.position.set(
          inner.x + inner.w * ls.placement.xFrac + jx,
          inner.y + inner.h - ls.placement.bottomInset + jy,
        );
        sp.alpha = ls.alpha ?? 1;
        sp.tint = tint;
        layer.addChild(sp);
        return;
      }
      case "fg-corner": {
        const sp = new Sprite(tex);
        const targetW = inner.w * ls.placement.widthFrac;
        // Width-driven scale, optionally clamped by a max-height cap so
        // tall-thin assets don't dominate the room vertically.
        let scale = targetW / tex.width;
        if (ls.placement.maxHeightFrac !== undefined) {
          const maxH = inner.h * ls.placement.maxHeightFrac;
          scale = Math.min(scale, maxH / tex.height);
        }
        sp.scale.set(scale);
        const corner = ls.placement.corner === "either"
          ? (cornerFlip ? "right" : "left")
          : ls.placement.corner;
        sp.anchor.set(corner === "right" ? 1 : 0, 1);
        const px = corner === "right"
          ? inner.x + inner.w - 2 - jx
          : inner.x + 2 + jx;
        sp.position.set(px, inner.y + inner.h - ls.placement.bottomInset + jy);
        sp.alpha = ls.alpha ?? 1;
        sp.tint = tint;
        layer.addChild(sp);
        return;
      }
      case "light-overlay": {
        const sp = new Sprite(tex);
        sp.width = inner.w;
        sp.height = inner.h;
        sp.position.set(inner.x, inner.y);
        sp.alpha = ls.alpha ?? 0.6;
        sp.tint = tint;
        layer.addChild(sp);
        return;
      }
    }
  }

  function retain(liveIds: ReadonlySet<string>): void {
    for (const [id, node] of nodes) {
      if (!liveIds.has(id)) {
        node.destroy();
        nodes.delete(id);
      }
    }
  }

  function destroy(): void {
    for (const node of nodes.values()) node.destroy();
    nodes.clear();
  }

  return { canRender, upsertRoom, retain, destroy };
}
