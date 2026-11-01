/**
 * Loads PNG props from `apps/web/src/assets/rooms/<family>/<role>_<variant>.png`
 * and exposes them as Pixi `Texture`s, lazily warmed on first use.
 *
 * Folder layout, naming, and the fallback contract live in `assets/rooms/README.md`.
 *
 * Why a custom loader (instead of just `Assets.load(...)`):
 *  - Vite's `import.meta.glob` gives us URLs at build time, so we know
 *    *which* roles+variants exist without a network probe.
 *  - The renderer can therefore decide "render this room as sprites" vs
 *    "fall through to vector graphics" before any async work happens.
 *  - Hot-reload during dev works automatically: glob entries change → rebuild.
 */

import { Assets, Rectangle, Texture } from "pixi.js";

/** Asset families share a folder; not 1:1 with `RoomKind`. */
export type AssetFamily =
  | "office"
  | "apartment"
  | "shop"
  | "restaurant"
  | "warehouse"
  | "gym"
  | "service"
  | "cafe"
  | "coworking"
  | "data-center"
  | "library"
  | "clinic"
  | "yoga-studio"
  | "podcast-studio"
  | "art-gallery"
  | "rooftop-garden"
  | "rooftop-bar"
  | "ev-charger"
  | "cinema"
  | "party-hall"
  | "cathedral"
  | "metro"
  // Underground families (Phase 3.4)
  | "speakeasy"
  | "wine-cellar"
  | "boiler-room"
  | "workshop"
  | "laundry"
  | "parking"
  | "storage";

/**
 * Roles within a family. Not every family uses every role — the renderer
 * spec declares which roles it expects per kind.
 */
export type AssetRole =
  | "wall"
  | "floor"
  | "window_strip"
  | "back_prop"
  | "hero"
  | "fg_prop"
  | "light_overlay"
  // service-family specific roles
  | "lobby_desk"
  | "elevator_doors"
  | "stairs"
  | "security_desk"
  | "housekeeping_cart"
  // family-specific hero aliases (kept for naming clarity in the asset folder)
  | "desk_cluster"
  | "kitchen_block"
  | "sofa_living"
  | "bathroom_block"
  | "shelf_wall"
  | "checkout_counter"
  | "glass_front"
  | "display_table"
  | "table_group"
  | "bar_counter"
  | "kitchen_backwall"
  | "pendant_lamps"
  | "rack_wall"
  | "boxes_stack"
  | "forklift"
  | "loading_door"
  | "floor_markings"
  | "treadmill_row"
  | "weight_machine"
  | "mirror_wall"
  | "exercise_bike"
  | "rowing_machine"
  | "dumbbell_rack"
  | "logo_wall"
  | "plant"
  | "wall_collab"
  | "library_globe"
  | "bamboo_plant"
  | "gallery_plant"
  | "xray_viewer"
  | "foam_wall"
  | "on_air_sign"
  | "vertical_garden"
  | "chalkboard_menu"
  | "cinema_poster"
  | "cocktail_table"
  | "hanging_plants"
  | "flower_bed"
  | "hanging_garden"
  | "lobby_art"
  | "disco_ball"
  | "dance_floor"
  | "vip_booth"
  | "chandelier"
  | "organ"
  | "wedding_arch"
  | "bouncer"
  | "crowd_silhouette"
  | "choir_stalls"
  | "votive_candles"
  | "heraldic_banner"
  | "aisle_carpet"
  // Underground roles (Phase 3.4)
  | "backbar_bottles"
  | "copper_bar"
  | "neon_open_sign"
  | "wine_rack_x"
  | "oak_barrel"
  | "candelabra"
  | "boiler_tank"
  | "pipe_array"
  | "coal_pile"
  | "pegboard_tools"
  | "workbench_vise"
  | "washer_row"
  | "linen_basket"
  | "parked_cars_row"
  | "parking_p_sign"
  | "storage_rack"
  // Underground density-pass accents (Phase 3.4.2)
  | "cocktail_glasses"
  | "wine_crates"
  | "tool_chest"
  | "ironing_board"
  | "oil_drum"
  | "pallet_jack"
  // Underground bar-vibe & atmosphere upgrade (Phase 3.4.3)
  | "bar_stools"
  | "booth_seat"
  | "wine_tasting_table";

/** Eagerly resolve URLs (not the binary). Vite emits hashed prod URLs. */
const ASSET_URLS = import.meta.glob("../assets/rooms/**/*.png", {
  eager: true,
  query: "?url",
  import: "default",
}) as Record<string, string>;

interface ParsedKey {
  family: AssetFamily;
  role: string;
  variant: string;
}

/**
 * Parse `../assets/rooms/office/desk_cluster_01.png`
 * into `{ family: "office", role: "desk_cluster", variant: "01" }`.
 *
 * Returns null on names we don't recognize (e.g. `.gitkeep`, README).
 */
function parseKey(key: string): ParsedKey | null {
  const m = key.match(/\/assets\/rooms\/([^/]+)\/([a-z_]+)_(\d+)\.png$/);
  if (!m) return null;
  const [, family, role, variant] = m;
  if (!family || !role || !variant) return null;
  return { family: family as AssetFamily, role, variant };
}

/**
 * Manifest: family → role → variants[] → url. Built once at module load
 * so callers can synchronously query "do we have at least one variant
 * of role X for family Y?".
 */
const MANIFEST: Partial<Record<AssetFamily, Partial<Record<string, Record<string, string>>>>> = {};
for (const [key, url] of Object.entries(ASSET_URLS)) {
  const parsed = parseKey(key);
  if (!parsed) continue;
  const fam = (MANIFEST[parsed.family] ??= {});
  const role = (fam[parsed.role] ??= {});
  role[parsed.variant] = url;
}

/** Did anyone drop sprites into this family folder yet? */
export function familyHasAssets(family: AssetFamily): boolean {
  const fam = MANIFEST[family];
  if (!fam) return false;
  for (const role in fam) {
    const variants = fam[role];
    if (variants && Object.keys(variants).length > 0) return true;
  }
  return false;
}

/** Does this family have at least one variant of the given role? */
export function hasRole(family: AssetFamily, role: string): boolean {
  const variants = MANIFEST[family]?.[role];
  return !!variants && Object.keys(variants).length > 0;
}

/**
 * Resolve `(family, role, seed)` → URL. Variant selection is deterministic
 * per `seed` so the same `room.id` always picks the same variant — required
 * for save/load stability and so deterministic per-instance variation is
 * preserved when the user re-opens a save.
 */
export function pickAssetUrl(family: AssetFamily, role: string, seed: number): string | null {
  const variants = MANIFEST[family]?.[role];
  if (!variants) return null;
  const keys = Object.keys(variants).sort();
  if (keys.length === 0) return null;
  const key = keys[Math.abs(seed | 0) % keys.length];
  return key ? variants[key] ?? null : null;
}

/**
 * Render-ready (auto-cropped) textures by URL. We keep these ourselves
 * rather than in Pixi's cache: `Assets.cache.get(url)` prints a warning on
 * miss (expected during the warm-up window), and overwriting a cache entry
 * with the cropped texture prints "[Cache] already has key". Pixi's cache
 * keeps the original, uncropped texture that `Assets.load` produced.
 */
const textures = new Map<string, Texture>();

/** In-flight warm-ups, so concurrent callers share one load + crop pass. */
const warming = new Map<AssetFamily, Promise<void>>();

/**
 * Returns a Texture *if it's already loaded*. Used during the synchronous
 * render path: if the texture isn't ready yet, we render the vector
 * fallback for one frame and the next frame will pick up the loaded
 * texture (warmFamily having resolved in the meantime).
 */
export function getCachedTexture(url: string): Texture | null {
  return textures.get(url) ?? null;
}

/**
 * Background-load every variant of every role for the given family.
 * Idempotent — subsequent calls are no-ops once textures are loaded.
 *
 * Call this when a room of `family`'s kind is first observed (e.g. on
 * scene init and after each `redrawRooms()`). Concurrent calls for the
 * same family share one in-flight promise.
 */
export function warmFamily(family: AssetFamily): Promise<void> {
  let pending = warming.get(family);
  if (!pending) {
    pending = loadFamily(family).finally(() => warming.delete(family));
    warming.set(family, pending);
  }
  return pending;
}

async function loadFamily(family: AssetFamily): Promise<void> {
  const fam = MANIFEST[family];
  if (!fam) return;
  const urls: string[] = [];
  for (const role in fam) {
    const variants = fam[role];
    if (!variants) continue;
    for (const v in variants) {
      const url = variants[v];
      if (url && !textures.has(url)) urls.push(url);
    }
  }
  if (urls.length === 0) return;
  await Assets.load(urls);
  for (const url of urls) {
    const tex = Assets.get(url);
    if (tex instanceof Texture) textures.set(url, autoCropTexture(tex));
  }
}

/**
 * Tighten the texture frame to its visible alpha bounding box.
 *
 * PixelLab returns square images (e.g. 192×192) with the visible content
 * centered on transparent margins. If we leave the texture at its full
 * source size, `Sprite.anchor.set(0.5, 1)` (used for hero-centered and
 * fg-corner placements) puts the IMAGE bottom on the floor — not the
 * visible content's bottom — so sprites visibly float above the floor.
 *
 * This routine reads the loaded image's pixels once, finds the smallest
 * rectangle that contains all alpha > threshold, and assigns it as the
 * texture's `frame`. Anchors then operate on the visible content directly.
 *
 * Cost: one canvas blit + one getImageData per asset, run once during the
 * family warm-up. Returns `tex` unchanged if the source isn't a 2D image
 * (e.g. video) or is already tight.
 */
function autoCropTexture(tex: Texture): Texture {
  const source = tex.source;
  const w = source.width;
  const h = source.height;
  if (w === 0 || h === 0) return tex;

  // Pixi v8 stores the loaded ImageBitmap / HTMLImageElement on
  // `source.resource`. Cast carefully — anything that isn't drawable to a
  // 2D context (video, etc.) we just skip.
  const resource = (source as unknown as { resource: unknown }).resource;
  if (
    !(resource instanceof HTMLImageElement) &&
    !(resource instanceof HTMLCanvasElement) &&
    !(typeof ImageBitmap !== "undefined" && resource instanceof ImageBitmap)
  ) {
    return tex;
  }

  let canvas: HTMLCanvasElement;
  try {
    canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return tex;
    ctx.drawImage(resource as CanvasImageSource, 0, 0);
    const data = ctx.getImageData(0, 0, w, h).data;

    let minX = w, minY = h, maxX = -1, maxY = -1;
    // Threshold of 12 ignores faint anti-aliased halos that PixelLab leaves
    // around its objects — those would otherwise prevent any cropping.
    const ALPHA_THRESHOLD = 12;
    for (let y = 0; y < h; y++) {
      const rowBase = y * w * 4 + 3;
      for (let x = 0; x < w; x++) {
        if (data[rowBase + x * 4]! > ALPHA_THRESHOLD) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return tex; // fully transparent

    const cropW = maxX - minX + 1;
    const cropH = maxY - minY + 1;
    // Skip if already tight (within 5% on both axes — this is the case for
    // wall-tile / floor textures even if we ever generated them).
    if (cropW >= w * 0.95 && cropH >= h * 0.95) return tex;

    // Pixi v8's `Texture.frame` is read-only after construction. To rebase
    // the visible content we build a NEW Texture sharing the same source
    // but with a tight frame.
    return new Texture({
      source: tex.source,
      frame: new Rectangle(minX, minY, cropW, cropH),
    });
  } catch {
    // Cross-origin or context creation failed — leave the texture as-is.
    // The sprite will still render, just with the original padding.
    return tex;
  }
}

export interface AssetEntry {
  family: AssetFamily;
  role: string;
  variant: string;
  url: string;
}

/**
 * Flat listing of every PNG known to the manifest, sorted by
 * (family, role, variant). Used by the dev-only Showroom to display
 * each raw asset alongside its in-room composition for QA review.
 */
export function listAssets(): AssetEntry[] {
  const out: AssetEntry[] = [];
  for (const family in MANIFEST) {
    const fam = MANIFEST[family as AssetFamily];
    if (!fam) continue;
    for (const role in fam) {
      const variants = fam[role];
      if (!variants) continue;
      for (const variant in variants) {
        const url = variants[variant];
        if (!url) continue;
        out.push({ family: family as AssetFamily, role, variant, url });
      }
    }
  }
  out.sort((a, b) =>
    a.family === b.family
      ? a.role === b.role
        ? a.variant.localeCompare(b.variant)
        : a.role.localeCompare(b.role)
      : a.family.localeCompare(b.family),
  );
  return out;
}

/** Force-load every asset's texture. Used by Showroom raw-asset gallery. */
export async function warmAll(): Promise<void> {
  const families = new Set<AssetFamily>();
  for (const family in MANIFEST) families.add(family as AssetFamily);
  await Promise.all([...families].map((f) => warmFamily(f)));
}
