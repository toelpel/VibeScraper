import type { Graphics } from "pixi.js";

/**
 * Background skyline art. Buildings are drawn in **greyscale** — white for
 * the lit face, greys for shading and glazing — and the whole layer is
 * coloured through `Graphics.tint` by the scene. That one multiply turns
 * the same geometry into hazy pale-blue towers at noon, warm silhouettes at
 * dusk and deep navy blocks at night, without redrawing a single rect.
 *
 * (The previous version baked a dark navy fill and only faded the layer's
 * alpha by day, which left gloomy black slabs standing in a bright sky.)
 */

export interface SkylineWindow {
  x: number;
  y: number;
  w: number;
  h: number;
  phase: number;
  speed: number;
  color: number;
}

export interface SkylineLayerSpec {
  seed: number;
  /** Screen-space y of the buildings' base line. */
  baseY: number;
  startX: number;
  endX: number;
  minW: number;
  maxW: number;
  minH: number;
  maxH: number;
  gap: number;
  /** Window grid pitch (x, y) and size (w, h) in px. */
  pitchX: number;
  pitchY: number;
  winW: number;
  winH: number;
  /** Probability that a window is lit at night. */
  litChance: number;
  /** 0 = far (flat, hazy), 1 = near (full shading + roof furniture). */
  detail: number;
  warmColors: readonly [number, number];
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const grey = (v: number) => {
  const c = Math.max(0, Math.min(255, Math.round(v * 255)));
  return (c << 16) | (c << 8) | c;
};

/**
 * Draw one parallax layer into `g` (cleared first) and return the windows
 * that may light up at night.
 */
export function drawSkylineLayer(g: Graphics, spec: SkylineLayerSpec): SkylineWindow[] {
  g.clear();
  const rand = rng(spec.seed);
  const windows: SkylineWindow[] = [];
  const d = spec.detail;
  let x = spec.startX;
  while (x < spec.endX) {
    const w = spec.minW + rand() * (spec.maxW - spec.minW);
    const h = spec.minH + rand() * (spec.maxH - spec.minH);
    const top = spec.baseY - h;
    // Per-building brightness so neighbours separate even at the same depth.
    const face = 0.86 + rand() * 0.14;
    const roof = rand();

    // --- Roof silhouettes (drawn first, body covers their base) ---
    if (roof < 0.22) {
      // Stepped Art-Deco setback.
      const s1 = h * (0.1 + rand() * 0.12);
      g.rect(x + w * 0.14, top - s1, w * 0.72, s1 + 1).fill({ color: grey(face) });
      if (rand() > 0.4) {
        const s2 = s1 * 0.7;
        g.rect(x + w * 0.3, top - s1 - s2, w * 0.4, s2 + 1).fill({ color: grey(face) });
        if (rand() > 0.5) g.rect(x + w * 0.5 - 1, top - s1 - s2 - 16, 2, 16).fill({ color: grey(face * 0.9) });
      }
    } else if (roof < 0.36) {
      // Slanted glass roof.
      g.poly([x, top + 1, x + w, top + 1, x + w, top - h * 0.07, x, top - h * 0.16]).fill({ color: grey(face) });
    } else if (roof < 0.5) {
      // Mechanical penthouse + antenna.
      const ph = 6 + rand() * 12;
      g.rect(x + w * 0.2, top - ph, w * 0.5, ph + 1).fill({ color: grey(face * 0.94) });
      g.rect(x + w * 0.62, top - ph - 14 - rand() * 12, 1.5, 28).fill({ color: grey(face * 0.9) });
    } else if (roof < 0.62 && d > 0.3) {
      // Water tank on stilts.
      const tw = Math.min(18, w * 0.3);
      const tx = x + w * (0.15 + rand() * 0.5);
      g.rect(tx, top - 14, tw, 9).fill({ color: grey(face * 0.9) });
      g.poly([tx - 1, top - 14, tx + tw + 1, top - 14, tx + tw / 2, top - 19]).fill({ color: grey(face * 0.85) });
      g.rect(tx + 2, top - 5, 1.5, 6).fill({ color: grey(face * 0.8) });
      g.rect(tx + tw - 3.5, top - 5, 1.5, 6).fill({ color: grey(face * 0.8) });
    } else if (roof < 0.7) {
      // Spire.
      g.poly([x + w * 0.35, top + 1, x + w * 0.65, top + 1, x + w * 0.5, top - h * 0.22]).fill({ color: grey(face) });
    }

    // --- Body ---
    g.rect(x, top, w, h).fill({ color: grey(face) });
    // Shaded side: the sun sits left, so the right third falls off.
    if (d > 0.15) {
      g.rect(x + w * 0.68, top, w * 0.32, h).fill({ color: 0x000000, alpha: 0.1 + 0.08 * d });
      g.rect(x, top, Math.max(1, w * 0.04), h).fill({ color: 0xffffff, alpha: 0.25 });
    }
    // Roof lip.
    g.rect(x, top, w, 1.5).fill({ color: 0xffffff, alpha: 0.3 });
    // Ground-contact gradient — buildings sink into the horizon haze.
    g.rect(x, spec.baseY - h * 0.22, w, h * 0.22).fill({ color: 0x000000, alpha: 0.07 });

    // --- Glazing: a faint darker grid gives the facade texture by day; the
    // lit subset is returned for the night flicker pass. ---
    const cols = Math.floor((w - 4) / spec.pitchX);
    const rows = Math.floor((h - 6) / spec.pitchY);
    const style = rand();
    const offX = (w - cols * spec.pitchX) / 2 + (spec.pitchX - spec.winW) / 2;
    for (let r = 0; r < rows; r++) {
      const wy = top + 5 + r * spec.pitchY;
      if (style < 0.3) {
        // Ribbon windows: one continuous band per floor.
        g.rect(x + 3, wy, w - 6, spec.winH).fill({ color: 0x000000, alpha: 0.13 });
      }
      for (let c = 0; c < cols; c++) {
        const wx = x + offX + c * spec.pitchX;
        if (style >= 0.3) g.rect(wx, wy, spec.winW, spec.winH).fill({ color: 0x000000, alpha: 0.14 });
        if (rand() < spec.litChance) {
          windows.push({
            x: wx,
            y: wy,
            w: spec.winW,
            h: spec.winH,
            phase: rand() * Math.PI * 2,
            speed: 0.0005 + rand() * 0.0014,
            color: rand() > 0.35 ? spec.warmColors[0] : spec.warmColors[1],
          });
        }
      }
    }
    x += w + rand() * spec.gap;
  }
  return windows;
}

/** Linear blend of two 0xRRGGBB colours. */
export function mixColor(a: number, b: number, t: number): number {
  const k = Math.max(0, Math.min(1, t));
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (
    (Math.round(ar + (br - ar) * k) << 16) |
    (Math.round(ag + (bg - ag) * k) << 8) |
    Math.round(ab + (bb - ab) * k)
  );
}
