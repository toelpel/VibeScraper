import type { Graphics } from "pixi.js";

/**
 * Sun + moon painters for the sky layer. Both draw into a plain `Graphics`
 * with stacked translucent fills (no filters, no textures) so they survive
 * the frequent `sky.clear()` + redraw cycle in `retintForDay` at no extra
 * GPU cost.
 *
 * The halos use many thin steps with a quadratic radius ramp: a handful of
 * evenly spaced rings reads as visible "target" banding against a smooth
 * gradient sky, ~26 steps do not.
 */

function mixColor(a: number, b: number, t: number): number {
  const k = Math.max(0, Math.min(1, t));
  const ar = (a >> 16) & 0xff;
  const ag = (a >> 8) & 0xff;
  const ab = a & 0xff;
  const br = (b >> 16) & 0xff;
  const bg = (b >> 8) & 0xff;
  const bb = b & 0xff;
  return (
    (Math.round(ar + (br - ar) * k) << 16) |
    (Math.round(ag + (bg - ag) * k) << 8) |
    Math.round(ab + (bb - ab) * k)
  );
}

/** Soft radial falloff built from `steps` stacked discs (largest first). */
function softGlow(
  g: Graphics,
  x: number,
  y: number,
  innerR: number,
  outerR: number,
  color: number,
  peakAlpha: number,
  steps = 26,
): void {
  if (peakAlpha <= 0.002) return;
  // Each disc adds `a`; the centre accumulates steps·a ≈ peakAlpha.
  const a = peakAlpha / steps;
  for (let i = 0; i < steps; i++) {
    const t = 1 - i / (steps - 1); // 1 = outermost
    const r = innerR + (outerR - innerR) * t * t;
    g.circle(x, y, r).fill({ color, alpha: a });
  }
}

/**
 * @param warm 0 = high white-gold noon sun, 1 = low orange dawn/dusk sun.
 */
export function drawSun(
  g: Graphics,
  x: number,
  y: number,
  r: number,
  alpha: number,
  warm: number,
): void {
  if (alpha <= 0.01) return;
  const glow = mixColor(0xffe29a, 0xff8a3c, warm);
  const corona = mixColor(0xfff1c4, 0xffb060, warm);
  const core = mixColor(0xfffbea, 0xffd9a0, warm);
  const rim = mixColor(0xffe9a8, 0xff9a4a, warm);

  // Wide atmospheric bloom — bigger and denser when the sun is low.
  softGlow(g, x, y, r * 1.2, r * (8 + 4 * warm), glow, (0.34 + 0.2 * warm) * alpha, 30);
  // Tight corona hugging the disc.
  softGlow(g, x, y, r, r * 2.6, corona, 0.5 * alpha, 18);
  // Disc: warm rim → bright core, so it reads as a sphere of light rather
  // than a flat sticker.
  g.circle(x, y, r).fill({ color: rim, alpha: 0.96 * alpha });
  g.circle(x, y, r * 0.88).fill({ color: mixColor(rim, core, 0.55), alpha: 0.9 * alpha });
  g.circle(x, y, r * 0.7).fill({ color: core, alpha: 0.9 * alpha });
  g.circle(x, y, r * 0.42).fill({ color: 0xffffff, alpha: 0.55 * alpha });
}

// Fixed maria/crater layout in unit-disc coordinates: [x, y, radius, alpha].
const MOON_MARKS: readonly (readonly [number, number, number, number])[] = [
  [-0.34, -0.3, 0.27, 0.13],
  [0.1, -0.42, 0.17, 0.1],
  [-0.08, 0.14, 0.23, 0.11],
  [0.36, 0.08, 0.14, 0.1],
  [-0.46, 0.3, 0.12, 0.09],
  [0.2, 0.5, 0.16, 0.1],
  [-0.2, 0.58, 0.08, 0.1],
  [0.5, -0.26, 0.08, 0.09],
];

/**
 * @param tint optional colour the moon is pulled toward (dusk/dawn sky tint).
 */
export function drawMoon(
  g: Graphics,
  x: number,
  y: number,
  r: number,
  alpha: number,
  tint = 0xffffff,
  tintAmount = 0,
): void {
  if (alpha <= 0.01) return;
  const base = mixColor(0xf3ecd6, tint, tintAmount);
  const light = mixColor(0xfffaea, tint, tintAmount * 0.6);
  const halo = mixColor(0xcfdcff, tint, tintAmount);

  softGlow(g, x, y, r * 1.1, r * 7.5, halo, 0.16 * alpha, 28);
  softGlow(g, x, y, r, r * 2.2, 0xfff2cf, 0.26 * alpha, 14);

  g.circle(x, y, r).fill({ color: base, alpha: 0.97 * alpha });
  // Lit hemisphere: brighter discs sliding toward the upper-left light side.
  for (let i = 1; i <= 4; i++) {
    const k = i / 4;
    const off = r * 0.16 * k;
    g.circle(x - off, y - off, r * (1 - 0.24 * k)).fill({ color: light, alpha: 0.2 * alpha });
  }
  // Maria + craters.
  for (const [mx, my, mr, ma] of MOON_MARKS) {
    g.circle(x + mx * r, y + my * r, mr * r).fill({ color: 0x8f8a7c, alpha: ma * alpha });
    // Tiny lit lip on the lower-right edge sells the crater as a dent.
    g.circle(x + mx * r + mr * r * 0.18, y + my * r + mr * r * 0.18, mr * r * 0.72).fill({
      color: base,
      alpha: ma * 0.55 * alpha,
    });
  }
  // Terminator: a soft gibbous shadow on the lower-right limb, drawn as the
  // lune between the disc edge and an inner ellipse arc.
  const seg = 18;
  for (let pass = 0; pass < 3; pass++) {
    const k = 0.62 + pass * 0.13; // inner ellipse x-scale: three stacked lunes = soft edge
    const pts: number[] = [];
    for (let i = 0; i <= seg; i++) {
      const th = -Math.PI / 2 + (Math.PI * i) / seg;
      pts.push(x + r * Math.cos(th), y + r * Math.sin(th));
    }
    for (let i = seg; i >= 0; i--) {
      const th = -Math.PI / 2 + (Math.PI * i) / seg;
      pts.push(x + k * r * Math.cos(th), y + r * Math.sin(th));
    }
    g.poly(pts).fill({ color: 0x1a2140, alpha: 0.13 * alpha });
  }
}
