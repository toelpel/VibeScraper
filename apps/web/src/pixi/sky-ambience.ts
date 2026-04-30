import type { Season } from "@vibescraper/shared";
import { Container, Graphics } from "pixi.js";

/**
 * Sky-ambience layer — sparse cosmetic events that drift across the upper sky
 * to make the city feel alive between gameplay beats. Stage-fixed (screen
 * coords, not world-space), drawn between the rival skyline and the player
 * tower so a plane reads as flying in front of distant buildings but behind
 * the tower itself.
 *
 * Six independent tracks, each with its own cooldown so they spawn naturally:
 *   - Airplane (with rare UFO variant, blinking nav lights)
 *   - Shooting star (deep-night only)
 *   - Bird flock in V-formation (dawn/dusk twilight only)
 *   - Hot-air balloon (day only, very rare)
 *   - Drone (modern touch, hovers then darts)
 *   - Aurora (winter deep-night only, very rare)
 *
 * Everything freezes on pause via `deltaMs=0`. Spawn timers count down in
 * real-ms. Motion is real-time too so the effects don't inherit sim-speed
 * (a 9× speed game shouldn't cause planes to streak by like missiles).
 */

// ─── Track state ───────────────────────────────────────────────────────────

interface Plane {
  isUfo: boolean;
  x: number;
  y: number;
  vx: number;
  bodyW: number;
  /** Per-light strobe phase offsets so the red/green/white blinks aren't synced. */
  strobePhase: number;
  /** UFO color cycle. */
  hue: number;
  /** UFO zigzag drift amplitude. */
  bob: number;
}

interface ShootingStar {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Remaining life in ms (0 = remove). */
  life: number;
  maxLife: number;
  /** Trail points: most recent first. */
  trail: Array<{ x: number; y: number }>;
}

interface BirdFlock {
  leadX: number;
  leadY: number;
  vx: number;
  /** Slight vertical drift across the screen for an organic arc. */
  vy: number;
  birds: Array<{ ox: number; oy: number; flapPhase: number; flapSpeed: number }>;
  /** Color (dark silhouette tint). */
  color: number;
}

interface Balloon {
  x: number;
  y: number;
  vx: number;
  bobPhase: number;
  /** Two stripe colors. */
  c1: number;
  c2: number;
  size: number;
}

interface Drone {
  x: number;
  y: number;
  /** Current drift velocity. */
  vx: number;
  vy: number;
  /** Target velocity for smooth easing. */
  tvx: number;
  tvy: number;
  /** Time until next direction-pick (ms). */
  nextPick: number;
  /** Total life remaining (ms). After this expires, drone flies off. */
  life: number;
  /** Blinking red status light phase. */
  blinkPhase: number;
}

interface Aurora {
  /** 0..1 fade-in/out envelope. */
  intensity: number;
  /** Total life remaining (ms). */
  life: number;
  maxLife: number;
  /** Per-ribbon phase + frequency. */
  ribbons: Array<{ phase: number; freq: number; amp: number; y: number; color: number }>;
}

export interface SkyAmbienceLayer {
  container: Container;
  update: (params: {
    deltaMs: number;
    elapsed: number;
    viewportW: number;
    viewportH: number;
    horizonY: number;
    dayPhase: number;
    season: Season;
    paused?: boolean;
    /**
     * Camera offset relative to the scene's neutral position (camera.x at
     * scene start). Used for horizontal parallax — without this the layer
     * "slides against" the city skylines as the player pans the camera.
     */
    cameraDx?: number;
    /** Vertical camera delta (camera.y - horizonScreenY). */
    cameraDy?: number;
  }) => void;
  destroy: () => void;
}

// ─── Constants (timing in ms, distances in px) ─────────────────────────────

/** Average gap between airplanes (real-time). User asked for ~2 min. */
const PLANE_AVG_INTERVAL_MS = 110_000;
const PLANE_JITTER_MS = 60_000;
/** Probability that a passing aircraft is actually a UFO. */
const UFO_PROBABILITY = 0.12;

/** Shooting stars spawn during deep night with this average gap. */
const STAR_AVG_INTERVAL_MS = 32_000;
const STAR_JITTER_MS = 22_000;

/** Bird flocks during twilight windows (dawn or dusk). */
const FLOCK_AVG_INTERVAL_MS = 70_000;
const FLOCK_JITTER_MS = 60_000;

/** Hot-air balloons during the day, very sparse. */
const BALLOON_AVG_INTERVAL_MS = 360_000;
const BALLOON_JITTER_MS = 240_000;

/** Drones — modern touch, occasional. */
const DRONE_AVG_INTERVAL_MS = 180_000;
const DRONE_JITTER_MS = 120_000;

/** Aurora — only in winter at deep night, rare. */
const AURORA_AVG_INTERVAL_MS = 480_000;
const AURORA_JITTER_MS = 240_000;

const BIRD_PALETTE = [0x1a1a22, 0x222230, 0x101018, 0x2a2230];
const BALLOON_PALETTES: Array<readonly [number, number]> = [
  [0xd64a4a, 0xf5e6c8], // red + cream
  [0xf5b842, 0x1a4a8c], // gold + deep blue
  [0x4a8c5a, 0xf5e6c8], // green + cream
  [0xa84ad6, 0xf5d04a], // purple + yellow
  [0x4a8cd6, 0xf5f5f0], // sky blue + white
];

// ─── Helpers ───────────────────────────────────────────────────────────────

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function pickFrom<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length) % arr.length]!;
}

/** HSL→RGB compact (h 0..1, s/l 0..1). Used for UFO rim cycling + aurora. */
function hslToColor(h: number, s: number, l: number): number {
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  const r = Math.round(f(0) * 255);
  const g = Math.round(f(8) * 255);
  const b = Math.round(f(4) * 255);
  return (r << 16) | (g << 8) | b;
}

// ─── Factory ───────────────────────────────────────────────────────────────

/**
 * Parallax tiers. The skylines use 8% / 18% / 32% (far/mid/near) — we slot in
 * between, biased toward the far end since most of these effects are high in
 * the sky and far from the player tower. Drones live closer to the camera so
 * they get a stronger parallax to read as foreground rather than distant dots.
 */
const FAR_PARALLAX_X = 0.06;
const FAR_PARALLAX_Y = 0.92;
const NEAR_PARALLAX_X = 0.22;
const NEAR_PARALLAX_Y = 0.96;

export function createSkyAmbience(): SkyAmbienceLayer {
  const container = new Container();
  // Two depth tiers, each with a regular + additive Graphics. The far tier
  // hosts everything that reads as "high in the sky" (planes, UFOs, shooting
  // stars, aurora, balloons, birds). The near tier hosts drones, which
  // read as foreground machinery rather than distant dots. Each tier gets
  // its own parallax x/y in the host so panning the camera doesn't make the
  // ambient layer slide against the city skylines.
  const farSky = new Container();
  const nearSky = new Container();
  const gfxLow = new Graphics();
  const gfxGlow = new Graphics();
  gfxGlow.blendMode = "add";
  const gfxNearLow = new Graphics();
  const gfxNearGlow = new Graphics();
  gfxNearGlow.blendMode = "add";
  farSky.addChild(gfxLow, gfxGlow);
  nearSky.addChild(gfxNearLow, gfxNearGlow);
  container.addChild(farSky, nearSky);

  // Singleton trackers (we keep at most one of each on-screen at a time).
  let plane: Plane | null = null;
  let balloon: Balloon | null = null;
  let drone: Drone | null = null;
  let flock: BirdFlock | null = null;
  let aurora: Aurora | null = null;
  const stars: ShootingStar[] = [];

  // Initial cooldowns: spread first spawns out so the player doesn't get a
  // burst of activity in the opening seconds. Shooting stars get a short
  // initial delay because deep night is the most likely starting state for
  // a paused build session.
  let planeCooldown = rand(8_000, 30_000);
  let starCooldown = rand(6_000, 22_000);
  let flockCooldown = rand(20_000, 60_000);
  let balloonCooldown = rand(60_000, 180_000);
  let droneCooldown = rand(40_000, 120_000);
  let auroraCooldown = rand(180_000, 360_000);

  // ─── Spawners ────────────────────────────────────────────────────────────

  function spawnPlane(viewW: number, horizonY: number) {
    const isUfo = Math.random() < UFO_PROBABILITY;
    const dir = Math.random() < 0.5 ? 1 : -1;
    const speed = isUfo ? rand(0.06, 0.10) : rand(0.025, 0.045); // px/ms
    const yMin = horizonY * 0.06;
    const yMax = horizonY * 0.30;
    const startX = dir > 0 ? -120 : viewW + 120;
    plane = {
      isUfo,
      x: startX,
      y: rand(yMin, yMax),
      vx: speed * dir,
      bodyW: isUfo ? rand(28, 36) : rand(20, 28),
      strobePhase: Math.random() * Math.PI * 2,
      hue: Math.random(),
      bob: isUfo ? rand(8, 16) : 0,
    };
  }

  function spawnShootingStar(viewW: number, horizonY: number) {
    const dirX = Math.random() < 0.5 ? 1 : -1;
    const startX = dirX > 0 ? rand(-40, viewW * 0.4) : rand(viewW * 0.6, viewW + 40);
    const startY = rand(0, horizonY * 0.35);
    // Streak diagonally toward horizon.
    const speed = rand(0.9, 1.6); // px/ms
    const angle = rand(0.18, 0.40) * Math.PI; // 32..72° below horizontal
    const life = rand(700, 1200);
    stars.push({
      x: startX,
      y: startY,
      vx: Math.cos(angle) * speed * dirX,
      vy: Math.sin(angle) * speed,
      life,
      maxLife: life,
      trail: [],
    });
  }

  function spawnFlock(viewW: number, horizonY: number) {
    const dir = Math.random() < 0.5 ? 1 : -1;
    const count = 3 + Math.floor(Math.random() * 5);
    const startX = dir > 0 ? -80 : viewW + 80;
    const startY = rand(horizonY * 0.18, horizonY * 0.55);
    const speed = rand(0.05, 0.09) * dir;
    const birds: BirdFlock["birds"] = [];
    // V-formation: lead at index 0; subsequent birds offset in two diverging arms.
    for (let i = 0; i < count; i++) {
      const arm = i === 0 ? 0 : (i % 2 === 0 ? 1 : -1);
      const rank = Math.ceil(i / 2);
      birds.push({
        ox: -rank * 12 * dir,
        oy: arm * rank * 6,
        flapPhase: Math.random() * Math.PI * 2,
        flapSpeed: rand(0.012, 0.020),
      });
    }
    flock = {
      leadX: startX,
      leadY: startY,
      vx: speed,
      vy: rand(-0.005, 0.008),
      birds,
      color: pickFrom(BIRD_PALETTE),
    };
  }

  function spawnBalloon(viewW: number, horizonY: number) {
    const dir = Math.random() < 0.5 ? 1 : -1;
    const startX = dir > 0 ? -60 : viewW + 60;
    const [c1, c2] = pickFrom(BALLOON_PALETTES);
    balloon = {
      x: startX,
      y: rand(horizonY * 0.08, horizonY * 0.45),
      vx: rand(0.012, 0.022) * dir,
      bobPhase: Math.random() * Math.PI * 2,
      c1,
      c2,
      size: rand(14, 22),
    };
  }

  function spawnDrone(viewW: number, horizonY: number) {
    const dir = Math.random() < 0.5 ? 1 : -1;
    const startX = dir > 0 ? -30 : viewW + 30;
    drone = {
      x: startX,
      y: rand(horizonY * 0.30, horizonY * 0.65),
      vx: rand(0.04, 0.08) * dir,
      vy: 0,
      tvx: rand(0.04, 0.08) * dir,
      tvy: 0,
      nextPick: rand(900, 2200),
      life: rand(18_000, 28_000),
      blinkPhase: 0,
    };
  }

  function spawnAurora(horizonY: number) {
    const ribbons: Aurora["ribbons"] = [];
    const count = 3 + Math.floor(Math.random() * 2);
    for (let i = 0; i < count; i++) {
      // Greens and cyans dominate, occasional violet.
      const hue = i === count - 1 && Math.random() < 0.4
        ? rand(0.78, 0.85)
        : rand(0.36, 0.52);
      ribbons.push({
        phase: Math.random() * Math.PI * 2,
        freq: rand(0.0040, 0.0080),
        amp: rand(8, 18),
        y: rand(horizonY * 0.06, horizonY * 0.30) + i * 14,
        color: hslToColor(hue, 0.7, 0.55),
      });
    }
    const life = rand(60_000, 120_000);
    aurora = { intensity: 0, life, maxLife: life, ribbons };
  }

  // ─── Update ──────────────────────────────────────────────────────────────

  function update(params: {
    deltaMs: number;
    elapsed: number;
    viewportW: number;
    viewportH: number;
    horizonY: number;
    dayPhase: number;
    season: Season;
    paused?: boolean;
    cameraDx?: number;
    cameraDy?: number;
  }) {
    const dt = params.paused === true ? 0 : Math.min(params.deltaMs, 100);
    const w = params.viewportW;
    const horizon = params.horizonY;
    const phase = params.dayPhase;
    const isNight = phase < 0.25;
    const isDay = phase > 0.55;
    const isTwilight = phase >= 0.05 && phase < 0.45;
    const isDeepNight = phase < 0.10;

    // ─── Cooldowns + spawn triggers ─────────────────────────────────────
    if (dt > 0) {
      planeCooldown -= dt;
      if (planeCooldown <= 0 && plane === null) {
        spawnPlane(w, horizon);
        planeCooldown = PLANE_AVG_INTERVAL_MS + rand(-PLANE_JITTER_MS, PLANE_JITTER_MS);
      }
      starCooldown -= dt;
      if (starCooldown <= 0) {
        if (isNight) {
          spawnShootingStar(w, horizon);
          // Faster cadence on deeper nights so they feel ambient, not staged.
          const factor = isDeepNight ? 1.0 : 1.6;
          starCooldown = (STAR_AVG_INTERVAL_MS + rand(-STAR_JITTER_MS, STAR_JITTER_MS)) * factor;
        } else {
          // Re-check soon when not night yet.
          starCooldown = 8_000;
        }
      }
      flockCooldown -= dt;
      if (flockCooldown <= 0 && flock === null) {
        if (isTwilight) {
          spawnFlock(w, horizon);
          flockCooldown = FLOCK_AVG_INTERVAL_MS + rand(-FLOCK_JITTER_MS, FLOCK_JITTER_MS);
        } else {
          flockCooldown = 12_000;
        }
      }
      balloonCooldown -= dt;
      if (balloonCooldown <= 0 && balloon === null) {
        if (isDay) {
          spawnBalloon(w, horizon);
          // Summer + spring slightly more likely (already-rare → we just don't
          // delay extra in those seasons).
          const seasonFactor = params.season === "summer" || params.season === "spring" ? 0.7 : 1.0;
          balloonCooldown = (BALLOON_AVG_INTERVAL_MS + rand(-BALLOON_JITTER_MS, BALLOON_JITTER_MS)) * seasonFactor;
        } else {
          balloonCooldown = 30_000;
        }
      }
      droneCooldown -= dt;
      if (droneCooldown <= 0 && drone === null) {
        // Drones in day or twilight, not at deep night.
        if (!isDeepNight) {
          spawnDrone(w, horizon);
          droneCooldown = DRONE_AVG_INTERVAL_MS + rand(-DRONE_JITTER_MS, DRONE_JITTER_MS);
        } else {
          droneCooldown = 20_000;
        }
      }
      auroraCooldown -= dt;
      if (auroraCooldown <= 0 && aurora === null) {
        if (params.season === "winter" && isDeepNight) {
          spawnAurora(horizon);
          auroraCooldown = AURORA_AVG_INTERVAL_MS + rand(-AURORA_JITTER_MS, AURORA_JITTER_MS);
        } else {
          auroraCooldown = 60_000;
        }
      }
    }

    // ─── Parallax: shift each tier proportional to how the camera moved
    //     since scene-start. Mirrors the skyline parallax in game-scene.ts
    //     so a panning camera doesn't make ambient effects slide against
    //     the city silhouettes. Zoom is reflected because camera.x/y
    //     shift to keep the focus point stable during zoom.
    const cdx = params.cameraDx ?? 0;
    const cdy = params.cameraDy ?? 0;
    farSky.x = cdx * FAR_PARALLAX_X;
    farSky.y = cdy * FAR_PARALLAX_Y;
    nearSky.x = cdx * NEAR_PARALLAX_X;
    nearSky.y = cdy * NEAR_PARALLAX_Y;

    // ─── Render ─────────────────────────────────────────────────────────
    gfxLow.clear();
    gfxGlow.clear();
    gfxNearLow.clear();
    gfxNearGlow.clear();

    // ─── Aurora (drawn first — sits behind everything else in this layer) ──
    if (aurora) {
      aurora.life -= dt;
      // Triangular intensity envelope: ramp up over the first 15%, hold,
      // ramp down over the last 25%.
      const t = 1 - aurora.life / aurora.maxLife;
      let env: number;
      if (t < 0.15) env = t / 0.15;
      else if (t > 0.75) env = (1 - t) / 0.25;
      else env = 1;
      aurora.intensity = Math.max(0, Math.min(1, env));
      // Fade out gracefully if season/night ended mid-life (player slept on
      // a long pause and woke up at noon).
      if (params.season !== "winter" || phase > 0.20) aurora.intensity *= 0.6;

      const baseAlpha = 0.22 * aurora.intensity;
      for (const r of aurora.ribbons) {
        if (dt > 0) r.phase += dt * 0.0006;
        // Sample the sin-wave at horizontal steps; each segment gets a soft
        // vertical halo via stacked translucent ellipses.
        const segs = 32;
        const segW = w / segs;
        for (let i = 0; i <= segs; i++) {
          const x = i * segW;
          const wobble = Math.sin(x * r.freq + r.phase) * r.amp
            + Math.sin(x * r.freq * 2.3 + r.phase * 1.7) * r.amp * 0.35;
          const cy = r.y + wobble;
          // Vertical column of soft tint — an ellipse at each sample.
          gfxLow.ellipse(x, cy, segW * 0.7, 22).fill({ color: r.color, alpha: baseAlpha * 0.18 });
          gfxLow.ellipse(x, cy, segW * 0.5, 14).fill({ color: r.color, alpha: baseAlpha * 0.32 });
          gfxGlow.ellipse(x, cy, segW * 0.4, 6).fill({ color: r.color, alpha: baseAlpha * 0.45 });
        }
      }
      if (aurora.life <= 0) aurora = null;
    }

    // ─── Bird flock ──────────────────────────────────────────────────────
    if (flock) {
      flock.leadX += flock.vx * dt;
      flock.leadY += flock.vy * dt;
      // De-spawn off-screen.
      if (flock.leadX < -180 || flock.leadX > w + 180) {
        flock = null;
      } else {
        for (const b of flock.birds) {
          if (dt > 0) b.flapPhase += b.flapSpeed * dt;
          const bx = flock.leadX + b.ox;
          const by = flock.leadY + b.oy;
          // Wing-flap: two short strokes. Position changes the wing tilt over time.
          const wing = Math.sin(b.flapPhase);
          const span = 5 + Math.abs(wing) * 1.5;
          const tilt = wing * 2.2;
          // Body dot
          gfxLow.circle(bx, by, 0.9).fill({ color: flock.color, alpha: 0.85 });
          // Two diagonal wing strokes forming an "M" silhouette
          gfxLow
            .moveTo(bx - span, by + tilt)
            .lineTo(bx, by - 0.8)
            .lineTo(bx + span, by + tilt)
            .stroke({ color: flock.color, width: 0.9, alpha: 0.85 });
        }
      }
    }

    // ─── Shooting stars ──────────────────────────────────────────────────
    for (let i = stars.length - 1; i >= 0; i--) {
      const s = stars[i]!;
      s.life -= dt;
      if (s.life <= 0) {
        stars.splice(i, 1);
        continue;
      }
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      // Track the trail. Cap to last 14 points for cheap rendering.
      s.trail.unshift({ x: s.x, y: s.y });
      if (s.trail.length > 14) s.trail.length = 14;

      const lifeT = s.life / s.maxLife; // 1=fresh, 0=dead
      // Trail: thin line that fades along its length.
      for (let p = 0; p < s.trail.length - 1; p++) {
        const a = s.trail[p]!;
        const b = s.trail[p + 1]!;
        const segAlpha = (1 - p / s.trail.length) * lifeT;
        gfxGlow
          .moveTo(a.x, a.y)
          .lineTo(b.x, b.y)
          .stroke({ color: 0xfff5d0, width: 1.4 - p * 0.06, alpha: segAlpha });
      }
      // Bright head — additive halo + crisp core.
      const headAlpha = Math.min(1, lifeT * 1.2);
      gfxGlow.circle(s.x, s.y, 4.5).fill({ color: 0xfff8e0, alpha: 0.18 * headAlpha });
      gfxGlow.circle(s.x, s.y, 2.4).fill({ color: 0xffffff, alpha: 0.55 * headAlpha });
      gfxGlow.circle(s.x, s.y, 1.0).fill({ color: 0xffffff, alpha: 0.95 * headAlpha });
    }

    // ─── Hot-air balloon ─────────────────────────────────────────────────
    if (balloon) {
      balloon.x += balloon.vx * dt;
      if (dt > 0) balloon.bobPhase += dt * 0.0010;
      const bobY = balloon.y + Math.sin(balloon.bobPhase) * 1.2;
      if (balloon.x < -80 || balloon.x > w + 80) {
        balloon = null;
      } else {
        const bx = balloon.x;
        const by = bobY;
        const r = balloon.size;
        // Drop shadow under basket
        // Balloon body — onion shape (circle + tapered base)
        gfxLow.ellipse(bx, by, r, r * 1.05).fill({ color: balloon.c1 });
        // Vertical stripe band (alternate color)
        gfxLow.ellipse(bx, by, r * 0.45, r * 1.05).fill({ color: balloon.c2 });
        // Highlight glint on the right
        gfxLow.ellipse(bx + r * 0.45, by - r * 0.3, r * 0.18, r * 0.32).fill({ color: 0xffffff, alpha: 0.22 });
        // Tapered cone at base
        gfxLow
          .moveTo(bx - r * 0.55, by + r * 0.85)
          .lineTo(bx + r * 0.55, by + r * 0.85)
          .lineTo(bx + r * 0.18, by + r * 1.25)
          .lineTo(bx - r * 0.18, by + r * 1.25)
          .closePath()
          .fill({ color: balloon.c1 });
        // Suspension lines + basket
        const basketY = by + r * 1.25 + r * 0.45;
        gfxLow
          .moveTo(bx - r * 0.4, by + r * 1.2)
          .lineTo(bx - r * 0.35, basketY)
          .moveTo(bx + r * 0.4, by + r * 1.2)
          .lineTo(bx + r * 0.35, basketY)
          .stroke({ color: 0x222222, width: 0.8, alpha: 0.7 });
        gfxLow
          .rect(bx - r * 0.4, basketY, r * 0.8, r * 0.35)
          .fill({ color: 0x6a4a2a });
      }
    }

    // ─── Drone ───────────────────────────────────────────────────────────
    if (drone) {
      drone.life -= dt;
      drone.nextPick -= dt;
      if (drone.nextPick <= 0) {
        // Pick a new target velocity. Bias toward continuing the current
        // direction so the drone doesn't ping-pong wildly.
        const sameDir = Math.sign(drone.vx) || (Math.random() < 0.5 ? 1 : -1);
        drone.tvx = rand(0.02, 0.07) * sameDir * (Math.random() < 0.25 ? -1 : 1);
        drone.tvy = rand(-0.025, 0.025);
        // Occasional hover (zero target velocity).
        if (Math.random() < 0.18) {
          drone.tvx = 0;
          drone.tvy = 0;
        }
        drone.nextPick = rand(900, 2400);
      }
      // Smooth-ease toward target velocity.
      const ease = Math.min(1, dt * 0.004);
      drone.vx += (drone.tvx - drone.vx) * ease;
      drone.vy += (drone.tvy - drone.vy) * ease;
      drone.x += drone.vx * dt;
      drone.y += drone.vy * dt;
      drone.blinkPhase += dt;
      // De-spawn off-screen, or after life-timer expires.
      const offScreen = drone.x < -50 || drone.x > w + 50 || drone.y > horizon * 0.85;
      if (offScreen || drone.life <= 0) {
        drone = null;
      } else {
        const dx = drone.x;
        const dy = drone.y;
        // Drones render into the NEAR tier so they parallax stronger and
        // read as foreground machinery rather than distant sky dots.
        gfxNearLow
          .moveTo(dx - 4, dy - 2)
          .lineTo(dx + 4, dy + 2)
          .moveTo(dx - 4, dy + 2)
          .lineTo(dx + 4, dy - 2)
          .stroke({ color: 0x111118, width: 1.2, alpha: 0.85 });
        // Rotor dots (faint blur via two stacked circles).
        for (const dxn of [-4, 4]) for (const dyn of [-2, 2]) {
          gfxNearLow.circle(dx + dxn, dy + dyn, 1.6).fill({ color: 0x222230, alpha: 0.65 });
          gfxNearLow.circle(dx + dxn, dy + dyn, 2.6).fill({ color: 0x000000, alpha: 0.10 });
        }
        // Blinking red status light (~1.5 Hz).
        const blink = (Math.sin(drone.blinkPhase * 0.0095) + 1) * 0.5;
        if (blink > 0.85) {
          gfxNearGlow.circle(dx, dy, 2.4).fill({ color: 0xff5050, alpha: 0.55 });
          gfxNearGlow.circle(dx, dy, 1.0).fill({ color: 0xff8080, alpha: 0.95 });
        }
      }
    }

    // ─── Airplane / UFO ──────────────────────────────────────────────────
    if (plane) {
      plane.x += plane.vx * dt;
      plane.strobePhase += dt * 0.005;
      if (plane.isUfo) {
        plane.hue = (plane.hue + dt * 0.0006) % 1;
      }
      // De-spawn when fully off-screen.
      const margin = 140;
      if (plane.x < -margin || plane.x > w + margin) {
        plane = null;
      } else {
        const dir = Math.sign(plane.vx) || 1;
        const px = plane.x;
        // UFO bobs vertically; airplane stays at constant Y.
        const py = plane.isUfo
          ? plane.y + Math.sin(plane.strobePhase * 0.7) * plane.bob
          : plane.y;
        const bw = plane.bodyW;

        if (plane.isUfo) {
          // Disc body — flat ellipse with darker dome on top.
          gfxLow.ellipse(px, py, bw * 0.9, bw * 0.22).fill({ color: 0x33384a, alpha: 0.92 });
          // Dome
          gfxLow.ellipse(px, py - bw * 0.12, bw * 0.32, bw * 0.18).fill({ color: 0x6a78a0, alpha: 0.85 });
          // Underside lights — three small windows
          for (let i = -1; i <= 1; i++) {
            gfxLow.circle(px + i * bw * 0.32, py + bw * 0.12, 1.2).fill({ color: 0xffe888, alpha: 0.85 });
          }
          // Cycling rim glow (additive)
          const rim = hslToColor(plane.hue, 0.85, 0.55);
          for (let r = 0; r < 4; r++) {
            gfxGlow.ellipse(px, py, bw * (0.95 + r * 0.18), bw * (0.24 + r * 0.06))
              .fill({ color: rim, alpha: 0.18 - r * 0.04 });
          }
          // Pulse beacon: bright when strobe peaks.
          const pulse = (Math.sin(plane.strobePhase * 1.3) + 1) * 0.5;
          if (pulse > 0.7) {
            gfxGlow.circle(px, py + bw * 0.25, 2.6).fill({ color: rim, alpha: 0.7 });
          }
        } else {
          // Airplane silhouette — fuselage + swept wings + tailfin.
          // At deep night the body alpha drops so only the lights pop.
          const bodyAlpha = phase < 0.20 ? 0.25 : phase < 0.45 ? 0.55 : 0.78;
          const bodyColor = phase < 0.45 ? 0x202535 : 0x3a4258;
          // Fuselage
          gfxLow.ellipse(px, py, bw * 0.5, 1.6).fill({ color: bodyColor, alpha: bodyAlpha });
          // Wings (wider, swept back relative to direction)
          const sweepX = -dir * bw * 0.05;
          gfxLow
            .moveTo(px + sweepX, py)
            .lineTo(px + sweepX - dir * bw * 0.45, py + bw * 0.35)
            .lineTo(px + sweepX - dir * bw * 0.20, py + bw * 0.05)
            .closePath()
            .fill({ color: bodyColor, alpha: bodyAlpha });
          gfxLow
            .moveTo(px + sweepX, py)
            .lineTo(px + sweepX - dir * bw * 0.45, py - bw * 0.30)
            .lineTo(px + sweepX - dir * bw * 0.20, py - bw * 0.02)
            .closePath()
            .fill({ color: bodyColor, alpha: bodyAlpha });
          // Tailfin
          gfxLow
            .moveTo(px - dir * bw * 0.45, py)
            .lineTo(px - dir * bw * 0.55, py - bw * 0.22)
            .lineTo(px - dir * bw * 0.35, py)
            .closePath()
            .fill({ color: bodyColor, alpha: bodyAlpha });

          // Contrail behind the plane — short streak fading toward tail.
          const trailLen = bw * 2.2;
          for (let t = 0; t < 8; t++) {
            const tt = t / 7;
            const tx = px - dir * (bw * 0.55 + tt * trailLen);
            const ty = py + (Math.random() - 0.5) * 0.4;
            gfxLow.circle(tx, ty, 0.8 + tt * 0.4)
              .fill({ color: 0xeaecf2, alpha: 0.18 * (1 - tt) });
          }

          // Nav lights (additive). Wingtips: red on port (left from cockpit
          // perspective = behind direction), green on starboard. White
          // strobes on tail + belly. Strobe 1Hz, nav steady.
          const wingTipBackY = py + bw * 0.35;
          const wingTipFrontY = py - bw * 0.30;
          const wingTipBackX = px - dir * bw * 0.45;
          const wingTipFrontX = px - dir * bw * 0.45;
          // Steady navs
          gfxGlow.circle(wingTipBackX, wingTipBackY, 1.2).fill({ color: 0xff3030, alpha: 0.95 });
          gfxGlow.circle(wingTipBackX, wingTipBackY, 3.0).fill({ color: 0xff3030, alpha: 0.20 });
          gfxGlow.circle(wingTipFrontX, wingTipFrontY, 1.2).fill({ color: 0x40ff60, alpha: 0.95 });
          gfxGlow.circle(wingTipFrontX, wingTipFrontY, 3.0).fill({ color: 0x40ff60, alpha: 0.20 });
          // White strobe — bright spike, then off.
          const strobe = Math.sin(plane.strobePhase) > 0.92 ? 1 : 0;
          if (strobe > 0) {
            const tailX = px - dir * bw * 0.50;
            gfxGlow.circle(tailX, py - bw * 0.20, 5).fill({ color: 0xffffff, alpha: 0.55 });
            gfxGlow.circle(tailX, py - bw * 0.20, 2).fill({ color: 0xffffff, alpha: 0.95 });
            // Belly strobe slightly out of phase
          }
          const strobe2 = Math.sin(plane.strobePhase + 1.5) > 0.92 ? 1 : 0;
          if (strobe2 > 0) {
            gfxGlow.circle(px + dir * bw * 0.10, py + bw * 0.05, 4).fill({ color: 0xffffff, alpha: 0.50 });
            gfxGlow.circle(px + dir * bw * 0.10, py + bw * 0.05, 1.6).fill({ color: 0xffffff, alpha: 0.95 });
          }
        }
      }
    }
  }

  function destroy() {
    container.destroy({ children: true });
  }

  return { container, update, destroy };
}
