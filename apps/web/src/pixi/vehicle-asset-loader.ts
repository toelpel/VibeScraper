/**
 * Loads vehicle PNGs from `apps/web/src/assets/vehicles/*.png` via Vite's
 * `import.meta.glob`. Mirrors the design of `room-asset-loader.ts` but with
 * a flat folder layout (no families) and per-asset metadata for the
 * vehicle simulation (display length, type tag).
 *
 * All vehicle sprites face RIGHT by default. The street-life renderer
 * handles left-going vehicles by flipping the sprite via `scale.x = -1`.
 */

import { Assets, Rectangle, Texture } from "pixi.js";

/** What gameplay-meaningful kind of vehicle this asset represents. */
export type VehicleKind =
  | "sedan"
  | "taxi"
  | "bus"
  | "delivery_van"
  | "ambulance"
  | "sports_car"
  | "hatchback"
  | "pickup_truck"
  | "motorcycle"
  | "food_truck";

export interface VehicleAsset {
  /** File-name slug (e.g. "sedan_red_01"). */
  id: string;
  /** Asset URL (resolved by Vite at build time). */
  url: string;
  /** Gameplay kind — drives spawn weighting and emergency-flasher logic. */
  kind: VehicleKind;
  /**
   * Display length in world pixels. The renderer uses this to scale the
   * sprite, so vehicles all read at a consistent street-relative size
   * regardless of source PNG dimensions.
   */
  displayLen: number;
}

const ASSET_URLS = import.meta.glob("../assets/vehicles/*.png", {
  eager: true,
  query: "?url",
  import: "default",
}) as Record<string, string>;

/**
 * Per-asset metadata. Filename → kind + length. Filenames must follow the
 * pattern `<kind>_<descriptor>_<variant>.png` so we can map them by prefix.
 *
 * Display lengths are tuned to match the street-life renderer's previous
 * vector-graphics dimensions (sedan ≈ 18 px, bus ≈ 30 px, van ≈ 22 px) so
 * the swap-over doesn't visibly change vehicle scale.
 */
// Display sizes — bumped twice from the original procedural-graphics
// era (+20% then another +15%) so cars read clearly at typical play
// zoom. Doubles as a rough length hierarchy: motorcycle smallest,
// bus/food_truck largest.
const KIND_LEN: Record<VehicleKind, number> = {
  sedan: 26,
  taxi: 26,
  hatchback: 22,
  sports_car: 27,
  delivery_van: 30,
  bus: 42,
  ambulance: 30,
  pickup_truck: 30,
  motorcycle: 13,
  food_truck: 36,
};

function detectKind(filename: string): VehicleKind | null {
  // Order matters: prefix-match — longer prefixes first so e.g. "food_truck"
  // wins over a hypothetical "food".
  if (filename.startsWith("food_truck")) return "food_truck";
  if (filename.startsWith("pickup_truck")) return "pickup_truck";
  if (filename.startsWith("delivery_van")) return "delivery_van";
  if (filename.startsWith("sports_car")) return "sports_car";
  if (filename.startsWith("motorcycle")) return "motorcycle";
  if (filename.startsWith("hatchback")) return "hatchback";
  if (filename.startsWith("ambulance")) return "ambulance";
  if (filename.startsWith("sedan")) return "sedan";
  if (filename.startsWith("taxi")) return "taxi";
  if (filename.startsWith("bus")) return "bus";
  return null;
}

const ASSETS: VehicleAsset[] = [];
for (const [key, url] of Object.entries(ASSET_URLS)) {
  const m = key.match(/\/vehicles\/([^/]+)\.png$/);
  if (!m) continue;
  const filename = m[1]!;
  const kind = detectKind(filename);
  if (!kind) continue;
  ASSETS.push({ id: filename, url, kind, displayLen: KIND_LEN[kind] });
}

/** Public asset list. Empty until at least one PNG lands. */
export function getVehicleAssets(): readonly VehicleAsset[] {
  return ASSETS;
}

/** Whether the loader has at least one vehicle sprite to render. */
export function hasVehicleAssets(): boolean {
  return ASSETS.length > 0;
}

/**
 * Render-ready (auto-cropped) textures by URL. Kept locally instead of in
 * Pixi's cache — same pattern and reasons as room-asset-loader.
 */
const textures = new Map<string, Texture>();
let warming: Promise<void> | null = null;

export function getCachedVehicleTexture(url: string): Texture | null {
  return textures.get(url) ?? null;
}

/**
 * Load all vehicle textures. Idempotent — concurrent callers share one
 * in-flight load.
 */
export function warmVehicleAssets(): Promise<void> {
  warming ??= loadVehicleAssets().finally(() => (warming = null));
  return warming;
}

async function loadVehicleAssets(): Promise<void> {
  const urls = ASSETS.map((a) => a.url).filter((u) => !textures.has(u));
  if (urls.length === 0) return;
  await Assets.load(urls);
  for (const url of urls) {
    const tex = Assets.get(url);
    if (tex instanceof Texture) textures.set(url, autoCropVehicleTexture(tex));
  }
}

/**
 * Autocrop helper — same pattern as room-asset-loader. Vehicle sprites
 * come back from PixelLab on a square canvas with transparent margins;
 * cropping to the alpha bounding box ensures the visible silhouette
 * lines up with the vehicle's logical position in the simulation.
 */
function autoCropVehicleTexture(tex: Texture): Texture {
  const source = tex.source;
  const w = source.width;
  const h = source.height;
  if (w === 0 || h === 0) return tex;

  const resource = (source as unknown as { resource: unknown }).resource;
  if (
    !(resource instanceof HTMLImageElement) &&
    !(resource instanceof HTMLCanvasElement) &&
    !(typeof ImageBitmap !== "undefined" && resource instanceof ImageBitmap)
  ) {
    return tex;
  }

  try {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return tex;
    ctx.drawImage(resource as CanvasImageSource, 0, 0);
    const data = ctx.getImageData(0, 0, w, h).data;

    let minX = w, minY = h, maxX = -1, maxY = -1;
    // Higher threshold than rooms (12) because vehicle PNGs from PixelLab
    // come with a faint ground shadow under the wheels (alpha ~30-50).
    // Without skipping that shadow, the cropped sprite's "bottom" is the
    // shadow's bottom edge, not the wheel — so when we anchor (0.5, 1) the
    // wheels float slightly above the road. Threshold 80 keeps the actual
    // body+wheels and discards the shadow halo.
    const ALPHA_THRESHOLD = 80;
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
    if (maxX < 0) return tex;
    const cropW = maxX - minX + 1;
    const cropH = maxY - minY + 1;
    if (cropW >= w * 0.95 && cropH >= h * 0.95) return tex;

    return new Texture({
      source: tex.source,
      frame: new Rectangle(minX, minY, cropW, cropH),
    });
  } catch {
    // Cross-origin or context creation failed — leave the texture as-is.
    return tex;
  }
}
