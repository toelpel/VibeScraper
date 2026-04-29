import { CELL_PX } from "@vibescraper/shared";
import { Container, Graphics, Sprite, type Texture } from "pixi.js";
import {
  getCachedVehicleTexture,
  getVehicleAssets,
  hasVehicleAssets,
  warmVehicleAssets,
  type VehicleAsset,
} from "./vehicle-asset-loader.js";
import {
  getCachedDecorTexture,
  getDecorAssetsByKind,
  getPedestrianAnimation,
  warmDecorAssets,
  type DecorAsset,
} from "./street-decor-asset-loader.js";

/**
 * Street-life layer — sidewalk pedestrians + a sparse car flow.
 *
 * Lives in WORLD space (added to the game's `world` container) so it pans
 * and zooms with the player tower. The simulation is entirely cosmetic:
 * agents start off-screen, walk/drive past, and despawn off-screen. They do
 * not interact with placed rooms; their goal is to make the street level
 * feel populated rather than diorama-static.
 *
 * Spawn density is bounded to keep this cheap (~7 walkers + 3 cars).
 * At night the cars' headlights and taillights light up; in daytime they're
 * subtle silhouettes so the feature reads as "life continues" rather than
 * "look at the lighting".
 */

interface Walker {
  x: number;
  vx: number;
  /** Slight lateral offset on the sidewalk (so they don't all share one y). */
  laneY: number;
  /** Sprite asset chosen at spawn — null until at least one PNG has loaded. */
  asset: DecorAsset | null;
  /** Mounted Sprite child of `walkersContainer`, or null if asset isn't ready. */
  sprite: Sprite | null;
  /**
   * Cached animation frames for this walker's base asset, or null if no
   * walk-cycle exists yet. The frame cycler reads this on each tick;
   * when null, the sprite stays on its static texture.
   */
  walkFrames: Texture[] | null;
  /** Animation phase (0..walkFrames.length), advanced by deltaMs. */
  framePhase: number;
  /** Real-time ms remaining until despawn (set when leaving viewport). */
  fadeMs: number;
  alive: boolean;
}

interface Vehicle {
  x: number;
  vx: number;
  /** Lane y-offset; positive lanes drive left→right, negative right→left. */
  laneY: number;
  /** Body length (px) — matches the asset's intended display width. */
  len: number;
  /** Asset descriptor; `null` until at least one vehicle PNG has loaded. */
  asset: VehicleAsset | null;
  /** Headlight tint for the at-night light cone (sprite has its own bulb baked in). */
  headlight: number;
  taillight: number;
  /** True for emergency vehicles → blue/red flasher overlay. */
  emergency: boolean;
  /** Sprite mounted in the vehicles container, or null if the asset isn't loaded yet. */
  sprite: Sprite | null;
  alive: boolean;
}

export interface StreetLifeLayer {
  container: Container;
  /** Step the simulation. Pass the current camera viewport so we know spawn ranges. */
  update: (params: {
    deltaMs: number;
    elapsed: number;
    /** Real-world horizontal range visible around the camera (in world px). */
    viewMinX: number;
    viewMaxX: number;
    /** 0 (deep night) .. 1 (full day). */
    dayPhase: number;
    /** When true, pedestrians + vehicles freeze (still rendered, just static). */
    paused?: boolean;
  }) => void;
  destroy: () => void;
}

// Crowd density tuned to feel "city alive" without overwhelming the canvas.
// 7 → 5 → 3 across playtest rounds: with sprite-based + animated walkers,
// 5 simultaneous read as "rush hour" rather than the meditative pace the
// tower interior sets. Halving spawn density also halves how often the
// walker pool churns, which is calmer per-cell.
const MAX_WALKERS = 3;
// Bumped from 2 → 4 so both directions are visibly populated. With 50/50
// direction roll on spawn and 4 simultaneous vehicles, every street scene
// has at least one going each way ~94% of the time (1 - 2 × 0.5⁴).
const MAX_VEHICLES = 4;

/**
 * Coordinate system: floor 0's slab line is at world y=0; positive y extends
 * DOWNWARD into the dirt (basements live at positive y). The asphalt strip
 * rendered by groundWorld occupies y ∈ [-4, 0] with a gold kerb line at y=-1.
 *
 * To keep ambient agents firmly above-ground (so they don't poke into the
 * area reserved for future basement floors / metro), we anchor:
 *   - Pedestrians: SIDEWALK_Y = -2, feet at y=0 (touch the kerb), body and
 *     head reach up to y≈-7. They walk on the kerb.
 *   - Vehicles: ROAD_Y = -7. Wheels (drawn at py+5) center on y=-2, which
 *     puts them inside the asphalt strip; body top sits at y=-8 (~8 px
 *     above the kerb). Reads as a car on the street, never as an
 *     underground tram in the dirt below.
 */
const SIDEWALK_Y = -3;
const ROAD_Y = -7;

const PEDESTRIAN_SPEED_PX_MS = 0.025; // ~ 1 cell / 1.3 s
const CAR_SPEED_PX_MS = 0.09;          // ~ 1 cell / 360 ms — calm city pace
                                       // (halved from 0.18 after sprite-cars
                                       // made the previous "brisk" pace read
                                       // as freeway-fast on a city street)

/**
 * Per-asset speed multiplier on top of the base pedestrian speed. Five
 * rounds of playtest tuning settled on walkers ≈0.28× and jogger ≈0.33×.
 * The original 0.025 px/ms felt "rushed" at every density we tried —
 * sprite-rendered pedestrians read as smaller-and-faster than the old
 * vector blobs, so the multiplier had to drop more than expected.
 */
function pedestrianSpeedMul(asset: DecorAsset | null): number {
  if (!asset) return 0.28;
  if (asset.id.includes("jogger")) return 0.33;
  return 0.28;
}

const PALETTE_BODY = [0xc66a3a, 0x4a7ab0, 0x6a8a3a, 0x9a4070, 0xb86a8a, 0x4a3a6a, 0xc8a85a];
const PALETTE_HAIR = [0x2a1810, 0x6a4028, 0xa07252, 0xd0a878, 0x8a8a8a];
// Vehicle bodies are now sprite-based (see vehicle-asset-loader.ts), so
// the procedural color palette is no longer needed.

/**
 * Walk-cycle frame rate. Real-world walking is roughly 2 strides/second,
 * so a 4-frame cycle wants ~8 fps to match — a hair faster reads as
 * "alive but not cartoonish".
 */
const WALK_FPS = 7;

function pick<T>(arr: readonly T[], r: number): T {
  // r may be negative — JS `%` preserves the sign of the dividend, so callers
  // that pass `(worldX * k) % 1` get a (-1, 1) value, which would index `arr[-n]`
  // and return undefined. That undefined then poisoned `.fill({color})` and
  // aborted the entire ticker pass, leaving the canvas black on first mount
  // (before sprite textures cached and the fallback rect path stopped firing).
  const len = arr.length;
  const idx = ((Math.floor(r * len) % len) + len) % len;
  return arr[idx]!;
}

function rand(): number {
  return Math.random();
}

export function createStreetLife(): StreetLifeLayer {
  const container = new Container();
  // Walker shadows + procedural fallback bodies (for the warm-up window
  // before pedestrian PNGs load).
  const walkersGfx = new Graphics();
  // Sprite-based pedestrians. Each Walker owns one Sprite child here.
  const walkersContainer = new Container();
  // Sprite-based vehicles. Each Vehicle owns one Sprite child here.
  // Cars facing right use scale.x = 1; cars facing left use scale.x = -1.
  const vehiclesContainer = new Container();
  // Cast shadows + cosmetic outlines drawn underneath the sprites.
  const vehicleShadowsGfx = new Graphics();
  // Headlight cones use additive blend for a real "lamp" feel at night.
  const lightsGfx = new Graphics();
  lightsGfx.blendMode = "add";
  // Order: shadows under sprites, vehicles above pedestrians (cars
  // visually pass in front of folks on the sidewalk), lights on top of
  // everything so headlight cones cross over walkers at night.
  container.addChild(walkersGfx, walkersContainer, vehicleShadowsGfx, vehiclesContainer, lightsGfx);

  // Kick off async asset loads (fire-and-forget). While loading, the
  // street stays empty for ~1 sec on first run (acceptable trade-off vs.
  // mixing graphics+sprites mid-spawn).
  void warmVehicleAssets();
  void warmDecorAssets();

  const walkers: Walker[] = [];
  const vehicles: Vehicle[] = [];
  // Local clock for animated visuals (emergency flasher) — only advances
  // when the sim isn't paused. Using app.ticker's `elapsed` directly would
  // keep the blue-red strobe blinking on a paused screen, which is exactly
  // the contradiction the player just reported about cars.
  let visualClock = 0;

  function pickPedestrianAsset(): DecorAsset | null {
    const all = getDecorAssetsByKind("pedestrian");
    if (all.length === 0) return null;
    return all[Math.floor(rand() * all.length)] ?? all[0]!;
  }

  function spawnWalker(viewMinX: number, viewMaxX: number): Walker {
    const goingRight = rand() < 0.5;
    const margin = 80;
    const asset = pickPedestrianAsset();
    const mul = pedestrianSpeedMul(asset);
    // Tighter random spread (0.85..1.15) than the old (0.7..1.4): extreme
    // variance was making some walkers feel "rushed" relative to others.
    return {
      x: goingRight ? viewMinX - margin - rand() * 60 : viewMaxX + margin + rand() * 60,
      vx: (goingRight ? 1 : -1) * (PEDESTRIAN_SPEED_PX_MS * mul * (0.85 + rand() * 0.3)),
      // All pedestrians sit on the same sidewalk y now that they're sprite-
      // based — the small lateral jitter that used to read as "depth" only
      // worked when the walker was a 3-px-wide rectangle. With detailed
      // sprites the offset just looked like a layout bug.
      laneY: SIDEWALK_Y,
      asset,
      sprite: null,
      walkFrames: null,
      framePhase: rand() * 4, // desynchronize cycles across walkers
      fadeMs: 0,
      alive: true,
    };
  }

  function ensureWalkerSprite(w: Walker): void {
    if (w.sprite || !w.asset) return;
    const tex = getCachedDecorTexture(w.asset.url);
    if (!tex) return;
    const sp = new Sprite(tex);
    sp.anchor.set(0.5, 1);
    w.sprite = sp;
    walkersContainer.addChild(sp);
    // Try to bind the walk-cycle frames if they're already loaded.
    w.walkFrames = getPedestrianAnimation(w.asset.id, "walk");
  }

  function disposeWalkerSprite(w: Walker): void {
    if (w.sprite) {
      w.sprite.destroy();
      w.sprite = null;
    }
  }

  /**
   * Pick a sprite asset for a new vehicle, weighted so common cars dominate
   * but bus/ambulance still show up occasionally for visual variety.
   */
  function pickVehicleAsset(): VehicleAsset | null {
    const all = getVehicleAssets();
    if (all.length === 0) return null;
    // Weight by kind. Sedan/hatchback/sports_car are common; taxi+van are
    // mid-frequency; bus+ambulance are rare specials. The weight is per-
    // ASSET, so if we have e.g. 3 sedan variants they'll collectively get
    // 3× the weight of a single bus asset — which matches reality.
    const KIND_WEIGHT: Record<VehicleAsset["kind"], number> = {
      sedan: 5,
      hatchback: 4,
      sports_car: 3,
      taxi: 3,
      delivery_van: 2,
      pickup_truck: 2,
      // Motorcycles excluded from moving traffic — the sprite is shown
      // without a rider, so a self-driving bike at full speed reads as
      // a glitch. They still spawn as parked decor (see drawCar).
      motorcycle: 0,
      bus: 1,
      ambulance: 1,
      food_truck: 1,
    };
    const weighted: VehicleAsset[] = [];
    for (const a of all) {
      const w = KIND_WEIGHT[a.kind];
      for (let i = 0; i < w; i++) weighted.push(a);
    }
    if (weighted.length === 0) return all[0]!;
    return weighted[Math.floor(rand() * weighted.length)] ?? all[0]!;
  }

  function spawnVehicle(viewMinX: number, viewMaxX: number): Vehicle {
    const goingRight = rand() < 0.5;
    const margin = 200;
    const asset = pickVehicleAsset();
    const isEmergency = asset?.kind === "ambulance";
    const isTaxi = asset?.kind === "taxi";
    return {
      x: goingRight ? viewMinX - margin : viewMaxX + margin,
      vx: (goingRight ? 1 : -1) * (CAR_SPEED_PX_MS * (0.7 + rand() * 0.6)),
      // Both directions sit on the same asphalt y. The previous ±1 lane
      // offset was a depth cue that worked for the procedural-graphics
      // era, but with sprite-rendered cars it became visibly an "left-
      // going cars float 2 px higher" bug. Keeping a single y eliminates
      // that asymmetry; depth is implied by car sizes + parallax instead.
      laneY: ROAD_Y,
      len: asset?.displayLen ?? 18,
      asset,
      headlight: isTaxi ? 0xffd079 : 0xfff0c0,
      taillight: isEmergency ? 0xff3a1a : 0xff5a3a,
      emergency: isEmergency,
      sprite: null,
      alive: true,
    };
  }

  function ensureVehicleSprite(v: Vehicle): void {
    if (v.sprite || !v.asset) return;
    const tex = getCachedVehicleTexture(v.asset.url);
    if (!tex) return; // Asset still loading — try again next frame.
    const sp = new Sprite(tex);
    // Scale so the sprite's display width matches v.len in world px.
    const scale = v.len / sp.width;
    sp.scale.set(scale);
    // Anchor at horizontal center, vertical bottom — places the wheels on
    // the road surface.
    sp.anchor.set(0.5, 1);
    v.sprite = sp;
    vehiclesContainer.addChild(sp);
  }

  function disposeVehicleSprite(v: Vehicle): void {
    if (v.sprite) {
      v.sprite.destroy();
      v.sprite = null;
    }
  }

  function update(params: {
    deltaMs: number;
    elapsed: number;
    viewMinX: number;
    viewMaxX: number;
    dayPhase: number;
    paused?: boolean;
  }): void {
    const { deltaMs, viewMinX, viewMaxX, dayPhase, paused = false } = params;
    const dt = paused ? 0 : Math.min(deltaMs, 100); // safety cap on tab-resume jumps
    visualClock += dt;
    const margin = 120;

    // --- Tend population ---
    // Spawning still runs while paused so that loading a save (or pausing
    // mid-game) doesn't show an empty street. The agents just stand frozen.
    while (walkers.length < MAX_WALKERS) walkers.push(spawnWalker(viewMinX, viewMaxX));
    // Only spawn vehicles once at least one sprite is loaded — avoids the
    // visible "ghost car" frame between spawn and texture-ready.
    if (hasVehicleAssets()) {
      while (vehicles.length < MAX_VEHICLES) vehicles.push(spawnVehicle(viewMinX, viewMaxX));
    }

    // --- Step + cull walkers ---
    for (const w of walkers) {
      if (!w.alive) continue;
      w.x += w.vx * dt;
      // Frame phase advances proportionally to *speed* — a slower walker
      // animates slower, which keeps strides visually attached to forward
      // travel and avoids the "moonwalk" look where feet stride at a
      // constant rate while the body drifts at any speed.
      const speedFrac = Math.abs(w.vx) / PEDESTRIAN_SPEED_PX_MS;
      w.framePhase += dt * (WALK_FPS / 1000) * speedFrac;
      const offScreen =
        (w.vx > 0 && w.x > viewMaxX + margin) ||
        (w.vx < 0 && w.x < viewMinX - margin);
      if (offScreen) w.alive = false;
    }
    for (let i = walkers.length - 1; i >= 0; i--) {
      const w = walkers[i]!;
      if (!w.alive) {
        disposeWalkerSprite(w);
        walkers.splice(i, 1);
      }
    }

    // --- Step + cull vehicles ---
    for (const v of vehicles) {
      if (!v.alive) continue;
      v.x += v.vx * dt;
      const offScreen =
        (v.vx > 0 && v.x > viewMaxX + margin + 80) ||
        (v.vx < 0 && v.x < viewMinX - margin - 80);
      if (offScreen) v.alive = false;
    }
    for (let i = vehicles.length - 1; i >= 0; i--) {
      const v = vehicles[i]!;
      if (!v.alive) {
        disposeVehicleSprite(v);
        vehicles.splice(i, 1);
      }
    }

    // --- Render walkers ---
    // Pedestrians are sprite-based now. Each walker owns a Sprite child of
    // `walkersContainer`; we update position + horizontal flip + animation
    // frame per tick. Procedural shadow + procedural-fallback body still
    // live in walkersGfx for the warm-up window.
    walkersGfx.clear();
    for (const w of walkers) {
      ensureWalkerSprite(w);
      const px = w.x;
      const py = w.laneY;
      const goingRight = w.vx > 0;

      // Drop shadow on the kerb — always visible, even before the sprite
      // texture is ready, so spawn moments don't flicker an empty silhouette.
      walkersGfx.ellipse(px, py + 2.6, 2.4, 0.7).fill({ color: 0x000000, alpha: 0.32 });

      if (w.sprite) {
        // Try to lazy-bind the walk-cycle if it just finished loading.
        if (!w.walkFrames && w.asset) {
          w.walkFrames = getPedestrianAnimation(w.asset.id, "walk");
        }
        // Frame cycler — pick the current frame texture, or stick with
        // the static pose if no animation exists yet.
        if (w.walkFrames && w.walkFrames.length > 0) {
          const idx = Math.floor(w.framePhase) % w.walkFrames.length;
          const frame = w.walkFrames[idx];
          if (frame && w.sprite.texture !== frame) {
            w.sprite.texture = frame;
          }
        }
        // Pedestrians read at ~10 px head-to-toe (was 7.5; bumped 30% per
        // playtest — felt too small relative to the sprite-rendered cars).
        // Recompute every frame because the texture may have just been
        // swapped to an animation frame with different dimensions.
        const targetH = 10;
        const baseScale = targetH / w.sprite.texture.height;
        w.sprite.scale.set((goingRight ? 1 : -1) * baseScale, baseScale);
        // Anchor (0.5, 1): bottom-center of the visible silhouette sits
        // on the sidewalk (py is the kerb surface). Slight downward nudge
        // because the sidewalk is drawn at SIDEWALK_Y = -3 but the actual
        // kerb top is closer to y = 0.
        w.sprite.position.set(px, py + 3);
      } else {
        // Procedural fallback body while the PNG warms up.
        walkersGfx.rect(px - 1.3, py - 2.4, 2.6, 3.2).fill({ color: pick(PALETTE_BODY, (w.x * 0.013) % 1) });
        walkersGfx.circle(px, py - 3.5, 1.45).fill({ color: 0xf3d4a8 });
        walkersGfx.rect(px - 1.3, py - 4.6, 2.6, 0.8).fill({ color: pick(PALETTE_HAIR, (w.x * 0.029) % 1) });
      }
    }

    // --- Render vehicles ---
    // Sprite-based: each Vehicle owns a Sprite child of `vehiclesContainer`.
    // We just set position + horizontal flip per frame. Shadows + headlight
    // glow + emergency flasher remain Graphics-based (cheap, work great at
    // any zoom, and don't need to flip with the sprite).
    vehicleShadowsGfx.clear();
    lightsGfx.clear();
    const nightFactor = Math.max(0, Math.min(1, 1 - dayPhase * 1.3));
    for (const v of vehicles) {
      ensureVehicleSprite(v); // mount sprite once texture is ready
      const px = v.x;
      const py = v.laneY;
      const halfLen = v.len / 2;
      const goingRight = v.vx > 0;
      const dir = goingRight ? 1 : -1;

      // Position + horizontal flip the sprite. Anchor (0.5, 1) puts the
      // wheels 8 px below py (was 6; +2 nudge after playtest — wheels
      // visibly floated a hair above the asphalt).
      if (v.sprite) {
        v.sprite.position.set(px, py + 8);
        v.sprite.scale.x = (goingRight ? 1 : -1) * (v.len / v.sprite.texture.width);
      }

      // Soft elliptical drop shadow on the asphalt under the car.
      vehicleShadowsGfx
        .ellipse(px, py + 8.4, halfLen + 1.2, 0.7)
        .fill({ color: 0x000000, alpha: 0.45 });

      // --- Headlight cones at night ---
      // Two-stage cone (bright near-cone + soft long throw) plus a ground-
      // glow puddle on the asphalt where the beam lands. Additive blend
      // makes it actually "illuminate" whatever it crosses.
      if (nightFactor > 0.05) {
        const headX = goingRight ? px + halfLen : px - halfLen;
        const tailX = goingRight ? px - halfLen : px + halfLen;
        const lampY = py + 4; // approx height of headlights on a car body
        // Headlight halo
        lightsGfx
          .circle(headX, lampY, 2.2)
          .fill({ color: v.headlight, alpha: 0.28 * nightFactor });
        lightsGfx
          .circle(headX, lampY, 1.0)
          .fill({ color: v.headlight, alpha: 0.85 * nightFactor });
        // Long-throw beam cone
        const longLen = 38 * dir;
        lightsGfx
          .moveTo(headX, lampY)
          .lineTo(headX + longLen, lampY - 2.2)
          .lineTo(headX + longLen, lampY + 4.0)
          .closePath()
          .fill({ color: v.headlight, alpha: 0.22 * nightFactor });
        // Bright near-cone core
        const nearLen = 16 * dir;
        lightsGfx
          .moveTo(headX, lampY)
          .lineTo(headX + nearLen, lampY - 1.0)
          .lineTo(headX + nearLen, lampY + 2.6)
          .closePath()
          .fill({ color: v.headlight, alpha: 0.38 * nightFactor });
        // Ground puddle where the beam lands
        const puddleX = headX + dir * 14;
        lightsGfx
          .ellipse(puddleX, py + 6.6, 12, 1.6)
          .fill({ color: v.headlight, alpha: 0.32 * nightFactor });
        // Taillight halo
        lightsGfx
          .circle(tailX, lampY, 1.8)
          .fill({ color: v.taillight, alpha: 0.30 * nightFactor });
        lightsGfx
          .circle(tailX, lampY, 0.85)
          .fill({ color: v.taillight, alpha: 0.85 * nightFactor });
      }

      // Emergency flasher overlay — always visible, even in daytime.
      // Driven by the pause-aware `visualClock` so a paused game shows
      // a frozen strobe.
      if (v.emergency) {
        const t = (visualClock * 0.005) % 1;
        const blueFirst = t < 0.5;
        const flashColor = blueFirst ? 0x4a8cff : 0xff4a4a;
        const barY = py - 4;
        lightsGfx
          .rect(px - 3.2, barY, 6.4, 0.9)
          .fill({ color: flashColor, alpha: 0.95 });
        lightsGfx
          .circle(px, barY + 0.4, 4)
          .fill({ color: flashColor, alpha: 0.3 });
      }
    }
  }

  function destroy(): void {
    container.destroy({ children: true });
  }

  // Pre-populate so the first frame already feels alive.
  // Caller passes a viewport on the next update; for the cold start we use a
  // generic central band so we don't render past the camera before the first
  // tick. We'll lazy-spawn on first update().
  void CELL_PX;

  return { container, update, destroy };
}
