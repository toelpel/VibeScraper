import type { Season } from "@vibescraper/shared";
import { Container, Graphics } from "pixi.js";

/**
 * Season-particle layer — snowflakes in winter, falling leaves in autumn,
 * cherry-blossom petals in spring. Stage-fixed (not world-space) so it
 * blankets the viewport regardless of camera pan/zoom — this is weather, not
 * a building feature.
 *
 * Each particle owns its own life-cycle: respawn at the top edge, drift
 * down with a tumble, despawn at the bottom or after `life` exceeds its
 * span. Counts are bounded so a long winter doesn't drift performance.
 */

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  rotV: number;
  size: number;
  /** 0..1 hue jitter for color variation. */
  tint: number;
  alive: boolean;
}

export interface SeasonParticleLayer {
  container: Container;
  /** Reset to a new season — wipes existing particles, re-seeds bounds. */
  setSeason: (season: Season) => void;
  update: (params: {
    deltaMs: number;
    viewportW: number;
    viewportH: number;
    /** When true, particles freeze in place (no fall, no respawn). */
    paused?: boolean;
  }) => void;
  destroy: () => void;
}

const SNOW_PALETTE = [0xffffff, 0xeaf2ff, 0xc6d8ff];
const LEAF_PALETTE = [0xe08a4a, 0xc66a3a, 0xf5b04a, 0x8a4a2a, 0xb86a3a];
const BLOSSOM_PALETTE = [0xffd4ea, 0xffc0d6, 0xfff0f0, 0xffe6f0];

// Counts dropped ~35% (snow 28→18, leaves 8→5) after playtest — the
// previous density read as a steady curtain in winter and obscured the
// tower silhouette. Blossoms left as-is (already sparse).
const SNOW_COUNT = 18;
const LEAF_COUNT = 5;
const BLOSSOM_COUNT = 10;

function pick<T>(arr: readonly T[], r: number): T {
  return arr[Math.floor(r * arr.length) % arr.length]!;
}

export function createSeasonParticles(): SeasonParticleLayer {
  const container = new Container();
  const gfx = new Graphics();
  container.addChild(gfx);

  let active: Season | null = null;
  let particles: Particle[] = [];
  let viewW = 1280;
  let viewH = 720;
  let lastViewW = viewW;

  function seedFor(season: Season): Particle[] {
    const out: Particle[] = [];
    if (season === "winter") {
      for (let i = 0; i < SNOW_COUNT; i++) {
        out.push(makeSnow(true));
      }
    } else if (season === "autumn") {
      for (let i = 0; i < LEAF_COUNT; i++) out.push(makeLeaf(true));
    } else if (season === "spring") {
      for (let i = 0; i < BLOSSOM_COUNT; i++) out.push(makeBlossom(true));
    }
    return out;
  }

  function makeSnow(initial: boolean): Particle {
    return {
      x: Math.random() * viewW,
      y: initial ? Math.random() * viewH : -10,
      vx: (Math.random() - 0.5) * 0.04,
      vy: 0.05 + Math.random() * 0.06,
      rot: 0, rotV: 0,
      size: 0.6 + Math.random() * 1.6,
      tint: Math.random(),
      alive: true,
    };
  }
  function makeLeaf(initial: boolean): Particle {
    return {
      x: Math.random() * viewW,
      y: initial ? Math.random() * viewH : -20,
      vx: (Math.random() - 0.3) * 0.07,
      vy: 0.06 + Math.random() * 0.07,
      rot: Math.random() * Math.PI * 2,
      rotV: (Math.random() - 0.5) * 0.005,
      size: 2 + Math.random() * 2,
      tint: Math.random(),
      alive: true,
    };
  }
  function makeBlossom(initial: boolean): Particle {
    return {
      x: Math.random() * viewW,
      y: initial ? Math.random() * viewH : -10,
      vx: (Math.random() - 0.4) * 0.05,
      vy: 0.04 + Math.random() * 0.05,
      rot: Math.random() * Math.PI * 2,
      rotV: (Math.random() - 0.5) * 0.003,
      size: 1.4 + Math.random() * 1.4,
      tint: Math.random(),
      alive: true,
    };
  }

  function setSeason(season: Season) {
    if (active === season) return;
    active = season;
    particles = seedFor(season);
  }

  function spawnOne(): Particle {
    if (active === "winter") return makeSnow(false);
    if (active === "autumn") return makeLeaf(false);
    if (active === "spring") return makeBlossom(false);
    return makeSnow(false);
  }

  function update(params: { deltaMs: number; viewportW: number; viewportH: number; paused?: boolean }) {
    const paused = params.paused === true;
    const dt = paused ? 0 : Math.min(params.deltaMs, 100);
    if (params.viewportW !== lastViewW) {
      lastViewW = params.viewportW;
    }
    viewW = params.viewportW;
    viewH = params.viewportH;
    if (active === null || active === "summer") {
      gfx.clear();
      return;
    }

    // Step
    for (const p of particles) {
      if (!p.alive) continue;
      // Wobble — particles drift sideways with a slow sin so they feel light.
      p.vx += Math.sin((p.y + p.tint * 1000) * 0.01) * 0.0001 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.rotV * dt;
      if (p.y > viewH + 12) {
        p.alive = false;
      } else if (p.x < -20 || p.x > viewW + 20) {
        // Wrap horizontally so wind doesn't drift them all to one side
        p.x = (p.x + viewW) % viewW;
      }
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      if (!particles[i]!.alive) particles.splice(i, 1);
    }
    while (particles.length < (active === "winter" ? SNOW_COUNT : active === "autumn" ? LEAF_COUNT : BLOSSOM_COUNT)) {
      particles.push(spawnOne());
    }

    // Render
    gfx.clear();
    if (active === "winter") {
      for (const p of particles) {
        const color = pick(SNOW_PALETTE, p.tint);
        gfx.circle(p.x, p.y, p.size).fill({ color, alpha: 0.85 });
        if (p.size > 1.5) gfx.circle(p.x, p.y, p.size + 0.6).fill({ color, alpha: 0.18 });
      }
    } else if (active === "autumn") {
      for (const p of particles) {
        const color = pick(LEAF_PALETTE, p.tint);
        // A simple leaf shape: small ellipse + spine
        const c = Math.cos(p.rot);
        const s = Math.sin(p.rot);
        const w = p.size * 1.1;
        const h = p.size * 0.5;
        // Leaf body
        gfx
          .moveTo(p.x - w * c, p.y - w * s)
          .quadraticCurveTo(p.x - h * s, p.y + h * c, p.x + w * c, p.y + w * s)
          .quadraticCurveTo(p.x + h * s, p.y - h * c, p.x - w * c, p.y - w * s)
          .closePath()
          .fill({ color, alpha: 0.92 });
      }
    } else if (active === "spring") {
      for (const p of particles) {
        const color = pick(BLOSSOM_PALETTE, p.tint);
        // 5-petal cherry-blossom shape
        for (let i = 0; i < 5; i++) {
          const ang = p.rot + (i * Math.PI * 2) / 5;
          const px = p.x + Math.cos(ang) * p.size * 0.7;
          const py = p.y + Math.sin(ang) * p.size * 0.7;
          gfx.circle(px, py, p.size * 0.7).fill({ color, alpha: 0.9 });
        }
        gfx.circle(p.x, p.y, p.size * 0.4).fill({ color: 0xffe0e8, alpha: 0.95 });
      }
    }
  }

  function destroy() {
    container.destroy({ children: true });
  }

  return { container, setSeason, update, destroy };
}
