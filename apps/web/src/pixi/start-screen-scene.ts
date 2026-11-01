import {
  Application,
  BlurFilter,
  Container,
  Graphics,
  NoiseFilter,
  type Ticker,
} from "pixi.js";
import { releaseFilterBindGroup } from "./filters.js";

export interface StartScreenSceneOptions {
  host: HTMLElement;
}

export interface StartScreenScene {
  destroy: () => void;
}

interface WindowSpec {
  x: number;
  y: number;
  w: number;
  h: number;
  phase: number;
  speed: number;
  on: boolean;
  color: number;
  brightness: number;
}

interface CloudSpec {
  sprite: Graphics;
  speed: number;
}

interface HeadlightSpec {
  x: number;
  y: number;
  speed: number;
  len: number;
}

/**
 * Cinematic animated night-skyline for the start screen.
 *
 * Composition (back to front):
 *   sky gradient → stars → moon + halo → far city (blurred) → haze layer →
 *   mid city → clouds → hero tower (with pilasters, crown, windows, beacon) →
 *   ground with street and cars → vignette → grain overlay.
 *
 * Building silhouettes are rebuilt once per resize; per-frame work only animates
 * window brightness, cloud positions, beacon pulse and headlight scroll.
 */
export async function createStartScreenScene(
  opts: StartScreenSceneOptions,
): Promise<StartScreenScene> {
  const app = new Application();
  const initialW = opts.host.clientWidth || window.innerWidth;
  const initialH = opts.host.clientHeight || window.innerHeight;
  await app.init({
    width: initialW,
    height: initialH,
    antialias: true,
    backgroundAlpha: 1,
    backgroundColor: 0x06081c,
    resolution: window.devicePixelRatio || 1,
    autoDensity: true,
  });
  opts.host.appendChild(app.canvas);

  const sky = new Graphics();
  const stars = new Graphics();
  const moonHalo = new Graphics();
  const moon = new Graphics();
  const farBuildings = new Graphics();
  const farWindowsGfx = new Graphics();
  const haze = new Graphics();
  const midBuildings = new Graphics();
  const midWindowsGfx = new Graphics();
  const clouds = new Container();
  const heroBuildings = new Graphics();
  const heroWindowsGfx = new Graphics();
  const heroGlow = new Graphics();
  const beacon = new Graphics();
  const ground = new Graphics();
  const street = new Graphics();
  const headlightsGfx = new Graphics();
  const vignette = new Graphics();
  const grain = new Graphics();

  const farGroup = new Container();
  farGroup.addChild(farBuildings, farWindowsGfx);
  const midGroup = new Container();
  midGroup.addChild(midBuildings, midWindowsGfx);
  const heroGroup = new Container();
  heroGroup.addChild(heroGlow, heroBuildings, heroWindowsGfx, beacon);

  app.stage.addChild(
    sky,
    stars,
    moonHalo,
    moon,
    farGroup,
    haze,
    midGroup,
    clouds,
    heroGroup,
    ground,
    street,
    headlightsGfx,
    vignette,
    grain,
  );

  // Apply filters scoped to a single object so filterArea stays in sync.
  farGroup.filters = [new BlurFilter({ strength: 1.4, quality: 2 })];
  grain.filters = [new NoiseFilter({ noise: 0.055, seed: Math.random() })];

  let farWindows: WindowSpec[] = [];
  let midWindows: WindowSpec[] = [];
  let heroWindows: WindowSpec[] = [];
  let cloudList: CloudSpec[] = [];
  let headlights: HeadlightSpec[] = [];
  const beaconPos = { x: 0, y: 0 };
  let heroGlowCenter = { x: 0, y: 0, r: 0 };
  let horizonYCache = 0;

  function rng(seed: number) {
    let s = seed | 0 || 1;
    return () => {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      return ((s >>> 0) % 1_000_000) / 1_000_000;
    };
  }

  function build() {
    // Pixi v8: renderer.width/height already express CSS pixels (screen coords).
    const w = app.renderer.width;
    const h = app.renderer.height;
    const rand = rng(1337);
    const horizonY = h * 0.86;
    horizonYCache = horizonY;

    // ---------- Sky: wide smooth gradient in many fine bands ----------
    sky.clear();
    const bands = 160;
    for (let i = 0; i < bands; i++) {
      const t = i / (bands - 1);
      // Gentle ease so the horizon warms up smoothly rather than linearly
      const e = 1 - Math.pow(1 - t, 2.2);
      const r = Math.round(lerp(0x06, 0x2c, e));
      const g = Math.round(lerp(0x08, 0x22, e));
      const b = Math.round(lerp(0x1c, 0x44, e));
      const y = (horizonY * i) / bands;
      sky.rect(0, y, w, horizonY / bands + 1).fill({ color: (r << 16) | (g << 8) | b });
    }
    // Subtle aurora hint (cool cyan wash above horizon)
    for (let i = 0; i < 40; i++) {
      const t = i / 39;
      const alpha = 0.012 * Math.sin(t * Math.PI);
      sky.rect(0, horizonY * 0.45 + t * horizonY * 0.4, w, 3).fill({
        color: 0x5aa5c8,
        alpha,
      });
    }

    // ---------- Stars ----------
    stars.clear();
    const starCount = Math.floor((w * h) / 7500);
    for (let i = 0; i < starCount; i++) {
      const sx = rand() * w;
      const sy = rand() * horizonY * 0.72;
      const size = rand() < 0.92 ? 1 : rand() < 0.99 ? 2 : 3;
      const alpha = 0.3 + rand() * 0.6;
      stars.circle(sx, sy, size).fill({ color: 0xfaf7e0, alpha });
    }

    // ---------- Moon ----------
    const moonX = w * 0.78;
    const moonY = horizonY * 0.24;
    const moonR = Math.min(w, h) * 0.038;
    moonHalo.clear();
    for (let i = 0; i < 9; i++) {
      moonHalo
        .circle(moonX, moonY, moonR * (1.6 + i * 0.75))
        .fill({ color: 0xffe8b0, alpha: 0.05 - i * 0.0045 });
    }
    moon.clear();
    moon.circle(moonX, moonY, moonR).fill({ color: 0xfff3d0, alpha: 0.95 });
    moon.circle(moonX - moonR * 0.22, moonY - moonR * 0.18, moonR * 0.88).fill({
      color: 0xfff8e0,
    });
    // Tiny crater shadows
    moon.circle(moonX + moonR * 0.22, moonY - moonR * 0.08, moonR * 0.08).fill({
      color: 0xe8daa2,
      alpha: 0.55,
    });
    moon.circle(moonX - moonR * 0.12, moonY + moonR * 0.22, moonR * 0.06).fill({
      color: 0xe8daa2,
      alpha: 0.45,
    });

    // ---------- Far city ----------
    farBuildings.clear();
    farWindows = [];
    const farBase = horizonY + 6;
    let fx = -80;
    while (fx < w + 80) {
      const bW = 22 + rand() * 64;
      const bH = 40 + rand() * 150;
      farBuildings.rect(fx, farBase - bH, bW, bH).fill({ color: 0x0c1332 });
      if (rand() > 0.5) {
        farBuildings
          .rect(fx + bW * 0.3, farBase - bH - 6, bW * 0.4, 6)
          .fill({ color: 0x0c1332 });
      }
      const rows = Math.floor(bH / 10);
      const cols = Math.floor(bW / 6);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (rand() > 0.88) {
            farWindows.push({
              x: fx + c * 6 + 2,
              y: farBase - bH + r * 10 + 3,
              w: 2,
              h: 3,
              phase: rand() * Math.PI * 2,
              speed: 0.0005 + rand() * 0.001,
              on: rand() > 0.08,
              color: rand() > 0.4 ? 0xffd587 : 0xffeac2,
              brightness: 0.5,
            });
          }
        }
      }
      fx += bW + rand() * 10;
    }

    // ---------- Haze layer: soft color wash between far and mid ----------
    haze.clear();
    for (let i = 0; i < 50; i++) {
      const t = i / 49;
      haze.rect(0, horizonY - 80 + t * 90, w, 3).fill({
        color: 0x3b4a7e,
        alpha: 0.035 * Math.sin(t * Math.PI),
      });
    }
    // Warm amber wash right above horizon (city light glow)
    for (let i = 0; i < 30; i++) {
      const t = i / 29;
      haze.rect(0, horizonY - 46 * (1 - t) - 2, w, 3).fill({
        color: 0xd89a4a,
        alpha: 0.05 * t,
      });
    }

    // ---------- Mid city ----------
    midBuildings.clear();
    midWindows = [];
    const midBase = horizonY + 40;
    let mx = -90;
    while (mx < w + 90) {
      const bW = 60 + rand() * 120;
      const bH = 100 + rand() * 260;
      midBuildings.rect(mx, midBase - bH, bW, bH).fill({ color: 0x101838 });
      if (rand() > 0.55) {
        const sH = bH * (0.15 + rand() * 0.22);
        midBuildings
          .rect(mx + bW * 0.15, midBase - bH - sH, bW * 0.7, sH)
          .fill({ color: 0x101838 });
      }
      if (rand() > 0.7) {
        midBuildings
          .rect(mx + bW / 2 - 1, midBase - bH - 18, 2, 18)
          .fill({ color: 0x101838 });
      }
      // Leading-edge highlight
      midBuildings
        .rect(mx, midBase - bH, 1, bH)
        .fill({ color: 0x243066, alpha: 0.55 });
      const rows = Math.floor(bH / 14);
      const cols = Math.floor(bW / 9);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (rand() > 0.72) {
            midWindows.push({
              x: mx + c * 9 + 3,
              y: midBase - bH + r * 14 + 4,
              w: 3,
              h: 5,
              phase: rand() * Math.PI * 2,
              speed: 0.0008 + rand() * 0.0016,
              on: rand() > 0.15,
              color: rand() > 0.35 ? 0xffc978 : 0xffe4a8,
              brightness: 0.8,
            });
          }
        }
      }
      mx += bW + rand() * 20;
    }

    // ---------- Hero tower: Art-Deco stepped silhouette ----------
    heroBuildings.clear();
    heroGlow.clear();
    heroWindows = [];
    const towerCx = w * 0.17;
    const towerBottom = h * 0.95;
    const towerW = Math.min(220, w * 0.14);
    const towerH = Math.min(h * 0.56, 560);
    // Ambient glow at the base — suggests bustling street level.
    heroGlowCenter = { x: towerCx, y: towerBottom, r: towerW * 2.2 };
    for (let i = 0; i < 14; i++) {
      const t = i / 13;
      heroGlow
        .circle(towerCx, towerBottom, towerW * (0.5 + t * 1.8))
        .fill({ color: 0xf5b35a, alpha: 0.04 * (1 - t) });
    }

    const steps = [
      { wMul: 1.0, hMul: 0.56 },
      { wMul: 0.78, hMul: 0.2 },
      { wMul: 0.56, hMul: 0.12 },
      { wMul: 0.32, hMul: 0.08 },
      { wMul: 0.16, hMul: 0.04 },
    ];
    let yCursor = towerBottom;
    const towerBodyColor = 0x080d22;
    const towerEdgeColor = 0x222a58;
    for (const step of steps) {
      const sw = towerW * step.wMul;
      const sh = towerH * step.hMul;
      // Main body
      heroBuildings.rect(towerCx - sw / 2, yCursor - sh, sw, sh).fill({
        color: towerBodyColor,
      });
      // Vertical pilasters — Art Deco signature, sparse and subtle
      const pilasterW = Math.max(1.5, sw * 0.015);
      const pilasters = Math.max(2, Math.floor(sw / 50));
      for (let p = 0; p <= pilasters; p++) {
        const px = towerCx - sw / 2 + (sw * p) / pilasters - pilasterW / 2;
        heroBuildings
          .rect(px, yCursor - sh, pilasterW, sh)
          .fill({ color: towerEdgeColor, alpha: 0.45 });
      }
      // Setback shelf highlight
      heroBuildings
        .rect(towerCx - sw / 2, yCursor - sh, sw, 2)
        .fill({ color: 0x3a4782, alpha: 0.8 });
      // Windows within this step
      const rows = Math.max(2, Math.floor(sh / 18));
      const cols = Math.max(2, Math.floor(sw / 16));
      for (let r = 1; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (rand() > 0.24) {
            heroWindows.push({
              x: towerCx - sw / 2 + c * (sw / cols) + 4,
              y: yCursor - sh + r * 18 + 3,
              w: Math.max(3, (sw / cols) * 0.5),
              h: 7,
              phase: rand() * Math.PI * 2,
              speed: 0.0012 + rand() * 0.0018,
              on: rand() > 0.18,
              color: rand() > 0.45 ? 0xffbf6a : 0xffd890,
              brightness: 0.95,
            });
          }
        }
      }
      yCursor -= sh;
    }
    // Crown spire with antenna
    heroBuildings
      .rect(towerCx - 1.5, yCursor - 44, 3, 44)
      .fill({ color: towerBodyColor });
    heroBuildings
      .rect(towerCx - 0.5, yCursor - 64, 1, 20)
      .fill({ color: towerBodyColor });
    beaconPos.x = towerCx;
    beaconPos.y = yCursor - 44;

    // ---------- Clouds ----------
    clouds.removeChildren();
    cloudList = [];
    for (let i = 0; i < 5; i++) {
      const g = new Graphics();
      const cw = 180 + rand() * 320;
      const ch = 20 + rand() * 14;
      for (let s = 0; s < 10; s++) {
        const segX = (s / 9) * cw;
        const segR = (0.5 + rand() * 0.6) * ch;
        g.circle(segX, ch / 2 + rand() * 4 - 2, segR).fill({
          color: 0x1b2248,
          alpha: 0.55 + rand() * 0.25,
        });
      }
      g.x = rand() * w;
      g.y = horizonY * (0.12 + rand() * 0.4);
      g.alpha = 0.88;
      clouds.addChild(g);
      cloudList.push({ sprite: g, speed: 0.1 + rand() * 0.25 });
    }

    // ---------- Ground ----------
    ground.clear();
    ground.rect(0, horizonY, w, h - horizonY).fill({ color: 0x03050f });
    // Warm glow line at horizon
    ground.rect(0, horizonY, w, 1).fill({ color: 0xf5c451, alpha: 0.4 });

    // ---------- Street + sidewalk + lamp posts ----------
    street.clear();
    const streetY = h * 0.96;
    // Sidewalk
    street.rect(0, streetY - 6, w, 6).fill({ color: 0x0a0f22 });
    // Curb line
    street.rect(0, streetY - 6, w, 1).fill({ color: 0x1a2040, alpha: 0.7 });
    // Street asphalt
    street.rect(0, streetY, w, h - streetY).fill({ color: 0x020308 });
    // Lane dashes
    for (let x = 0; x < w; x += 40) {
      street
        .rect(x, streetY + (h - streetY) * 0.55, 16, 1.5)
        .fill({ color: 0x2a2418, alpha: 0.7 });
    }
    // Lamp posts with pools of warm light
    const posts = 6;
    for (let i = 0; i < posts; i++) {
      const px = (w / posts) * i + (w / posts) * 0.5;
      // Post
      street.rect(px - 0.75, streetY - 44, 1.5, 38).fill({ color: 0x030512 });
      // Cross arm + lamp head
      street.rect(px - 5, streetY - 46, 10, 2).fill({ color: 0x030512 });
      // Pool of light
      for (let k = 0; k < 8; k++) {
        const t = k / 7;
        street
          .circle(px, streetY - 4, 20 + t * 38)
          .fill({ color: 0xf5b35a, alpha: 0.06 * (1 - t) });
      }
      // Lamp glow
      street.circle(px, streetY - 44, 2).fill({ color: 0xffd79a });
    }

    // ---------- Headlights (animated) ----------
    headlights = [];
    for (let i = 0; i < 3; i++) {
      headlights.push({
        x: rand() * w,
        y: streetY + (h - streetY) * (0.3 + rand() * 0.5),
        speed: 0.8 + rand() * 1.4,
        len: 28 + rand() * 40,
      });
    }

    // ---------- Vignette ----------
    vignette.clear();
    vignette.rect(0, 0, w, h).stroke({ color: 0x000000, alpha: 0.5, width: 60 });
    const cx = w / 2;
    const cy = h / 2;
    const maxR = Math.hypot(w, h) * 0.8;
    for (let i = 0; i < 20; i++) {
      const t = i / 19;
      vignette.circle(cx, cy, maxR * (0.5 + t * 0.55)).stroke({
        color: 0x000000,
        alpha: 0.025,
        width: 20,
      });
    }

    // ---------- Grain overlay (transparent rect; NoiseFilter sized to this) ----------
    grain.clear();
    grain.rect(0, 0, w, h).fill({ color: 0x808080, alpha: 0.08 });
  }

  // ---------- Input ----------
  const mouse = { x: 0, y: 0 };
  function onPointerMove(e: PointerEvent) {
    const rect = opts.host.getBoundingClientRect();
    mouse.x = (e.clientX - rect.left) / rect.width - 0.5;
    mouse.y = (e.clientY - rect.top) / rect.height - 0.5;
  }
  opts.host.addEventListener("pointermove", onPointerMove);

  let elapsed = 0;
  const smoothed = { x: 0, y: 0 };

  function onTick(ticker: Ticker) {
    elapsed += ticker.deltaMS;
    smoothed.x += (mouse.x - smoothed.x) * 0.05;
    smoothed.y += (mouse.y - smoothed.y) * 0.05;

    const w = app.renderer.width;

    stars.x = smoothed.x * -3;
    stars.y = smoothed.y * -2;
    moonHalo.x = smoothed.x * -6;
    moon.x = smoothed.x * -6;
    farGroup.x = smoothed.x * -12;
    haze.x = smoothed.x * -16;
    midGroup.x = smoothed.x * -26;
    clouds.x = smoothed.x * -16;
    heroGroup.x = smoothed.x * -52;
    street.x = smoothed.x * -60;

    // Window flicker
    farWindowsGfx.clear();
    for (const wnd of farWindows) {
      if (!wnd.on) continue;
      const flick = 0.5 + 0.5 * Math.sin(elapsed * wnd.speed + wnd.phase);
      farWindowsGfx.rect(wnd.x, wnd.y, wnd.w, wnd.h).fill({
        color: wnd.color,
        alpha: Math.min(1, wnd.brightness * flick),
      });
    }
    midWindowsGfx.clear();
    for (const wnd of midWindows) {
      if (!wnd.on) continue;
      const flick = 0.55 + 0.45 * Math.sin(elapsed * wnd.speed + wnd.phase);
      midWindowsGfx.rect(wnd.x, wnd.y, wnd.w, wnd.h).fill({
        color: wnd.color,
        alpha: Math.min(1, wnd.brightness * flick),
      });
    }
    heroWindowsGfx.clear();
    for (const wnd of heroWindows) {
      if (!wnd.on) continue;
      const flick = 0.65 + 0.35 * Math.sin(elapsed * wnd.speed + wnd.phase);
      heroWindowsGfx.rect(wnd.x, wnd.y, wnd.w, wnd.h).fill({
        color: wnd.color,
        alpha: Math.min(1, wnd.brightness * flick),
      });
      // Warm glow around window
      heroWindowsGfx
        .rect(wnd.x - 1.5, wnd.y - 1.5, wnd.w + 3, wnd.h + 3)
        .fill({ color: wnd.color, alpha: Math.min(0.28, 0.28 * flick) });
    }

    // Clouds
    for (const c of cloudList) {
      c.sprite.x += (c.speed * ticker.deltaMS) / 16;
      if (c.sprite.x > w + 360) c.sprite.x = -380;
    }

    // Beacon pulse
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 0.0025);
    beacon.clear();
    beacon
      .circle(beaconPos.x, beaconPos.y, 3 + pulse * 2)
      .fill({ color: 0xff5a5a });
    beacon
      .circle(beaconPos.x, beaconPos.y, 10 + pulse * 18)
      .fill({ color: 0xff5a5a, alpha: 0.25 * pulse });

    // Headlights along street
    headlightsGfx.clear();
    for (const car of headlights) {
      car.x += car.speed * (ticker.deltaMS / 16);
      if (car.x > w + 100) car.x = -car.len - 40;
      // Warm headlight glow with tail
      for (let i = 0; i < 14; i++) {
        const t = i / 13;
        headlightsGfx
          .circle(car.x - t * car.len, car.y, 3 + 2 * t)
          .fill({ color: 0xffd79a, alpha: 0.22 * (1 - t) });
      }
      // Point
      headlightsGfx.circle(car.x, car.y, 2.5).fill({ color: 0xffffe0 });
    }
  }

  function onResize() {
    build();
  }
  build();
  app.renderer.on("resize", onResize);
  app.ticker.add(onTick);

  const observer = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const cr = entry.contentRect;
      if (cr.width > 0 && cr.height > 0) {
        app.renderer.resize(cr.width, cr.height);
      }
    }
  });
  observer.observe(opts.host);

  const onWindowResize = () => {
    const w = opts.host.clientWidth;
    const h = opts.host.clientHeight;
    if (w > 0 && h > 0) app.renderer.resize(w, h);
  };
  window.addEventListener("resize", onWindowResize);

  return {
    destroy: () => {
      observer.disconnect();
      window.removeEventListener("resize", onWindowResize);
      app.ticker.remove(onTick);
      app.renderer.off("resize", onResize);
      opts.host.removeEventListener("pointermove", onPointerMove);
      app.canvas.remove();
      releaseFilterBindGroup(app.renderer);
      app.destroy(false, { children: true });
    },
  };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
