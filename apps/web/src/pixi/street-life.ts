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

// Crowd density tuned to feel "city alive" without overwhelming the canvas.
// Reduced from 7 walkers + 3 cars after playtest feedback that the street
// looked too busy compared to the meditative pace of the tower interior.
const MAX_WALKERS = 5;
const MAX_VEHICLES = 2;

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
      // Two-lane road, both lanes kept inside the asphalt strip (y ∈ [-4, 0]).
      // Right-going lane sits 1 px closer to the camera (larger y) than the
      // left-going lane to suggest depth without leaving the road surface —
      // the previous ±4 offset shoved the right-going lane down into the
      // dirt so its wheels rendered below ground.
      laneY: ROAD_Y + (goingRight ? 1 : -1),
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
    // Side-view silhouette: every car has a low chassis spanning the full
    // length, a smaller cabin sitting on top, and visible wheels at front
    // and back. The cabin is shifted toward the REAR of the vehicle so
    // there is always a visible hood pointing in the direction of travel —
    // this is the cue that tells the eye "this is a car driving sideways"
    // instead of "a featureless box facing the camera". Sedans get a
    // sloped windshield wedge; buses get a long cabin with a row of
    // windows; emergency vans get a tall boxy cabin with a roof light bar.
    vehiclesGfx.clear();
    lightsGfx.clear();
    const nightFactor = Math.max(0, Math.min(1, 1 - dayPhase * 1.3));
    for (const v of vehicles) {
      const px = v.x;
      const py = v.laneY;
      const halfLen = v.len / 2;
      const goingRight = v.vx > 0;
      const dir = goingRight ? 1 : -1;
      const isBus = v.len >= 28;
      const isVan = v.emergency; // emergency = ambulance/police van shape
      const isAmbulance = v.emergency && v.body === 0xf5f5f0;

      // Wheels — drawn first so the body sits on top and partly covers them.
      const wheelR = isBus ? 1.7 : 1.4;
      const wheelInset = isBus ? 5 : 4;
      const wheelY = py + 5;
      const wheelFront = goingRight ? px + halfLen - wheelInset : px - halfLen + wheelInset;
      const wheelRear = goingRight ? px - halfLen + wheelInset : px + halfLen - wheelInset;
      vehiclesGfx.circle(wheelFront, wheelY, wheelR).fill({ color: 0x0a0a0a });
      vehiclesGfx.circle(wheelRear, wheelY, wheelR).fill({ color: 0x0a0a0a });
      vehiclesGfx.circle(wheelFront, wheelY, wheelR * 0.45).fill({ color: 0x4a4a4a });
      vehiclesGfx.circle(wheelRear, wheelY, wheelR * 0.45).fill({ color: 0x4a4a4a });

      // Chassis — full-length lower body, sits on the wheels.
      const chassisH = 3.2;
      const chassisTop = py + 1.6;
      const chassisBot = chassisTop + chassisH;
      vehiclesGfx
        .roundRect(px - halfLen, chassisTop, v.len, chassisH, 0.8)
        .fill({ color: v.body });

      // Cabin layout — depends on vehicle type. `cabinTop` is recorded so
      // the headlight cone / emergency flasher can position relative to it.
      let cabinTop = chassisTop;
      if (isBus) {
        // Bus: cabin spans nearly the full length, taller, with a row of
        // narrow windows that only makes sense in side-view.
        const cabinW = v.len - 1.2;
        const cabinX = px - halfLen + 0.6;
        const cabinH = 4.8;
        cabinTop = chassisTop - cabinH;
        vehiclesGfx
          .roundRect(cabinX, cabinTop, cabinW, cabinH, 1)
          .fill({ color: v.body });
        // Windshield (slightly larger, at the front)
        const wsW = 2.2;
        const wsX = goingRight ? cabinX + cabinW - wsW - 0.6 : cabinX + 0.6;
        vehiclesGfx
          .rect(wsX, cabinTop + 1, wsW, cabinH - 2.2)
          .fill({ color: 0x8aa8c0, alpha: 0.95 });
        // Side window strip with pillars between panes.
        const sideStartX = goingRight ? cabinX + 1 : cabinX + wsW + 1;
        const sideEndX = goingRight ? cabinX + cabinW - wsW - 1 : cabinX + cabinW - 1;
        const sideW = sideEndX - sideStartX;
        if (sideW > 2) {
          const winCount = 4;
          const slot = sideW / winCount;
          for (let i = 0; i < winCount; i++) {
            vehiclesGfx
              .rect(sideStartX + i * slot + 0.25, cabinTop + 1.1, Math.max(0.4, slot - 0.55), cabinH - 2.4)
              .fill({ color: 0x6a8aa0, alpha: 0.9 });
          }
        }
      } else if (isVan) {
        // Van/ambulance: tall boxy cabin spanning most of the body. Front
        // windshield is narrow; the cargo area shows a small square window.
        const cabinW = v.len - 2;
        const cabinX = px - halfLen + 1;
        const cabinH = 4.6;
        cabinTop = chassisTop - cabinH;
        vehiclesGfx
          .roundRect(cabinX, cabinTop, cabinW, cabinH, 0.7)
          .fill({ color: v.body });
        // Windshield at the front
        const wsW = 2.4;
        const wsX = goingRight ? cabinX + cabinW - wsW - 0.6 : cabinX + 0.6;
        vehiclesGfx
          .rect(wsX, cabinTop + 1, wsW, 2.2)
          .fill({ color: 0x6a8aa0, alpha: 0.95 });
        // Cargo window further back
        const cwW = 2;
        const cwX = goingRight ? cabinX + 1 : cabinX + cabinW - 1 - cwW;
        vehiclesGfx
          .rect(cwX, cabinTop + 1.2, cwW, 1.8)
          .fill({ color: 0x6a8aa0, alpha: 0.7 });
        // Red cross marker on ambulances (only when body is white).
        if (isAmbulance) {
          const crX = goingRight ? cabinX + cabinW * 0.45 : cabinX + cabinW * 0.55;
          vehiclesGfx.rect(crX - 0.4, cabinTop + 1.5, 0.8, 1.8).fill({ color: 0xff3a1a });
          vehiclesGfx.rect(crX - 1.1, cabinTop + 2.0, 2.2, 0.8).fill({ color: 0xff3a1a });
        }
      } else {
        // Sedan: cabin is ~55% of length, shifted toward the rear so a
        // visible hood points forward. Sloped windshield (a wedge) plus a
        // short rear window — that asymmetry is what makes the silhouette
        // unmistakably side-view.
        const cabinW = v.len * 0.55;
        const cabinH = 3.4;
        const cabinShift = -dir * v.len * 0.12; // shift toward rear
        const cabinCenter = px + cabinShift;
        const cabinX = cabinCenter - cabinW / 2;
        cabinTop = chassisTop - cabinH;
        // Tapered cabin: front edge slopes inward (windshield slope) more
        // than the rear edge (slight rake), giving an unmistakable car
        // profile.
        const frontSlope = 1.4;
        const rearSlope = 0.8;
        const frontTopX = goingRight ? cabinX + cabinW - frontSlope : cabinX + frontSlope;
        const frontBotX = goingRight ? cabinX + cabinW : cabinX;
        const rearTopX = goingRight ? cabinX + rearSlope : cabinX + cabinW - rearSlope;
        const rearBotX = goingRight ? cabinX : cabinX + cabinW;
        vehiclesGfx
          .moveTo(rearBotX, chassisTop)
          .lineTo(rearTopX, cabinTop)
          .lineTo(frontTopX, cabinTop)
          .lineTo(frontBotX, chassisTop)
          .closePath()
          .fill({ color: v.body });
        // Side glass — inset from the cabin outline so the body forms a
        // visible roof and pillars.
        const glassInsetX = 0.9;
        const glassTop = cabinTop + 0.7;
        const glassBot = chassisTop - 0.3;
        const glassFrontTop = goingRight ? frontTopX - glassInsetX : frontTopX + glassInsetX;
        const glassFrontBot = goingRight ? frontBotX - glassInsetX - 0.4 : frontBotX + glassInsetX + 0.4;
        const glassRearTop = goingRight ? rearTopX + glassInsetX : rearTopX - glassInsetX;
        const glassRearBot = goingRight ? rearBotX + glassInsetX + 0.4 : rearBotX - glassInsetX - 0.4;
        vehiclesGfx
          .moveTo(glassRearBot, glassBot)
          .lineTo(glassRearTop, glassTop)
          .lineTo(glassFrontTop, glassTop)
          .lineTo(glassFrontBot, glassBot)
          .closePath()
          .fill({ color: 0x6a8aa0, alpha: 0.95 });
        // B-pillar splitting front and rear glass.
        const pillarX = cabinCenter - 0.25;
        vehiclesGfx
          .rect(pillarX, glassTop, 0.5, glassBot - glassTop)
          .fill({ color: v.body });
        // Door handle hint on the chassis.
        vehiclesGfx
          .rect(cabinCenter - 1.2, chassisTop + 0.7, 2.4, 0.3)
          .fill({ color: 0x000000, alpha: 0.35 });
      }

      // Front bumper / grille darkening at the leading edge — reinforces
      // direction-of-travel cue.
      const frontEdgeX = goingRight ? px + halfLen : px - halfLen;
      vehiclesGfx
        .rect(frontEdgeX - dir * 1.2 - 0.25, chassisBot - 1.4, 1.2, 1.4)
        .fill({ color: 0x000000, alpha: 0.32 });

      // Body shadow on the asphalt directly under the car.
      vehiclesGfx
        .ellipse(px, py + 6.4, halfLen + 1.2, 0.7)
        .fill({ color: 0x000000, alpha: 0.45 });

      // --- Lights at night ---
      // Two-stage cone (a brighter near-cone + a softer long throw) plus a
      // ground-glow puddle on the asphalt where the beam lands. The cone
      // uses additive blend (lightsGfx.blendMode = "add") so it brightens
      // whatever it crosses instead of just sitting on top — that's what
      // sells "the headlights are actually illuminating the road".
      if (nightFactor > 0.05) {
        const headX = goingRight ? px + halfLen : px - halfLen;
        const tailX = goingRight ? px - halfLen : px + halfLen;
        const lampY = chassisTop + 1.4; // low-mounted lamps, like real cars
        // Headlight bulb — a bright core with a soft halo around it.
        lightsGfx
          .circle(headX, lampY, 2.2)
          .fill({ color: v.headlight, alpha: 0.28 * nightFactor });
        lightsGfx
          .circle(headX, lampY, 1.0)
          .fill({ color: v.headlight, alpha: 0.95 * nightFactor });
        // Long throw: a 38 px soft cone that fades to nothing at the tip.
        const longLen = 38 * dir;
        lightsGfx
          .moveTo(headX, lampY)
          .lineTo(headX + longLen, lampY - 2.2)
          .lineTo(headX + longLen, lampY + 4.0)
          .closePath()
          .fill({ color: v.headlight, alpha: 0.22 * nightFactor });
        // Bright near-cone: shorter and stronger, gives the beam a clear core.
        const nearLen = 16 * dir;
        lightsGfx
          .moveTo(headX, lampY)
          .lineTo(headX + nearLen, lampY - 1.0)
          .lineTo(headX + nearLen, lampY + 2.6)
          .closePath()
          .fill({ color: v.headlight, alpha: 0.38 * nightFactor });
        // Ground-glow puddle — an ellipse on the asphalt where the beam
        // lands. Sits on chassisBot+1 (just below the wheel line) so it
        // reads as a lit patch of road, not a floating disc.
        const puddleX = headX + dir * 14;
        lightsGfx
          .ellipse(puddleX, chassisBot + 1.2, 12, 1.6)
          .fill({ color: v.headlight, alpha: 0.32 * nightFactor });
        // Taillight bulb + soft red halo.
        lightsGfx
          .circle(tailX, lampY, 1.8)
          .fill({ color: v.taillight, alpha: 0.30 * nightFactor });
        lightsGfx
          .circle(tailX, lampY, 0.85)
          .fill({ color: v.taillight, alpha: 0.95 * nightFactor });
      }

      // Emergency flasher (always visible, even in daytime). Driven by the
      // pause-aware `visualClock` so a paused game shows a frozen strobe.
      if (v.emergency) {
        const t = (visualClock * 0.005) % 1;
        const blueFirst = t < 0.5;
        const flashColor = blueFirst ? 0x4a8cff : 0xff4a4a;
        // Roof light bar mounted on top of the cabin.
        const barY = cabinTop - 0.8;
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
