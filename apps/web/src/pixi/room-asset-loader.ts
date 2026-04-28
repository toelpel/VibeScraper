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

import { Assets, Texture } from "pixi.js";

/** Asset families share a folder; not 1:1 with `RoomKind`. */
export type AssetFamily =
  | "office"
  | "apartment"
  | "shop"
  | "restaurant"
  | "warehouse"
  | "gym"
  | "service";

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
  | "logo_wall"
  | "plant";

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
 * Returns a Texture *if it's already in the Pixi cache*. Used during the
 * synchronous render path: if the texture isn't ready yet, we render the
 * vector fallback for one frame and the next frame will pick up the
 * loaded texture (warmRoomTextures resolved in the meantime).
 */
export function getCachedTexture(url: string): Texture | null {
  const cached = Assets.cache.get(url);
  return cached instanceof Texture ? cached : null;
}

/**
 * Background-load every variant of every role for the given family.
 * Idempotent — subsequent calls are no-ops once textures are cached.
 *
 * Call this when a room of `family`'s kind is first observed (e.g. on
 * scene init and after each `redrawRooms()`). The loader debounces
 * naturally because `Assets.load` deduplicates pending requests.
 */
export async function warmFamily(family: AssetFamily): Promise<void> {
  const fam = MANIFEST[family];
  if (!fam) return;
  const urls: string[] = [];
  for (const role in fam) {
    const variants = fam[role];
    if (!variants) continue;
    for (const v in variants) {
      const url = variants[v];
      if (url) urls.push(url);
    }
  }
  if (urls.length === 0) return;
  await Assets.load(urls);
}
