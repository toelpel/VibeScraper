/**
 * Loads street-decor PNGs from `apps/web/src/assets/street-decor/*.png` via
 * Vite's `import.meta.glob`. Mirrors `vehicle-asset-loader.ts`: a flat folder
 * with per-asset metadata for each kind.
 *
 * All sprites face RIGHT by default. The walker in `street-life.ts` flips
 * left-going pedestrians via `scale.x = -1`. Static decor (trees, lamps,
 * bus stops, benches, hydrants, trash bins, bicycle racks) is symmetric or
 * placed in a single orientation — the cell-driven seeded RNG decides
 * which variant lands per cell.
 */

import { Assets, Rectangle, Texture } from "pixi.js";

/** What kind of street object this asset represents. */
export type DecorKind =
  | "tree"
  | "lamp"
  | "bus_stop"
  | "pedestrian"
  | "bench"
  | "hydrant"
  | "trash_bin"
  | "bicycle_rack";

export type DecorSeason = "all" | "spring" | "summer" | "autumn" | "winter";

export interface DecorAsset {
  /** File-name slug (e.g. "tree_oak_01"). */
  id: string;
  /** Asset URL (resolved by Vite at build time). */
  url: string;
  /** Gameplay kind — drives how the renderer places the sprite. */
  kind: DecorKind;
  /**
   * Season tag inferred from filename. `<kind>_..._winter_NN.png` →
   * "winter"; otherwise "all". The renderer prefers season-specific
   * assets when the current season has any matching variant, and falls
   * back to "all"-tagged assets otherwise (so summer/autumn naturally
   * use the existing greenery without dedicated variants).
   */
  season: DecorSeason;
  /**
   * Display height in world pixels. The renderer scales each sprite so its
   * visible silhouette is this tall. Trees/lamps are anchored bottom-center
   * on the kerb (y=0); pedestrians are anchored bottom-center on the
   * sidewalk lane.
   */
  displayHeight: number;
}

const ASSET_URLS = import.meta.glob("../assets/street-decor/*.png", {
  eager: true,
  query: "?url",
  import: "default",
}) as Record<string, string>;

/**
 * Animation frames live alongside the base asset in the same folder, named
 * `<base-id>__<animName>__f<NN>.png`. Example: a 4-frame walk cycle for
 * `pedestrian_business_01` lands as `pedestrian_business_01__walk__f0.png`
 * through `..._f3.png`. The double underscore makes it impossible for a
 * regular asset filename to collide with this pattern.
 */
const ANIMATION_FRAME_RE = /^(.+)__([a-z0-9]+)__f(\d+)$/;

/**
 * Per-kind display heights tuned so sprites read at the same scale as the
 * old procedural decor. Trees were ~24 px tall in vector form; the new
 * sprites are bumped slightly because the silhouettes carry more detail.
 */
const KIND_HEIGHT: Record<DecorKind, number> = {
  tree: 28,
  lamp: 34,
  bus_stop: 22,
  pedestrian: 11,
  bench: 8,
  hydrant: 9,
  trash_bin: 9,
  bicycle_rack: 10,
};

function detectKind(filename: string): DecorKind | null {
  // Order matters: longest prefix first.
  if (filename.startsWith("bicycle_rack")) return "bicycle_rack";
  if (filename.startsWith("trash_bin")) return "trash_bin";
  if (filename.startsWith("bus_stop")) return "bus_stop";
  if (filename.startsWith("pedestrian")) return "pedestrian";
  if (filename.startsWith("hydrant")) return "hydrant";
  if (filename.startsWith("bench")) return "bench";
  if (filename.startsWith("tree")) return "tree";
  if (filename.startsWith("lamp")) return "lamp";
  return null;
}

function detectSeason(filename: string): DecorSeason {
  if (filename.includes("_winter_")) return "winter";
  if (filename.includes("_autumn_")) return "autumn";
  if (filename.includes("_spring_")) return "spring";
  if (filename.includes("_summer_")) return "summer";
  return "all";
}

const ASSETS: DecorAsset[] = [];
/**
 * Per-base-asset animation registry. Maps `baseId → animName → ordered URLs`.
 * Populated at load-time; resolved to Texture[] lazily after `Assets.load`
 * runs in `warmDecorAssets`.
 */
const ANIMATION_URLS: Map<string, Map<string, string[]>> = new Map();

for (const [key, url] of Object.entries(ASSET_URLS)) {
  const m = key.match(/\/street-decor\/([^/]+)\.png$/);
  if (!m) continue;
  const filename = m[1]!;

  // Animation frame? Slot it into the registry rather than the main
  // ASSETS list — we don't want frames showing up as standalone props.
  const animMatch = filename.match(ANIMATION_FRAME_RE);
  if (animMatch) {
    const [, baseId, animName, frameStr] = animMatch;
    const frameIdx = Number.parseInt(frameStr!, 10);
    const baseMap = ANIMATION_URLS.get(baseId!) ?? new Map<string, string[]>();
    const frames = baseMap.get(animName!) ?? [];
    frames[frameIdx] = url;
    baseMap.set(animName!, frames);
    ANIMATION_URLS.set(baseId!, baseMap);
    continue;
  }

  const kind = detectKind(filename);
  if (!kind) continue;
  ASSETS.push({
    id: filename,
    url,
    kind,
    season: detectSeason(filename),
    displayHeight: KIND_HEIGHT[kind],
  });
}

/** All loaded decor assets. Empty until at least one PNG lands. */
export function getDecorAssets(): readonly DecorAsset[] {
  return ASSETS;
}

/** Filter by kind for renderer consumers. */
export function getDecorAssetsByKind(kind: DecorKind): readonly DecorAsset[] {
  return ASSETS.filter((a) => a.kind === kind);
}

/**
 * Pick the asset pool for a given kind in the current season. Prefers
 * season-specific variants if any exist for this kind; otherwise returns
 * all season-agnostic assets. Empty array means "no asset, use procedural
 * fallback" — the renderer is responsible for that branch.
 */
export function getDecorAssetsForSeason(
  kind: DecorKind,
  season: DecorSeason,
): readonly DecorAsset[] {
  const all = ASSETS.filter((a) => a.kind === kind);
  if (season === "all") return all;
  const seasonal = all.filter((a) => a.season === season);
  if (seasonal.length > 0) return seasonal;
  return all.filter((a) => a.season === "all");
}

export function hasDecorAssets(): boolean {
  return ASSETS.length > 0;
}

/**
 * Render-ready (auto-cropped) textures by URL. Kept locally instead of in
 * Pixi's cache — same pattern and reasons as room-asset-loader.
 */
const textures = new Map<string, Texture>();
let warming: Promise<void> | null = null;

export function getCachedDecorTexture(url: string): Texture | null {
  return textures.get(url) ?? null;
}

/**
 * Load all decor textures (including animation frames). Idempotent —
 * concurrent callers (game scene + street life) share one in-flight load.
 *
 * Cropping strategy:
 *   - **Standalone assets** (no animation): each PNG gets its own tight
 *     alpha-bbox crop (legacy behavior, unchanged).
 *   - **Animation groups** (base + N frames): all frames in the group are
 *     cropped to the *union* of their per-frame alpha-bboxes. This is the
 *     critical fix for walk-cycle flicker: PixelLab's per-frame poses
 *     have slightly different vertical extents, so independent crops
 *     produce textures of different sizes — the renderer's `targetH /
 *     texture.height` scale factor then jitters per frame, which the
 *     player sees as the figure pulsing in size. Sharing a single bbox
 *     keeps every frame identical-sized so the cycle reads as smooth
 *     limb motion only.
 */
export function warmDecorAssets(): Promise<void> {
  warming ??= loadDecorAssets().finally(() => (warming = null));
  return warming;
}

async function loadDecorAssets(): Promise<void> {
  const baseUrls = ASSETS.map((a) => a.url);
  const animUrls: string[] = [];
  for (const baseMap of ANIMATION_URLS.values()) {
    for (const frames of baseMap.values()) {
      for (const url of frames) {
        if (url) animUrls.push(url);
      }
    }
  }
  const urls = [...baseUrls, ...animUrls].filter((u) => !textures.has(u));
  if (urls.length === 0) return;
  await Assets.load(urls);

  // Register the uncropped textures first; the crop passes below replace
  // them in `textures` where a tighter frame applies.
  for (const url of urls) {
    const tex = Assets.get(url);
    if (tex instanceof Texture) textures.set(url, tex);
  }

  // Build the set of URLs that belong to an animation group. For each
  // group we'll do a shared-bbox crop instead of per-asset.
  const grouped = new Set<string>();
  for (const [baseId, baseMap] of ANIMATION_URLS.entries()) {
    const baseAsset = ASSETS.find((a) => a.id === baseId);
    for (const [, frames] of baseMap.entries()) {
      const groupUrls: string[] = [];
      if (baseAsset) groupUrls.push(baseAsset.url);
      for (const url of frames) {
        if (url) groupUrls.push(url);
      }
      cropTexturesToUnionBbox(groupUrls);
      for (const u of groupUrls) grouped.add(u);
    }
  }

  // Standalone (un-grouped) assets get the per-PNG tight crop.
  for (const url of urls) {
    if (grouped.has(url)) continue;
    autoCropDecorTexture(url);
  }
}

/**
 * Get the ordered Texture[] for a named animation on a given base asset,
 * or null if no such animation exists yet (frames missing or still
 * loading). The renderer's frame cycler uses this; if it's null, the
 * walker falls back to the static base sprite.
 */
export function getPedestrianAnimation(
  baseId: string,
  animName: string,
): Texture[] | null {
  const baseMap = ANIMATION_URLS.get(baseId);
  if (!baseMap) return null;
  const urls = baseMap.get(animName);
  if (!urls || urls.length === 0) return null;
  const frames: Texture[] = [];
  for (const url of urls) {
    if (!url) return null; // gap in frame indices — treat as not ready
    const tex = getCachedDecorTexture(url);
    if (!tex) return null;
    frames.push(tex);
  }
  return frames;
}

interface AlphaBbox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  srcW: number;
  srcH: number;
}

/**
 * Read pixels from a loaded texture's source canvas/image and return the
 * tight alpha bbox. Threshold matches `autoCropDecorTexture`. Returns
 * null when no opaque pixel is found or the source can't be drawn into
 * a 2D canvas (cross-origin, missing resource, etc.).
 */
function computeAlphaBbox(url: string): AlphaBbox | null {
  const tex = Assets.get(url);
  if (!(tex instanceof Texture)) return null;
  const source = tex.source;
  const srcW = source.width;
  const srcH = source.height;
  if (srcW === 0 || srcH === 0) return null;

  const resource = (source as unknown as { resource: unknown }).resource;
  if (
    !(resource instanceof HTMLImageElement) &&
    !(resource instanceof HTMLCanvasElement) &&
    !(typeof ImageBitmap !== "undefined" && resource instanceof ImageBitmap)
  ) {
    return null;
  }

  try {
    const canvas = document.createElement("canvas");
    canvas.width = srcW;
    canvas.height = srcH;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(resource as CanvasImageSource, 0, 0);
    const data = ctx.getImageData(0, 0, srcW, srcH).data;

    let minX = srcW, minY = srcH, maxX = -1, maxY = -1;
    const ALPHA_THRESHOLD = 80;
    for (let y = 0; y < srcH; y++) {
      const rowBase = y * srcW * 4 + 3;
      for (let x = 0; x < srcW; x++) {
        if (data[rowBase + x * 4]! > ALPHA_THRESHOLD) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return null;
    return { minX, minY, maxX, maxY, srcW, srcH };
  } catch {
    return null;
  }
}

/**
 * Apply a shared crop rectangle (the union of per-frame alpha bboxes) to
 * every URL in an animation group. Each frame ends up with identical
 * texture dimensions so the renderer's `targetH / texture.height` scale
 * stays constant across the cycle — no per-frame size jitter.
 *
 * Frames that all have **near-identical** bboxes already (e.g. trees,
 * stationary objects accidentally bundled into a group) get a tight
 * crop just like the standalone path; the shared bbox only widens
 * meaningfully for actual motion cycles.
 */
function cropTexturesToUnionBbox(urls: readonly string[]): void {
  if (urls.length === 0) return;
  const bboxes: AlphaBbox[] = [];
  for (const url of urls) {
    const bb = computeAlphaBbox(url);
    if (bb) bboxes.push(bb);
  }
  if (bboxes.length === 0) return;

  // Ensure all bboxes share the source dimensions; bail if not (mixed-
  // size bundles can't share a single bbox safely).
  const first = bboxes[0]!;
  const { srcW, srcH } = first;
  for (const bb of bboxes) {
    if (bb.srcW !== srcW || bb.srcH !== srcH) return;
  }

  let minX = srcW, minY = srcH, maxX = -1, maxY = -1;
  for (const bb of bboxes) {
    if (bb.minX < minX) minX = bb.minX;
    if (bb.minY < minY) minY = bb.minY;
    if (bb.maxX > maxX) maxX = bb.maxX;
    if (bb.maxY > maxY) maxY = bb.maxY;
  }
  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  // Same "barely cropping anything" guard as the per-asset path.
  if (cropW >= srcW * 0.95 && cropH >= srcH * 0.95) return;

  for (const url of urls) {
    const tex = Assets.get(url);
    if (!(tex instanceof Texture)) continue;
    const cropped = new Texture({
      source: tex.source,
      frame: new Rectangle(minX, minY, cropW, cropH),
    });
    textures.set(url, cropped);
  }
}

/**
 * Same alpha-bbox autocrop as vehicle-asset-loader. Keeps the visible
 * silhouette's bottom snapped to the placement Y when sprites use
 * anchor (0.5, 1).
 */
function autoCropDecorTexture(url: string): void {
  const tex = Assets.get(url);
  if (!(tex instanceof Texture)) return;
  const source = tex.source;
  const w = source.width;
  const h = source.height;
  if (w === 0 || h === 0) return;

  const resource = (source as unknown as { resource: unknown }).resource;
  if (
    !(resource instanceof HTMLImageElement) &&
    !(resource instanceof HTMLCanvasElement) &&
    !(typeof ImageBitmap !== "undefined" && resource instanceof ImageBitmap)
  ) {
    return;
  }

  try {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(resource as CanvasImageSource, 0, 0);
    const data = ctx.getImageData(0, 0, w, h).data;

    let minX = w, minY = h, maxX = -1, maxY = -1;
    // Same threshold as vehicles (80) — PixelLab consistent-style assets
    // come back with faint shadow halos under the silhouette; cropping at
    // 80 keeps the body and discards the halo so anchor (0.5, 1) snaps
    // the actual feet/base to the kerb.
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
    if (maxX < 0) return;
    const cropW = maxX - minX + 1;
    const cropH = maxY - minY + 1;
    if (cropW >= w * 0.95 && cropH >= h * 0.95) return;

    const cropped = new Texture({
      source: tex.source,
      frame: new Rectangle(minX, minY, cropW, cropH),
    });
    textures.set(url, cropped);
  } catch {
    // Cross-origin or context creation failed — leave the texture as-is.
  }
}
