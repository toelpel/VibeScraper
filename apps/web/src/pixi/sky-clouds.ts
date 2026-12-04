import { Container, Graphics } from "pixi.js";

/**
 * Drifting soft clouds for the in-game sky. Stage-fixed, drawn directly above
 * the sky gradient and *behind* haze + skylines, so they read as far-away
 * weather rather than HUD decoration.
 *
 * Each cloud is drawn once into its own Graphics as white puffs (stacked
 * low-alpha ellipses on a flat base — soft edge without a blur filter), then
 * only moved / tinted per frame. Tint follows the day phase: bright cream at
 * noon, glow-coloured at dawn/dusk, a faint slate veil at night.
 */

export interface SkyCloudsLayer {
  container: Container;
  update: (params: {
    deltaMs: number;
    viewportW: number;
    horizonY: number;
    dayPhase: number;
    /** Season glow colour used for the dawn/dusk tint. */
    glow: number;
    paused?: boolean;
    cameraDx?: number;
  }) => void;
  destroy: () => void;
}

interface Cloud {
  g: Graphics;
  /** Horizontal position as a 0..1 fraction of the wrap span. */
  u: number;
  /** Height as a fraction of the horizon (0 = top of screen). */
  v: number;
  /** Drift speed in px/ms. */
  speed: number;
  scale: number;
  halfW: number;
  /** Depth 0 (far, small, slow) .. 1 (near). */
  depth: number;
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mix(a: number, b: number, t: number): number {
  const k = Math.max(0, Math.min(1, t));
  const ch = (s: number) => {
    const x = (a >> s) & 0xff;
    const y = (b >> s) & 0xff;
    return Math.round(x + (y - x) * k);
  };
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

function paintCloud(g: Graphics, rand: () => number): number {
  const puffs = 5 + Math.floor(rand() * 4);
  const span = 70 + rand() * 90;
  // Three shrinking passes per puff → feathered edge.
  for (let pass = 0; pass < 3; pass++) {
    const grow = 1 + (2 - pass) * 0.16;
    const r2 = mulberry(Math.floor(span * 1000) + 7); // same layout every pass
    for (let i = 0; i < puffs; i++) {
      const t = puffs === 1 ? 0.5 : i / (puffs - 1);
      const bell = Math.sin(t * Math.PI); // taller in the middle
      const cx = (t - 0.5) * span + (r2() - 0.5) * 10;
      const rx = (13 + r2() * 9 + bell * 9) * grow;
      const ry = (8 + r2() * 8 + bell * 12) * grow;
      g.ellipse(cx, -ry * 0.62, rx, ry).fill({ color: 0xffffff, alpha: 0.24 });
    }
    // Flat-ish base ties the puffs together.
    g.ellipse(0, -1, span * 0.46 * grow, 4.5 * grow).fill({ color: 0xffffff, alpha: 0.14 });
  }
  return span * 0.5 + 40;
}

export function createSkyClouds(seed = 4242): SkyCloudsLayer {
  const container = new Container();
  const rand = mulberry(seed);
  const clouds: Cloud[] = [];
  const COUNT = 7;
  for (let i = 0; i < COUNT; i++) {
    const g = new Graphics();
    const halfW = paintCloud(g, rand);
    const depth = rand();
    const scale = 0.7 + depth * 1.1;
    clouds.push({
      g,
      u: (i + rand() * 0.7) / COUNT,
      v: 0.1 + rand() * 0.5,
      speed: (0.0018 + depth * 0.0034) * (rand() < 0.12 ? -1 : 1),
      scale,
      halfW: halfW * scale,
      depth,
    });
    g.scale.set(scale, scale * 0.9);
  }
  // Far clouds first so nearer ones overlap them.
  for (const c of [...clouds].sort((a, b) => a.depth - b.depth)) container.addChild(c.g);

  function update(params: Parameters<SkyCloudsLayer["update"]>[0]) {
    const { viewportW, horizonY, dayPhase, glow } = params;
    const dt = params.paused ? 0 : params.deltaMs;
    const dusk = 4 * dayPhase * (1 - dayPhase); // 0..1, peaks at twilight
    // Night: faint slate. Day: warm cream. Twilight: pulled toward the glow.
    const base = mix(0x5a6590, 0xfffaf0, dayPhase);
    const tint = mix(base, glow, dusk * 0.55);
    const alpha = 0.14 + 0.62 * dayPhase + 0.12 * dusk;
    for (const c of clouds) {
      const span = viewportW + c.halfW * 2 + 120;
      c.u = (((c.u + (c.speed * dt) / span) % 1) + 1) % 1;
      const parallax = (params.cameraDx ?? 0) * (0.02 + c.depth * 0.04);
      const x = (((c.u * span + parallax) % span) + span) % span - c.halfW - 60;
      c.g.position.set(x, horizonY * c.v);
      c.g.tint = tint;
      c.g.alpha = alpha * (0.6 + 0.4 * c.depth);
    }
  }

  return {
    container,
    update,
    destroy: () => container.destroy({ children: true }),
  };
}
