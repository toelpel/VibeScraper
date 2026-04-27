import type { GameState } from "@vibescraper/shared";
import { Application, Container, Graphics } from "pixi.js";

export interface TowerSceneOptions {
  host: HTMLElement;
  state: GameState;
}

export interface TowerScene {
  destroy: () => void;
}

/**
 * Bootstraps the Pixi application and draws the initial tower silhouette:
 * a gradient sky, the ground line, and the lobby room from the game state.
 * This is Phase-0 placeholder rendering — enough to confirm the pipeline works.
 */
export async function createTowerScene(opts: TowerSceneOptions): Promise<TowerScene> {
  const app = new Application();
  await app.init({
    resizeTo: opts.host,
    antialias: true,
    backgroundAlpha: 1,
    backgroundColor: 0x0b1733,
    resolution: window.devicePixelRatio || 1,
    autoDensity: true,
  });
  opts.host.appendChild(app.canvas);

  const world = new Container();
  app.stage.addChild(world);

  const sky = new Graphics();
  const ground = new Graphics();
  const tower = new Container();
  world.addChild(sky, ground, tower);

  const PX_PER_CELL = 48;
  const PX_PER_FLOOR = 56;

  function redraw() {
    const w = app.renderer.width / app.renderer.resolution;
    const h = app.renderer.height / app.renderer.resolution;
    const groundY = h * 0.78;

    sky.clear();
    // vertical gradient-ish sky using stacked bands
    const bands = 40;
    for (let i = 0; i < bands; i++) {
      const t = i / (bands - 1);
      const r = Math.round(0x0b + (0x27 - 0x0b) * t);
      const g = Math.round(0x17 + 0x52 - 0x17 * (1 - t));
      const b = Math.round(0x33 + (0x8a - 0x33) * t);
      const color = (r << 16) | (g << 8) | b;
      sky.rect(0, (groundY * i) / bands, w, groundY / bands + 1).fill({ color });
    }

    ground.clear();
    ground.rect(0, groundY, w, h - groundY).fill({ color: 0x3a2a1a });
    ground.rect(0, groundY - 2, w, 2).fill({ color: 0xf5c451 });

    tower.removeChildren();
    const centerX = w / 2;
    for (const room of opts.state.rooms) {
      const g = new Graphics();
      const roomWidth = PX_PER_CELL; // phase-0: treat all rooms as 1 cell wide
      const x = centerX - roomWidth / 2 + room.x * PX_PER_CELL;
      const y = groundY - (room.floor + 1) * PX_PER_FLOOR;
      g.rect(x, y, roomWidth, PX_PER_FLOOR)
        .fill({ color: 0xf5c451, alpha: 0.92 })
        .stroke({ color: 0x1a1008, width: 2 });
      tower.addChild(g);
    }
  }

  redraw();
  app.renderer.on("resize", redraw);

  const tickerFn = () => {
    // Parallax or idle animations can hook in here later.
  };
  app.ticker.add(tickerFn);

  return {
    destroy: () => {
      app.ticker.remove(tickerFn);
      app.renderer.off("resize", redraw);
      app.canvas.remove();
      app.destroy(false, { children: true });
    },
  };
}
