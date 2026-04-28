import { CELL_PX } from "@vibescraper/shared";
import { Container, Graphics } from "pixi.js";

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
  /** Body color (subtle clothing variation). */
  body: number;
  hair: number;
  bobPhase: number;
  /** Real-time ms remaining until despawn (set when leaving viewport). */
  fadeMs: number;
  alive: boolean;
}

interface Vehicle {
  x: number;
  vx: number;
  /** Lane y-offset; positive lanes drive left→right, negative right→left. */
  laneY: number;
  /** Body length (px). */
  len: number;
  body: number;
  /** Headlight tint — distinguishes taxi (warm gold) from a regular car (white-blue). */
  headlight: number;
  taillight: number;
  /** True for emergency vehicles → blue/red flasher. */
  emergency: boolean;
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

const MAX_WALKERS = 7;
const MAX_VEHICLES = 3;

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
const CAR_SPEED_PX_MS = 0.18;          // ~ 1 cell / 180 ms — feels brisk

const PALETTE_BODY = [0xc66a3a, 0x4a7ab0, 0x6a8a3a, 0x9a4070, 0xb86a8a, 0x4a3a6a, 0xc8a85a];
const PALETTE_HAIR = [0x2a1810, 0x6a4028, 0xa07252, 0xd0a878, 0x8a8a8a];
const PALETTE_VEHICLE = [0x3a4658, 0x6a3a3a, 0x4a4a4a, 0x2a3a4a, 0x5a4a3a, 0x4a5a3a];

function pick<T>(arr: readonly T[], r: number): T {
  return arr[Math.floor(r * arr.length) % arr.length]!;
}

function rand(): number {
  return Math.random();
}

export function createStreetLife(): StreetLifeLayer {
  const container = new Container();
  const walkersGfx = new Graphics();
  const vehiclesGfx = new Graphics();
  // Headlight cones use additive blend for a real "lamp" feel at night.
  const lightsGfx = new Graphics();
  lightsGfx.blendMode = "add";
  container.addChild(walkersGfx, vehiclesGfx, lightsGfx);

  const walkers: Walker[] = [];
  const vehicles: Vehicle[] = [];
  // Local clock for animated visuals (emergency flasher) — only advances
  // when the sim isn't paused. Using app.ticker's `elapsed` directly would
  // keep the blue-red strobe blinking on a paused screen, which is exactly
  // the contradiction the player just reported about cars.
  let visualClock = 0;

  function spawnWalker(viewMinX: number, viewMaxX: number): Walker {
    const goingRight = rand() < 0.5;
    const margin = 80;
    return {
      x: goingRight ? viewMinX - margin - rand() * 60 : viewMaxX + margin + rand() * 60,
      vx: (goingRight ? 1 : -1) * (PEDESTRIAN_SPEED_PX_MS * (0.7 + rand() * 0.7)),
      laneY: SIDEWALK_Y - rand() * 4,
      body: pick(PALETTE_BODY, rand()),
      hair: pick(PALETTE_HAIR, rand()),
      bobPhase: rand() * Math.PI * 2,
      fadeMs: 0,
      alive: true,
    };
  }

  function spawnVehicle(viewMinX: number, viewMaxX: number): Vehicle {
    const goingRight = rand() < 0.5;
    const margin = 200;
    const isEmergency = rand() < 0.05; // 5% chance per spawn
    const isTaxi = !isEmergency && rand() < 0.18;
    const len = isEmergency ? 22 : (rand() < 0.2 ? 30 : 18); // bus / car / sedan
    return {
      x: goingRight ? viewMinX - margin : viewMaxX + margin,
      vx: (goingRight ? 1 : -1) * (CAR_SPEED_PX_MS * (0.7 + rand() * 0.6)),
      // Two-lane road: right-going lane is closer to camera (higher y), left-going further (lower y).
      laneY: ROAD_Y + (goingRight ? 4 : -4),
      len,
      body: isTaxi ? 0xf5c451 : (isEmergency ? 0xf5f5f0 : pick(PALETTE_VEHICLE, rand())),
      headlight: isTaxi ? 0xffd079 : 0xfff0c0,
      taillight: isEmergency ? 0xff3a1a : 0xff5a3a,
      emergency: isEmergency,
      alive: true,
    };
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
    while (vehicles.length < MAX_VEHICLES) vehicles.push(spawnVehicle(viewMinX, viewMaxX));

    // --- Step + cull walkers ---
    for (const w of walkers) {
      if (!w.alive) continue;
      w.x += w.vx * dt;
      w.bobPhase += dt * 0.012;
      const offScreen =
        (w.vx > 0 && w.x > viewMaxX + margin) ||
        (w.vx < 0 && w.x < viewMinX - margin);
      if (offScreen) w.alive = false;
    }
    for (let i = walkers.length - 1; i >= 0; i--) if (!walkers[i]!.alive) walkers.splice(i, 1);

    // --- Step + cull vehicles ---
    for (const v of vehicles) {
      if (!v.alive) continue;
      v.x += v.vx * dt;
      const offScreen =
        (v.vx > 0 && v.x > viewMaxX + margin + 80) ||
        (v.vx < 0 && v.x < viewMinX - margin - 80);
      if (offScreen) v.alive = false;
    }
    for (let i = vehicles.length - 1; i >= 0; i--) if (!vehicles[i]!.alive) vehicles.splice(i, 1);

    // --- Render walkers ---
    walkersGfx.clear();
    for (const w of walkers) {
      const moving = true;
      const stride = Math.sin(w.bobPhase * 1.5) * 1.0;
      const px = w.x;
      const py = w.laneY;
      // Shadow on the kerb
      walkersGfx.ellipse(px, py + 2.6, 2.2, 0.6).fill({ color: 0x000000, alpha: 0.32 });
      // Legs
      walkersGfx.rect(px - 1.0 + stride, py + 0.8, 0.7, 1.6).fill({ color: 0x1a1a24 });
      walkersGfx.rect(px + 0.4 - stride, py + 0.8, 0.7, 1.6).fill({ color: 0x1a1a24 });
      // Body
      walkersGfx.rect(px - 1.3, py - 2.4, 2.6, 3.2).fill({ color: w.body });
      // Head
      walkersGfx.circle(px, py - 3.5, 1.45).fill({ color: 0xf3d4a8 });
      // Hair
      walkersGfx.rect(px - 1.3, py - 4.6, 2.6, 0.8).fill({ color: w.hair });
      void moving;
    }

    // --- Render vehicles ---
    vehiclesGfx.clear();
    lightsGfx.clear();
    const nightFactor = Math.max(0, Math.min(1, 1 - dayPhase * 1.3));
    for (const v of vehicles) {
      const px = v.x;
      const py = v.laneY;
      const halfLen = v.len / 2;
      const goingRight = v.vx > 0;
      // Wheels — two circles peeking under the body
      vehiclesGfx.circle(px - halfLen + 4, py + 5, 1.4).fill({ color: 0x0a0a0a });
      vehiclesGfx.circle(px + halfLen - 4, py + 5, 1.4).fill({ color: 0x0a0a0a });
      // Body — rounded rect for the cabin, lower roofline at the rear
      vehiclesGfx.roundRect(px - halfLen, py - 1, v.len, 6, 1.5).fill({ color: v.body });
      // Window strip (lighter gray-blue, slight transparency for depth)
      vehiclesGfx.rect(px - halfLen + 2, py + 0.5, v.len - 4, 1.8).fill({ color: 0x6a8aa0, alpha: 0.95 });
      // Body shadow underneath
      vehiclesGfx.ellipse(px, py + 5.5, halfLen + 2, 1.0).fill({ color: 0x000000, alpha: 0.5 });
      // Lights at night: cone projects forward, taillights glow at rear.
      if (nightFactor > 0.05) {
        const headX = goingRight ? px + halfLen : px - halfLen;
        const tailX = goingRight ? px - halfLen : px + halfLen;
        // Headlight bulb
        lightsGfx.circle(headX, py + 1, 1.3).fill({ color: v.headlight, alpha: 0.95 * nightFactor });
        // Headlight cone
        const cone = goingRight ? 22 : -22;
        lightsGfx
          .moveTo(headX, py + 1)
          .lineTo(headX + cone, py - 1)
          .lineTo(headX + cone, py + 5)
          .closePath()
          .fill({ color: v.headlight, alpha: 0.18 * nightFactor });
        // Taillight
        lightsGfx.circle(tailX, py + 1, 1.0).fill({ color: v.taillight, alpha: 0.85 * nightFactor });
      }
      // Emergency flasher (always visible, even in daytime). Driven by the
      // pause-aware `visualClock` so a paused game shows a frozen strobe.
      if (v.emergency) {
        const t = (visualClock * 0.005) % 1;
        const blueFirst = t < 0.5;
        const flashColor = blueFirst ? 0x4a8cff : 0xff4a4a;
        lightsGfx.circle(px, py - 2.5, 1.6).fill({ color: flashColor, alpha: 0.95 });
        lightsGfx.circle(px, py - 2.5, 4).fill({ color: flashColor, alpha: 0.30 });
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
