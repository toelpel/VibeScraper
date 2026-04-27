import type { Vibe } from "@vibescraper/shared";
import { Container, Graphics } from "pixi.js";

/**
 * Background-city fireworks. Triggered by star upgrades — the city throws
 * the tower a celebration. Shells launch from random points along the
 * mid-skyline horizon, rise with a fizzing trail, burst into ~30 colored
 * sparks, then fade with gravity + drag.
 *
 * Lives in the parallax-mid layer so the player's tower silhouettes against
 * the bursts (cinematic) and so the bursts read as *distance*, not as
 * confetti glued to the foreground.
 *
 * Pure deterministic-per-show: a single show queues N shells over its
 * duration with stable random offsets. Each shell's exact spark trajectories
 * use a hash of (showId, shellIndex) so replays of the same upgrade look
 * identical.
 */

export interface FireworksLayer {
  container: Container;
  /**
   * Start a fireworks show.
   *  - durationMs: total length in real-time ms.
   *  - vibe: tints the dominant burst colors so a Bohemian tower's stars-up
   *    rains pink, a Corporate tower rains cool-blue, etc. Mixed accents
   *    for variety.
   *  - viewportW/horizonY: where the bursts can spawn so they line up with
   *    the visible mid-skyline.
   */
  startShow(opts: {
    durationMs: number;
    vibe: Vibe;
    viewportW: number;
    horizonY: number;
  }): void;
  update(deltaMs: number): void;
  destroy(): void;
}

interface Shell {
  // Launch trail (ascent).
  state: "rising" | "exploding" | "fading";
  launchX: number;
  launchY: number;
  burstX: number;
  burstY: number;
  /** Time since this shell was spawned, ms. */
  age: number;
  /** Total time the shell will spend rising before bursting, ms. */
  riseDuration: number;
  /** Time since the burst happened, ms. (Only meaningful in "exploding"/"fading".) */
  burstAge: number;
  burstColor: number;
  burstAccent: number;
  sparks: Spark[];
  /** Drives small horizontal drift while rising — looks more natural than vertical. */
  riseSwayPhase: number;
  /** Burst pattern variant — peony, ring, willow, chrysanthemum. */
  pattern: "peony" | "ring" | "willow" | "chrysanthemum";
  /** Per-shell crackle: tiny bright pinprick re-flashes at the end. */
  crackleSeeds: number[];
}

interface Spark {
  /** Velocity in px / sec. */
  vx: number;
  vy: number;
  /** Position relative to burstX/Y. */
  x: number;
  y: number;
  /** Initial brightness multiplier; sparks have slightly different lifetimes. */
  life: number;
  maxLife: number;
  /** Color hex; rotates between burstColor and burstAccent. */
  color: number;
  /** Optional twinkle phase for the chrysanthemum pattern. */
  twinkle: number;
}

interface Show {
  id: number;
  durationMs: number;
  age: number;
  /** ms timestamps (since show start) at which to launch each shell. */
  launchSchedule: number[];
  /** Index of the next launch in `launchSchedule`. */
  nextLaunchIdx: number;
  vibe: Vibe;
  viewportW: number;
  horizonY: number;
}

const VIBE_BURST: Record<Vibe, { primary: number[]; accent: number[] }> = {
  // Multiple choices per vibe so consecutive shells don't look identical.
  // Accent colors lean white/warm for sparkle even on cool-vibe towers.
  neutral:   { primary: [0xf5c451, 0xff9a4a, 0xffd87a], accent: [0xfff8d4, 0xffffff] },
  corporate: { primary: [0x7dc5ff, 0x4a8ad6, 0xc6e0ff], accent: [0xeaf4ff, 0xffffff] },
  luxe:      { primary: [0xf5c451, 0xffd87a, 0xff9a4a], accent: [0xfff0d4, 0xffffff] },
  bohemian:  { primary: [0xff8ae0, 0xb877c8, 0xffd6a0], accent: [0xffe0f0, 0xffffff] },
  eco:       { primary: [0x9de6a8, 0x6aff9e, 0xc8ffd4], accent: [0xe0ffe6, 0xffffff] },
  gritty:    { primary: [0xff7a4a, 0xffa468, 0xff5a30], accent: [0xffe0c0, 0xffffff] },
};

function pick<T>(rng: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)]!;
}

function mulberry32(seed: number): () => number {
  let a = seed | 0 || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createFireworks(): FireworksLayer {
  const container = new Container();
  // Two-layer pass: trails go onto the additive layer for a soft glow,
  // sparks onto the same. Gravity-fall sparks dim faster on the additive
  // layer and don't muddy the night sky.
  const additive = new Graphics();
  additive.blendMode = "add";
  container.addChild(additive);

  let nextShowId = 1;
  const shells: Shell[] = [];
  let activeShow: Show | null = null;
  // Showering sparkle motes that linger in the sky after a burst. Stored
  // separately so we can flush them quickly when many shells stack.
  const ambientSparkles: { x: number; y: number; age: number; life: number; color: number }[] = [];

  function spawnShell(show: Show) {
    const rng = mulberry32(show.id * 1009 + show.nextLaunchIdx * 17);
    const palette = VIBE_BURST[show.vibe] ?? VIBE_BURST.neutral;

    // Shells launch from ~10..90% of the viewport width, biased away from the
    // horizontal center so they don't all stack behind the tower.
    let u: number;
    do {
      u = rng();
    } while (u > 0.42 && u < 0.58);
    const launchX = u * show.viewportW;
    const launchY = show.horizonY - 6;

    // Burst altitude: 90..220 px above horizon, slight horizontal drift during ascent.
    const riseAmount = 90 + rng() * 130;
    const drift = (rng() - 0.5) * 60;
    const burstX = launchX + drift;
    const burstY = launchY - riseAmount;

    const patterns = ["peony", "ring", "willow", "chrysanthemum"] as const;
    const pattern = patterns[Math.floor(rng() * patterns.length) % patterns.length]!;
    const burstColor = pick(rng, palette.primary);
    const burstAccent = pick(rng, palette.accent);

    const sparks: Spark[] = makeSparks(pattern, rng, burstColor, burstAccent);

    shells.push({
      state: "rising",
      launchX, launchY,
      burstX, burstY,
      age: 0,
      riseDuration: 700 + rng() * 350,
      burstAge: 0,
      burstColor,
      burstAccent,
      sparks,
      riseSwayPhase: rng() * Math.PI * 2,
      pattern,
      crackleSeeds: [rng(), rng(), rng()],
    });

    show.nextLaunchIdx++;
  }

  function makeSparks(
    pattern: Shell["pattern"],
    rng: () => number,
    color: number,
    accent: number,
  ): Spark[] {
    const sparks: Spark[] = [];
    if (pattern === "peony") {
      // Classic round burst with even radial distribution.
      const count = 32;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + rng() * 0.08;
        const speed = 80 + rng() * 50;
        sparks.push({
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          x: 0, y: 0,
          life: 1100 + rng() * 400,
          maxLife: 1500,
          color: i % 4 === 0 ? accent : color,
          twinkle: rng() * Math.PI * 2,
        });
      }
    } else if (pattern === "ring") {
      // Sharp ring shockwave — uniform speed, very even spacing, short life.
      const count = 40;
      const speed = 130;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2;
        sparks.push({
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          x: 0, y: 0,
          life: 700 + rng() * 200,
          maxLife: 900,
          color: i % 6 === 0 ? accent : color,
          twinkle: 0,
        });
      }
    } else if (pattern === "willow") {
      // Cone going downward — slow falling sparks like a weeping willow.
      const count = 28;
      for (let i = 0; i < count; i++) {
        const a = -Math.PI / 2 + (rng() - 0.5) * Math.PI * 0.85; // mostly downward
        const speed = 30 + rng() * 60;
        sparks.push({
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          x: 0, y: 0,
          life: 1600 + rng() * 700,
          maxLife: 2300,
          color: i % 3 === 0 ? accent : color,
          twinkle: rng() * Math.PI * 2,
        });
      }
    } else {
      // Chrysanthemum: many sparks, varied speed, strong twinkle.
      const count = 44;
      for (let i = 0; i < count; i++) {
        const a = rng() * Math.PI * 2;
        const speed = 50 + rng() * 90;
        sparks.push({
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          x: 0, y: 0,
          life: 1200 + rng() * 600,
          maxLife: 1800,
          color: i % 3 === 0 ? accent : color,
          twinkle: rng() * Math.PI * 2,
        });
      }
    }
    return sparks;
  }

  function updateShell(s: Shell, deltaMs: number) {
    s.age += deltaMs;
    if (s.state === "rising") {
      if (s.age >= s.riseDuration) {
        s.state = "exploding";
        s.burstAge = 0;
        // Ambient sparkle pop at burst origin — a quick flash mote.
        ambientSparkles.push({
          x: s.burstX, y: s.burstY, age: 0, life: 220, color: s.burstAccent,
        });
      }
      return;
    }
    s.burstAge += deltaMs;
    const dt = deltaMs / 1000;
    const gravity = s.pattern === "willow" ? 22 : 38;
    const drag = s.pattern === "ring" ? 1.4 : 0.9;

    let allDead = true;
    for (const sp of s.sparks) {
      if (sp.life <= 0) continue;
      sp.life -= deltaMs;
      if (sp.life > 0) allDead = false;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.vy += gravity * dt;
      sp.vx *= 1 - drag * dt;
      sp.vy *= 1 - drag * dt * 0.5;
      sp.twinkle += deltaMs * 0.012;
    }
    if (allDead) {
      s.state = "fading";
    }
  }

  function drawShell(s: Shell) {
    if (s.state === "rising") {
      // Sin-easing for the trail so it looks like the rocket fizzes upward.
      const t = Math.min(1, s.age / s.riseDuration);
      const eased = 1 - Math.pow(1 - t, 1.4);
      // Slight horizontal sway as it climbs.
      const swayX = Math.sin(s.riseSwayPhase + t * 5) * 4 * (1 - t);
      const x = s.launchX + (s.burstX - s.launchX) * eased + swayX;
      const y = s.launchY + (s.burstY - s.launchY) * eased;
      // Trailing fizz: 6 short segments behind the head.
      const trailLen = 18;
      for (let i = 0; i < 6; i++) {
        const u = i / 6;
        const trailT = Math.max(0, eased - u * 0.06);
        const tx = s.launchX + (s.burstX - s.launchX) * trailT
          + Math.sin(s.riseSwayPhase + trailT * 5) * 4 * (1 - trailT);
        const ty = s.launchY + (s.burstY - s.launchY) * trailT;
        const alpha = 0.55 * (1 - u) * (0.5 + 0.5 * eased);
        const r = 1.5 - u * 0.18;
        additive.circle(tx, ty, r).fill({ color: s.burstAccent, alpha });
      }
      // Bright head.
      additive.circle(x, y, 2.4).fill({ color: 0xffffff, alpha: 0.95 });
      additive.circle(x, y, 5).fill({ color: s.burstAccent, alpha: 0.35 });
      void trailLen;
      return;
    }
    if (s.state === "exploding") {
      // Initial flash: a big ring at burst-time that fades fast. Stronger
      // initial pop so the moment of detonation reads even at small scale.
      if (s.burstAge < 240) {
        const u = s.burstAge / 240;
        const flashR = 6 + u * 36;
        additive
          .circle(s.burstX, s.burstY, flashR * 1.6)
          .fill({ color: s.burstColor, alpha: 0.35 * (1 - u) });
        additive
          .circle(s.burstX, s.burstY, flashR)
          .fill({ color: s.burstAccent, alpha: 0.85 * (1 - u) });
        additive
          .circle(s.burstX, s.burstY, flashR * 0.45)
          .fill({ color: 0xffffff, alpha: 0.98 * (1 - u) });
      }
      // Sparks themselves — bigger halo + brighter core for readability.
      for (const sp of s.sparks) {
        if (sp.life <= 0) continue;
        const lifeT = sp.life / sp.maxLife;          // 1 = fresh, 0 = dying
        const px = s.burstX + sp.x;
        const py = s.burstY + sp.y;
        const baseAlpha = lifeT;
        // Outer halo — soft glow so each spark reads as a tiny ember.
        additive.circle(px, py, 3.2).fill({ color: sp.color, alpha: 0.22 * baseAlpha });
        additive.circle(px, py, 1.8).fill({ color: sp.color, alpha: 0.5 * baseAlpha });
        const twinkleK = s.pattern === "chrysanthemum"
          ? 0.6 + 0.4 * Math.sin(sp.twinkle)
          : 1;
        // Bright core — slightly bigger, pure-bright for the first half of life.
        const coreR = lifeT > 0.5 ? 1.4 : 1.0;
        additive.circle(px, py, coreR).fill({
          color: sp.color,
          alpha: Math.min(1, baseAlpha * 1.6) * twinkleK,
        });
        // White-hot pinprick at the very center while the spark is fresh.
        if (lifeT > 0.6) {
          additive.circle(px, py, 0.5).fill({
            color: 0xffffff,
            alpha: (lifeT - 0.6) * 2 * twinkleK,
          });
        }
        // Trailing tail for willow sparks (motion blur).
        if (s.pattern === "willow") {
          const tailX = px - sp.vx * 0.04;
          const tailY = py - sp.vy * 0.04;
          additive.circle((px + tailX) / 2, (py + tailY) / 2, 0.9)
            .fill({ color: sp.color, alpha: baseAlpha * 0.6 });
        }
      }
      // Late-burst crackle: small extra pinpricks near burst center.
      if (s.burstAge > 600 && s.burstAge < 1100) {
        const k = (s.burstAge - 600) / 500;
        for (const seed of s.crackleSeeds) {
          const a = seed * Math.PI * 2;
          const r = 12 + k * 18;
          const cx = s.burstX + Math.cos(a) * r;
          const cy = s.burstY + Math.sin(a) * r;
          const flick = Math.sin(s.burstAge * 0.04 + seed * 7);
          if (flick > 0.6) {
            additive.circle(cx, cy, 1.1).fill({
              color: s.burstAccent,
              alpha: 0.85 * (1 - k),
            });
          }
        }
      }
    }
  }

  function update(deltaMs: number) {
    additive.clear();

    // Drive active show.
    if (activeShow) {
      activeShow.age += deltaMs;
      while (
        activeShow.nextLaunchIdx < activeShow.launchSchedule.length &&
        activeShow.age >= activeShow.launchSchedule[activeShow.nextLaunchIdx]!
      ) {
        spawnShell(activeShow);
      }
      if (
        activeShow.nextLaunchIdx >= activeShow.launchSchedule.length &&
        shells.length === 0
      ) {
        activeShow = null;
      }
    }

    // Update + draw shells; remove fully-faded ones.
    for (let i = shells.length - 1; i >= 0; i--) {
      const s = shells[i]!;
      updateShell(s, deltaMs);
      drawShell(s);
      if (s.state === "fading") shells.splice(i, 1);
    }

    // Ambient sparkle motes (the "pop" at burst origin).
    for (let i = ambientSparkles.length - 1; i >= 0; i--) {
      const a = ambientSparkles[i]!;
      a.age += deltaMs;
      const t = a.age / a.life;
      if (t >= 1) {
        ambientSparkles.splice(i, 1);
        continue;
      }
      const r = 2 + t * 14;
      additive.circle(a.x, a.y, r).fill({
        color: a.color,
        alpha: 0.45 * (1 - t),
      });
    }
  }

  function startShow(opts: {
    durationMs: number;
    vibe: Vibe;
    viewportW: number;
    horizonY: number;
  }) {
    const id = nextShowId++;
    // 12..22 shells over the duration. Front-loaded so the show *starts*
    // exciting; tail off near the end. Density ensures multiple bursts are
    // usually airborne at once instead of a sparse one-at-a-time pop.
    const rng = mulberry32(id * 92821);
    const shellCount = 12 + Math.floor(rng() * 11);
    const schedule: number[] = [];
    for (let i = 0; i < shellCount; i++) {
      const u = i / shellCount;
      // Cubic ease-out-ish so most shells come in the first 60 % of the show.
      const eased = 1 - Math.pow(1 - u, 0.6);
      const jitter = (rng() - 0.5) * 250;
      schedule.push(Math.max(0, eased * opts.durationMs * 0.85 + jitter));
    }
    schedule.sort((a, b) => a - b);
    activeShow = {
      id,
      durationMs: opts.durationMs,
      age: 0,
      launchSchedule: schedule,
      nextLaunchIdx: 0,
      vibe: opts.vibe,
      viewportW: opts.viewportW,
      horizonY: opts.horizonY,
    };
  }

  function destroy() {
    additive.destroy();
    container.destroy({ children: true });
  }

  return { container, startShow, update, destroy };
}
