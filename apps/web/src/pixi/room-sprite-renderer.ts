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
  | { kind: "hero-centered"; bottomInset: number; maxHeightFrac: number } // centered, scaled to fit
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
   */
  layer: "wall" | "floor" | "back" | "hero" | "fg" | "fg2" | "light";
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
        role: "desk_cluster",
        // ±4px horizontal jitter — at 64px room width that's ±6%, enough to
        // visibly break the copy-paste illusion across a row of offices.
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

  // 3-cell-wide dining room. Hero (table_group) takes most of the width;
  // bar_counter sits in a corner; pendant_lamps run along the top.
  restaurant: {
    family: "restaurant",
    shell: RESTAURANT_SHELL,
    layers: [
      {
        layer: "back",
        role: "pendant_lamps",
        placement: { kind: "back-scaled", topInset: 2, height: 10 },
        alpha: 0.95,
        tintPalette: RESTAURANT_PENDANT_TINTS,
      },
      {
        layer: "hero",
        role: "table_group",
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.62 },
        jitter: { x: 4 },
      },
      {
        layer: "fg",
        role: "bar_counter",
        // Bar always sits left now, so wine_rack can claim the right.
        placement: { kind: "fg-corner", corner: "left", bottomInset: 1, widthFrac: 0.32 },
        presence: 0.45,
        jitter: { x: 1 },
      },
      {
        layer: "fg2",
        role: "wine_rack",
        placement: {
          kind: "fg-corner",
          corner: "right",
          bottomInset: 1,
          widthFrac: 0.13,
          maxHeightFrac: 0.85,
        },
        presence: 0.35,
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
      {
        layer: "hero",
        // Three-way alternation per condo seed:
        //   sofa_living  → "living mode" — couch + lamp + coffee table
        //   bed_unit     → "sleeping mode" — bed + nightstand
        //   kitchen_block → "cooking mode" — cabinets + fridge + stove
        // A vertical stack of 6 condos in a tower now produces ~2 of each,
        // making the building read as a real mixed-use apartment block
        // instead of a monoculture of identical units.
        // maxHeightFrac=0.5 (down from 0.6) so the more square-aspect
        // bed_unit doesn't dominate vertically vs the wider sofa/kitchen
        // (which were already width-limited at this size).
        role: "sofa_living",
        pickFrom: ["sofa_living", "bed_unit", "kitchen_block"],
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.5 },
        jitter: { x: 3 },
      },
      {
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
        tintPalette: APARTMENT_PLANT_TINTS,
        jitter: { x: 1 },
      },
    ],
  },

  // 1-cell ground-floor entry. Reception desk hero, optional plant accent.
  // Single-cell is tight (32px world) so we keep the layer count minimal.
  lobby: {
    family: "service",
    shell: SERVICE_SHELL,
    layers: [
      {
        // Some lobbies show a seating bench across the back wall instead of
        // a hero desk. Keeps single-cell variation interesting.
        layer: "back",
        role: "seating_bench",
        placement: { kind: "back-scaled", topInset: 6, height: 14 },
        alpha: 0.92,
        presence: 0.5,
      },
      {
        layer: "hero",
        role: "lobby_desk",
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.65 },
        jitter: { x: 2 },
        // 70% of lobbies have the desk visible — the rest read as a quieter
        // "secondary lobby" entrance (with bench in back).
        presence: 0.7,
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
        presence: 0.55,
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
        layer: "back",
        role: "shelf_wall",
        placement: { kind: "back-scaled", topInset: 2, height: 26 },
        alpha: 0.95,
      },
      {
        // Checkout counter sits in front of the shelves, centered.
        layer: "hero",
        role: "checkout_counter",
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
        placement: { kind: "hero-centered", bottomInset: 1, maxHeightFrac: 0.7 },
        jitter: { x: 3 },
      },
      {
        layer: "fg",
        role: "weight_machine",
        placement: {
          kind: "fg-corner",
          corner: "either",
          bottomInset: 1,
          widthFrac: 0.22,
          maxHeightFrac: 0.8,
        },
        presence: 0.5,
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
        role: "espresso_bar",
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

  // Recipe stubs for upcoming kinds — uncomment as artwork lands.
  // warehouse, security, housekeeping, cinema, party-hall, cathedral,
  // metro, rooftop-garden, coworking, data-center, ev-charger,
  // library, clinic, rooftop-bar, yoga-studio, podcast-studio, art-gallery.
  // See assets/rooms/README.md for the expected role names per family.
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
  readonly heroLayer: Container;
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
    this.heroLayer = new Container();
    this.fgLayer = new Container();
    this.fg2Layer = new Container();
    this.lightLayer = new Container();
    this.lightLayer.blendMode = "add";
    this.container.addChild(
      this.shellGfx,
      this.wallLayer,
      this.floorLayer,
      this.backLayer,
      this.heroLayer,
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
      case "hero": return this.heroLayer;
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
      void warmFamily(spec.family);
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
      mountLayer(node, ls, tex, inner, tint, jx, jy, cornerFlip);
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
      case "hero-centered": {
        const sp = new Sprite(tex);
        const maxH = inner.h * ls.placement.maxHeightFrac;
        const scale = Math.min(maxH / tex.height, inner.w / tex.width);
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
