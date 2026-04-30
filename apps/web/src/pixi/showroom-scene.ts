/**
 * Dev-only asset showroom scene.
 *
 * Renders every `RoomKind` in a grid: rows = kinds, columns = deterministic
 * variants. Each cell uses the *exact same* render path the live game would
 * use for that kind — sprite-composed via `room-sprite-renderer` if the
 * family has assets, otherwise vector via `drawRoom`. State (day phase,
 * occupancy) is injected uniformly so every cell is comparable side-by-side.
 *
 * Reachable via `#showroom` in dev. Stripped from prod builds (the
 * `ShowroomScreen.vue` import only resolves under `import.meta.env.DEV`).
 *
 * Why one sprite-renderer instance per cell: the renderer parents all rooms
 * it owns to a single `parent` container, and we want each room positioned
 * inside its own cell sub-tree. Multiple renderers is the simplest way —
 * they're lightweight (a Map + a function), and the asset loader's caches
 * are module-global so warm-up cost is paid exactly once per family.
 */

import { CELL_PX, FLOOR_PX, ROOM_SPECS, type PlacedRoom, type RoomKind } from "@vibescraper/shared";
import { Application, Container, Graphics, Text } from "pixi.js";
import { drawRoom } from "./room-renderer";
import { createRoomSpriteRenderer, type RoomSpriteRenderer } from "./room-sprite-renderer";

/** Order rooms appear in the showroom grid. Roughly: most-used first. */
const KIND_ORDER: RoomKind[] = [
  "lobby",
  "office",
  "coworking",
  "condo",
  "hotel",
  "cafe",
  "restaurant",
  "shop",
  "gym",
  "library",
  "clinic",
  "yoga-studio",
  "podcast-studio",
  "art-gallery",
  "rooftop-bar",
  "rooftop-garden",
  "data-center",
  "ev-charger",
  "warehouse",
  "housekeeping",
  "security",
  "stairs",
  "elevator-shaft",
  "cinema",
  "party-hall",
  "metro",
  "cathedral",
  // Untergrund — gruppiert ans Ende, damit der Showroom sie als eigenen Block
  // zeigt. Render-Floor bleibt 0; das `isUnderground`-Flag wird im Showroom-
  // Pfad nicht gesetzt, daher rendern sie hell wie alle anderen Mockups.
  "parking",
  "storage",
  "boiler-room",
  "workshop",
  "laundry",
  "speakeasy",
  "wine-cellar",
];

export interface ShowroomState {
  /** 0 = midnight, 0.5 = noon, 1 = next midnight. */
  dayPhase: number;
  /** Per-room occupancy 0..1 — drives lit windows, avatar density hints. */
  occupancy: number;
  /** Number of variants per kind to render side-by-side. */
  variantCount: number;
  /** If non-null, render only these kinds. */
  kindFilter: ReadonlySet<RoomKind> | null;
  /** Force every kind to render via vector path (skip sprites entirely). */
  forceVector: boolean;
}

export interface ShowroomScene {
  /** Apply a new state and redraw. */
  update(state: ShowroomState): void;
  /** Total content height in CSS pixels (for the host's scroll container). */
  contentHeight(): number;
  /** Tear everything down. */
  destroy(): void;
}

export interface ShowroomSceneOptions {
  host: HTMLElement;
  initial: ShowroomState;
}

/** Visual-spacing constants — tuned for readability at 1× zoom. */
const ROW_LABEL_W = 200;
const CELL_GAP_X = 18;
const ROW_GAP_Y = 28;
const ROW_PAD_TOP = 6;
const ROW_LABEL_Y_OFFSET = -2;
const CELL_LABEL_GAP = 4;
const PAGE_PAD = 32;
const STAGE_W_FALLBACK = 1600;

interface CellHandle {
  /** Cell root, positioned at the cell's stage-space top-left. */
  container: Container;
  /** Inner holder shifted by +cellH so room top-left maps to (0,0). */
  roomHolder: Container;
  /** Bottom label ("#1", "#2", …). */
  cellLabel: Text;
  /** Vector path uses its own Graphics; sprite path uses spriteRenderer. */
  vectorGfx: Graphics | null;
  /** Sprite renderer scoped to this cell (null on vector cells). */
  spriteRenderer: RoomSpriteRenderer | null;
  /** Synthetic room id — feeds the variant-selection seed. */
  roomId: string;
  kind: RoomKind;
  variantIndex: number;
  usesSprites: boolean;
}

function drawCheckerBackground(g: Graphics, w: number, h: number) {
  g.clear();
  g.rect(0, 0, w, h).fill({ color: 0x0e1118 });
  const step = 32;
  for (let x = 0; x <= w; x += step) {
    g.rect(x, 0, 1, h).fill({ color: 0x1c2230, alpha: 0.55 });
  }
  for (let y = 0; y <= h; y += step) {
    g.rect(0, y, w, 1).fill({ color: 0x1c2230, alpha: 0.55 });
  }
}

export async function createShowroomScene(opts: ShowroomSceneOptions): Promise<ShowroomScene> {
  const app = new Application();
  // Don't use `resizeTo` — we want the canvas tall enough to contain the
  // entire grid, then let the surrounding scrollable host handle the
  // overflow. resizeTo would clip content past the host's viewport.
  await app.init({
    background: "#0e1118",
    antialias: true,
    autoDensity: true,
    resolution: Math.min(2, window.devicePixelRatio || 1),
    width: Math.max(800, opts.host.clientWidth),
    height: 600, // placeholder; updated to totalHeight after layout
  });
  // Make the canvas span the full host width and let height drive the scroll.
  app.canvas.style.display = "block";
  app.canvas.style.width = "100%";
  opts.host.appendChild(app.canvas);

  const root = new Container();
  app.stage.addChild(root);

  const bg = new Graphics();
  app.stage.addChildAt(bg, 0);

  let lastState: ShowroomState | null = null;

  /**
   * Resize the canvas to (host width, totalHeight). Called after every
   * layout pass so the surrounding `overflow: auto` host gets a correctly-
   * sized scroll target. With `autoDensity: true`, `renderer.resize` takes
   * CSS-pixel dimensions and Pixi multiplies by resolution internally.
   */
  function fitCanvas(height: number) {
    const w = Math.max(800, opts.host.clientWidth);
    const h = Math.max(400, Math.ceil(height));
    app.renderer.resize(w, h);
  }

  // Watch for host-width changes (window resize, sidebar collapses, etc.)
  // and rerun the layout so cells reflow within the new width.
  const ro = new ResizeObserver(() => {
    if (lastState) update(lastState);
  });
  ro.observe(opts.host);

  const rowLabels: Text[] = [];
  const cells: CellHandle[] = [];
  let totalHeight = 0;

  /**
   * Probe whether a kind would use the sprite path. We need this *before*
   * we instantiate a renderer, so we use a one-shot disposable renderer.
   * Cheap — `canRender` only inspects the static manifest.
   */
  const probeRenderer = createRoomSpriteRenderer({
    parent: new Container(), // never attached anywhere
  });

  function makeRoom(kind: RoomKind, variantIndex: number): PlacedRoom {
    return {
      id: `showroom-${kind}-${variantIndex}`,
      kind,
      floor: 0,
      x: 0,
    };
  }

  function destroyCells() {
    for (const c of cells) {
      c.spriteRenderer?.destroy();
      c.container.destroy({ children: true });
    }
    cells.length = 0;
    for (const t of rowLabels) t.destroy();
    rowLabels.length = 0;
  }

  function buildLayout(state: ShowroomState) {
    destroyCells();

    let cursorY = PAGE_PAD;
    const kinds = state.kindFilter
      ? KIND_ORDER.filter((k) => state.kindFilter!.has(k))
      : KIND_ORDER;

    for (const kind of kinds) {
      const spec = ROOM_SPECS[kind];
      const cellW = spec.width * CELL_PX;
      const cellH = spec.height * FLOOR_PX;

      const usesSprites = !state.forceVector && probeRenderer.canRender(kind);

      const label = new Text({
        text: `${kind}\n${spec.width}×${spec.height} · ${usesSprites ? "sprite" : "vector"}`,
        style: {
          fill: usesSprites ? 0xf5c451 : 0xc8d0e0,
          fontSize: 12,
          fontFamily: "system-ui, sans-serif",
          lineHeight: 14,
        },
      });
      label.x = PAGE_PAD;
      label.y = cursorY + ROW_PAD_TOP + ROW_LABEL_Y_OFFSET;
      root.addChild(label);
      rowLabels.push(label);

      const rowX0 = PAGE_PAD + ROW_LABEL_W;
      let cellX = rowX0;
      const cellLabelH = 14;
      const rowH = ROW_PAD_TOP + cellH + CELL_LABEL_GAP + cellLabelH;

      for (let v = 0; v < state.variantCount; v++) {
        const cellContainer = new Container();
        cellContainer.x = cellX;
        cellContainer.y = cursorY + ROW_PAD_TOP;
        root.addChild(cellContainer);

        // Both render paths emit content at world (0, -cellH). Shift the
        // holder by +cellH so its content lands at (0, 0) inside the cell.
        const roomHolder = new Container();
        roomHolder.y = cellH;
        cellContainer.addChild(roomHolder);

        let vectorGfx: Graphics | null = null;
        let cellSpriteRenderer: RoomSpriteRenderer | null = null;

        if (usesSprites) {
          cellSpriteRenderer = createRoomSpriteRenderer({
            parent: roomHolder,
            onAssetsReady: () => {
              // When PixelLab textures finish warming, repaint just this
              // cell. Cheap — upsertRoom is idempotent.
              if (lastState && cellSpriteRenderer) {
                cellSpriteRenderer.upsertRoom(makeRoom(kind, v), {
                  dayPhase: lastState.dayPhase,
                  occupancy: lastState.occupancy,
                  elapsed: 0,
                });
              }
            },
          });
        } else {
          vectorGfx = new Graphics();
          roomHolder.addChild(vectorGfx);
        }

        const cellLabel = new Text({
          text: `#${v + 1}`,
          style: {
            fill: 0x6a7388,
            fontSize: 10,
            fontFamily: "system-ui, sans-serif",
          },
        });
        cellLabel.x = 0;
        cellLabel.y = cellH + CELL_LABEL_GAP;
        cellContainer.addChild(cellLabel);

        cells.push({
          container: cellContainer,
          roomHolder,
          cellLabel,
          vectorGfx,
          spriteRenderer: cellSpriteRenderer,
          roomId: `showroom-${kind}-${v}`,
          kind,
          variantIndex: v,
          usesSprites,
        });

        cellX += cellW + CELL_GAP_X;
      }

      cursorY += rowH + ROW_GAP_Y;
    }
    totalHeight = cursorY + PAGE_PAD;
  }

  function renderAll(state: ShowroomState) {
    for (const cell of cells) {
      const room = makeRoom(cell.kind, cell.variantIndex);
      // Untergrund-Räume rendern auch im Showroom mit Untergrund-Beleuchtung,
      // damit sich Speakeasy-Glow + Boiler-Glut + Backbar-Backlight richtig
      // zeigen (sonst wirken sie tagsüber-ausgeblichen).
      const spec = ROOM_SPECS[cell.kind];
      const ctx = {
        dayPhase: state.dayPhase,
        occupancy: state.occupancy,
        elapsed: 0, // frozen — keeps screenshots stable
        isUnderground: spec.requiresUnderground === true,
      };
      if (cell.usesSprites && cell.spriteRenderer) {
        cell.spriteRenderer.upsertRoom(room, ctx);
        cell.spriteRenderer.retain(new Set([cell.roomId]));
      } else if (cell.vectorGfx) {
        cell.vectorGfx.clear();
        drawRoom(cell.vectorGfx, room, ctx);
      }
    }

    fitCanvas(totalHeight);
    const stageW =
      app.canvas.width / app.renderer.resolution || STAGE_W_FALLBACK;
    drawCheckerBackground(bg, stageW, totalHeight);
  }

  function update(state: ShowroomState) {
    const layoutChanged =
      lastState === null ||
      lastState.variantCount !== state.variantCount ||
      lastState.kindFilter !== state.kindFilter ||
      lastState.forceVector !== state.forceVector;
    if (layoutChanged) buildLayout(state);
    renderAll(state);
    lastState = state;
  }

  update(opts.initial);

  return {
    update,
    contentHeight: () => totalHeight,
    destroy: () => {
      ro.disconnect();
      probeRenderer.destroy();
      destroyCells();
      app.destroy(true, { children: true, texture: false });
    },
  };
}
