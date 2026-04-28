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
import { seedFromId } from "./room-variants.js";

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
  | { kind: "hero-centered"; bottomInset: number; maxHeightFrac: number } // centered, scaled to fit
  | { kind: "fg-corner"; corner: "left" | "right"; bottomInset: number; widthFrac: number }
  | { kind: "light-overlay" }; // covers the inner area, additive

interface LayerSpec {
  /** Which container the resulting display object goes into. */
  layer: "wall" | "floor" | "back" | "hero" | "fg" | "light";
  role: string;
  placement: Placement;
  /** Optional alpha — defaults to 1 (or 0.6 for light-overlay). */
  alpha?: number;
}

interface RoomSpriteSpec {
  family: AssetFamily;
  /** Layers in draw order (lowest first). */
  layers: ReadonlyArray<LayerSpec>;
}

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
  office: {
    family: "office",
    layers: [
      { layer: "wall", role: "wall", placement: { kind: "wall-tile" }, alpha: 0.95 },
      { layer: "floor", role: "floor", placement: { kind: "floor-strip", height: 6 } },
      {
        layer: "back",
        role: "window_strip",
        placement: { kind: "window-band", topInset: 4, height: 12 },
        alpha: 0.88,
      },
      {
        layer: "hero",
        role: "desk_cluster",
        placement: { kind: "hero-centered", bottomInset: 6, maxHeightFrac: 0.78 },
      },
      {
        layer: "fg",
        role: "plant",
        placement: { kind: "fg-corner", corner: "right", bottomInset: 6, widthFrac: 0.18 },
      },
      {
        layer: "light",
        role: "light_overlay",
        placement: { kind: "light-overlay" },
        alpha: 0.55,
      },
    ],
  },

  // Recipe stubs for upcoming kinds — uncomment as artwork lands.
  // apartment, shop, restaurant, warehouse, gym, lobby, elevator-shaft,
  // stairs, security, housekeeping. See assets/rooms/README.md for the
  // expected role names per family.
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
    this.lightLayer = new Container();
    this.lightLayer.blendMode = "add";
    this.container.addChild(
      this.shellGfx,
      this.wallLayer,
      this.floorLayer,
      this.backLayer,
      this.heroLayer,
      this.fgLayer,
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
   *  (c) the wall + floor roles both have at least one variant.
   *
   * Otherwise the legacy vector renderer handles this kind. This means
   * shipping the office assets first does NOT break any other room — they
   * keep using the existing pretty vector interiors until artwork arrives.
   */
  function canRender(kind: RoomKind): boolean {
    const spec = ROOM_SPRITE_SPECS[kind];
    if (!spec) return false;
    if (!familyHasAssets(spec.family)) return false;
    return hasRole(spec.family, "wall") && hasRole(spec.family, "floor");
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

    drawShell(node.shellGfx, w, h);

    const inner = {
      x: 1,
      y: ISO_TOP + 2,
      w: w - 1 - ISO_DEPTH,
      h: h - ISO_TOP - 4,
    };
    const seed = seedFromId(room.id);
    composeLayers(node, spec, inner, seed, ctx);
  }

  /**
   * Redraw the shell graphics: outer body rect, soft inner shadow, iso-top
   * highlight, right-wall shadow, outline. This mirrors the early portion
   * of the legacy `drawRoom()` so sprite-rendered and vector-rendered rooms
   * blend together visually at the room boundaries.
   */
  function drawShell(g: Graphics, w: number, h: number) {
    g.clear();
    g.rect(0, 0, w, h).fill({ color: BODY_BASE });
    g.rect(0, h * 0.55, w, h * 0.45).fill({ color: 0x000000, alpha: 0.22 });
    g.rect(0, h - 4, w, 4).fill({ color: 0x000000, alpha: 0.3 });
    g.rect(0, 0, w, ISO_TOP).fill({ color: 0x2a3450, alpha: 0.85 });
    g.rect(w - ISO_DEPTH, ISO_TOP, ISO_DEPTH, h - ISO_TOP).fill({
      color: 0x000000,
      alpha: 0.28,
    });
    g.rect(0, 0, 1, 2).fill({ color: 0x4a5478, alpha: 0.9 });
    g.rect(0, 0, w, h).stroke({ color: 0x050810, width: 1, alpha: 0.9 });
  }

  function composeLayers(
    node: RoomNode,
    spec: RoomSpriteSpec,
    inner: { x: number; y: number; w: number; h: number },
    seed: number,
    _ctx: RoomRenderContext,
  ) {
    for (const ls of spec.layers) {
      const url = pickAssetUrl(spec.family, ls.role, seed);
      if (!url) {
        // Role missing — leave the layer empty, shell will show through.
        clearLayer(node, ls.layer);
        node.boundUrls.delete(ls.role);
        continue;
      }
      const tex = getCachedTexture(url);
      if (!tex) {
        // Texture not loaded yet — skip; warmFamily will resolve and the
        // next redraw will pick it up. Don't clobber any previously bound
        // sprite (fewer pop-in flickers when ctx changes mid-load).
        continue;
      }
      const prevUrl = node.boundUrls.get(ls.role);
      if (prevUrl === url && hasChild(node.layerFor(ls.layer))) {
        // Already mounted — placement may need refresh but texture is fine.
        // For now we re-mount unconditionally; placement is cheap and the
        // inner box rarely changes for a given room.id.
      }
      mountLayer(node, ls, tex, inner);
      node.boundUrls.set(ls.role, url);
    }
  }

  function clearLayer(node: RoomNode, name: LayerSpec["layer"]): void {
    const layer = node.layerFor(name);
    layer.removeChildren().forEach((c) => c.destroy());
  }

  function hasChild(c: Container): boolean {
    return c.children.length > 0;
  }

  function mountLayer(
    node: RoomNode,
    ls: LayerSpec,
    tex: Texture,
    inner: { x: number; y: number; w: number; h: number },
  ) {
    const layer = node.layerFor(ls.layer);
    layer.removeChildren().forEach((c) => c.destroy());

    switch (ls.placement.kind) {
      case "wall-tile": {
        const ts = new TilingSprite({ texture: tex, width: inner.w, height: inner.h });
        ts.position.set(inner.x, inner.y);
        ts.alpha = ls.alpha ?? 1;
        layer.addChild(ts);
        return;
      }
      case "floor-strip": {
        const sh = ls.placement.height;
        const ts = new TilingSprite({ texture: tex, width: inner.w, height: sh });
        ts.position.set(inner.x, inner.y + inner.h - sh);
        ts.alpha = ls.alpha ?? 1;
        layer.addChild(ts);
        return;
      }
      case "window-band": {
        const bh = ls.placement.height;
        const ts = new TilingSprite({ texture: tex, width: inner.w, height: bh });
        ts.position.set(inner.x, inner.y + ls.placement.topInset);
        ts.alpha = ls.alpha ?? 1;
        layer.addChild(ts);
        return;
      }
      case "hero-centered": {
        const sp = new Sprite(tex);
        const maxH = inner.h * ls.placement.maxHeightFrac;
        const scale = Math.min(maxH / tex.height, inner.w / tex.width);
        sp.scale.set(scale);
        sp.anchor.set(0.5, 1);
        sp.position.set(
          inner.x + inner.w / 2,
          inner.y + inner.h - ls.placement.bottomInset,
        );
        sp.alpha = ls.alpha ?? 1;
        layer.addChild(sp);
        return;
      }
      case "fg-corner": {
        const sp = new Sprite(tex);
        const targetW = inner.w * ls.placement.widthFrac;
        const scale = targetW / tex.width;
        sp.scale.set(scale);
        sp.anchor.set(ls.placement.corner === "right" ? 1 : 0, 1);
        const px = ls.placement.corner === "right"
          ? inner.x + inner.w - 2
          : inner.x + 2;
        sp.position.set(px, inner.y + inner.h - ls.placement.bottomInset);
        sp.alpha = ls.alpha ?? 1;
        layer.addChild(sp);
        return;
      }
      case "light-overlay": {
        const sp = new Sprite(tex);
        sp.width = inner.w;
        sp.height = inner.h;
        sp.position.set(inner.x, inner.y);
        sp.alpha = ls.alpha ?? 0.6;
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
