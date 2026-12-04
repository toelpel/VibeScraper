import type { Graphics } from "pixi.js";

/**
 * The world below street level, drawn as a geological cross-section in
 * daylight colours: warm topsoil, clay, packed earth, cool bedrock — with
 * wavy strata seams, embedded boulders, pebbles, roots, a few buried pipes
 * and gold flecks deep down. The scene multiplies the whole thing darker at
 * night via `Graphics.tint`.
 *
 * World coordinates: y = 0 is the street, positive y goes down.
 */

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

function mix(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (
    (Math.round(ar + (br - ar) * t) << 16) |
    (Math.round(ag + (bg - ag) * t) << 8) |
    Math.round(ab + (bb - ab) * t)
  );
}

/** Colour stops down the section: [depth px, colour]. */
const STOPS: readonly (readonly [number, number])[] = [
  [0, 0x5b4330],     // topsoil
  [70, 0x4c3727],    // loam
  [170, 0x43301f],   // clay — the buildable basement band ends here
  [420, 0x33261d],   // packed earth
  [900, 0x272022],   // shale
  [2200, 0x1c1b22],  // bedrock approach
  [6000, 0x121218],  // deep bedrock
];

function colorAt(depth: number): number {
  for (let i = 1; i < STOPS.length; i++) {
    const [d1, c1] = STOPS[i]!;
    if (depth <= d1) {
      const [d0, c0] = STOPS[i - 1]!;
      return mix(c0, c1, (depth - d0) / (d1 - d0));
    }
  }
  return STOPS[STOPS.length - 1]![1];
}

export function drawGround(g: Graphics, extent: number, totalDepth: number): void {
  g.clear();
  const rand = rng(999);
  const W = extent * 2;

  // --- Base gradient: fine bands near the surface, coarse far below. ---
  let y = 0;
  while (y < 6000) {
    const step = y < 500 ? 6 : y < 2000 ? 24 : 120;
    g.rect(-extent, y, W, step + 1).fill({ color: colorAt(y + step / 2) });
    y += step;
  }
  g.rect(-extent, 6000, W, totalDepth - 6000).fill({ color: colorAt(6000) });

  // --- Strata seams: gently wavy, a dark line with a lighter lip below. ---
  const seams = [34, 96, 178, 300, 430, 640, 910, 1400, 2200];
  for (const sy of seams) {
    const amp = 2 + rand() * 4;
    const freq = 0.004 + rand() * 0.006;
    const ph = rand() * 10;
    const pts: number[] = [];
    for (let x = -extent; x <= extent; x += 40) {
      pts.push(x, sy + Math.sin(x * freq + ph) * amp + Math.sin(x * freq * 2.7 + ph) * amp * 0.4);
    }
    g.poly(pts, false).stroke({ color: 0x000000, alpha: 0.22, width: 2 });
    const lip = pts.map((v, i) => (i % 2 === 1 ? v + 2 : v));
    g.poly(lip, false).stroke({ color: 0xffe2b8, alpha: 0.07, width: 1 });
  }

  // --- Boulders: irregular polygons, lit from the upper left. ---
  for (let i = 0; i < 260; i++) {
    const bx = -extent + rand() * W;
    const by = 14 + Math.pow(rand(), 1.4) * 1800;
    const r = 3 + rand() * rand() * 16;
    const n = 6 + Math.floor(rand() * 3);
    const pts: number[] = [];
    const squash = 0.55 + rand() * 0.3;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const rr = r * (0.75 + rand() * 0.35);
      pts.push(bx + Math.cos(a) * rr, by + Math.sin(a) * rr * squash);
    }
    const base = mix(colorAt(by), 0x8a7a6a, 0.28 + rand() * 0.2);
    g.poly(pts).fill({ color: base });
    g.poly(pts).stroke({ color: 0x000000, alpha: 0.25, width: 1 });
    g.ellipse(bx - r * 0.25, by - r * squash * 0.35, r * 0.4, r * squash * 0.22).fill({ color: 0xffffff, alpha: 0.1 });
  }

  // --- Pebbles + soil grain. ---
  for (let i = 0; i < 1500; i++) {
    const gx = -extent + rand() * W;
    const gy = 4 + Math.pow(rand(), 1.5) * 2600;
    const light = rand() < 0.5;
    g.rect(gx, gy, 1 + rand() * 2.5, 1 + rand()).fill({
      color: light ? 0xffe6c4 : 0x000000,
      alpha: light ? 0.07 + rand() * 0.07 : 0.14 + rand() * 0.12,
    });
  }

  // --- Roots dangling from the surface (skipped near the tower's middle,
  // where basements will be dug anyway). ---
  for (let i = 0; i < 90; i++) {
    const rx = -extent + rand() * W;
    if (Math.abs(rx) < 420) continue;
    const len = 8 + rand() * 26;
    const sway = (rand() - 0.5) * 10;
    g.moveTo(rx, 0).quadraticCurveTo(rx + sway, len * 0.5, rx + sway * 1.6, len).stroke({ color: 0x2b1d12, alpha: 0.55, width: 1 });
  }

  // --- Buried utility pipes: a water main and a warm district-heat line. ---
  const pipes: readonly (readonly [number, number, number])[] = [
    [236, 0x7da6c8, 3],
    [520, 0xc9865a, 4],
  ];
  for (const [py, color, thick] of pipes) {
    g.rect(-extent, py, W, thick).fill({ color: mix(color, 0x000000, 0.45) });
    g.rect(-extent, py, W, 1).fill({ color, alpha: 0.6 });
    for (let px = -extent + 30; px < extent; px += 150 + rand() * 120) {
      g.rect(px, py - 1, 4, thick + 2).fill({ color: mix(color, 0x000000, 0.25) });
    }
  }

  // --- Gold flecks deep down: a little magic for whoever pans that far. ---
  for (let i = 0; i < 110; i++) {
    const gx = -extent + rand() * W;
    const gy = 700 + rand() * 4200;
    g.circle(gx, gy, 0.5 + rand() * 0.9).fill({ color: 0xf5c451, alpha: 0.25 + rand() * 0.3 });
  }

  // --- Street: pavement slabs with a lit kerb, sitting on the soil. ---
  g.rect(-extent, -5, W, 6).fill({ color: 0x8d877c });
  g.rect(-extent, -5, W, 1).fill({ color: 0xcfc8ba });
  g.rect(-extent, 0, W, 2).fill({ color: 0x000000, alpha: 0.35 });
  for (let sx = -extent; sx < extent; sx += 16) {
    g.rect(sx, -4, 1, 4).fill({ color: 0x000000, alpha: 0.22 });
  }
}
