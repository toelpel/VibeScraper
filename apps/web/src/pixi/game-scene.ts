import {
  CELL_PX,
  FLOOR_PX,
  getRivals,
  previewSynergies,
  roomMeanHappiness,
  roomOccupancy,
  ROOM_SPECS,
  type GameState,
  type RivalTower,
  type RoomKind,
  type TowerStars,
} from "@vibescraper/shared";
import { Application, Container, Graphics, Text, type FederatedPointerEvent } from "pixi.js";
import { createEffects, type Effects } from "./effects.js";
import { createPersonSim, type PersonSimLayer } from "./person-sim.js";
import { drawRoom, drawRoomShadow } from "./room-renderer.js";
import { createRivalsLayer, type RivalsLayer } from "./skyline-rivals.js";

function rng(seed: number) {
  let s = seed | 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1_000_000) / 1_000_000;
  };
}

export interface ActiveEventFlags {
  blackout: boolean;
  storm: boolean;
  heatwave: boolean;
  /** Room ids currently pulsing from a viral moment / VIP. */
  pulsingRoomIds: Set<string>;
  /** Room ids currently on fire. */
  burningRoomIds: Set<string>;
}

export interface VisualOptions {
  /** Render rival towers in the mid-parallax skyline. */
  rivals: boolean;
  /** Cast soft shadows from each room onto the slab below. */
  shadows: boolean;
  /** Render isometric thickness, interior motifs, and rim-light. */
  depth: boolean;
  /** Show rival tower name labels above each silhouette. */
  rivalLabels: boolean;
  /** Tint each room by mean inhabitant happiness (red < 40, gold 40-69, green ≥ 70). */
  mood: boolean;
}

export interface GameSceneOptions {
  host: HTMLElement;
  state: GameState;
  getSelectedKind: () => RoomKind | null;
  getClockTick: () => number;
  getStars: () => TowerStars;
  getActiveEventFlags: () => ActiveEventFlags;
  getVisualOptions: () => VisualOptions;
  onHover: (floor: number | null, x: number | null) => void;
  onPlace: (floor: number, x: number) => boolean;
  onDemolish: (floor: number, x: number) => boolean;
  onRoomClick: (floor: number, x: number) => void;
  onRivalsUpdate?: (rivals: RivalTower[]) => void;
}

export interface GameScene {
  refreshRooms: () => void;
  focusWorld: (worldX: number, worldY: number) => void;
  /** Screen-space confetti burst — e.g. for quest completion. */
  burstConfetti: (sx: number, sy: number) => void;
  /** World-space floating text — e.g. "-$100,000" at a placement point. */
  floatTextWorld: (
    worldX: number,
    worldY: number,
    text: string,
    color?: number,
  ) => void;
  destroy: () => void;
}

const MIN_ZOOM = 0.4;
// Pushed up to 6× so players can really zoom in on a single floor or window
// and read the per-instance furniture variation.
const MAX_ZOOM = 6;

/**
 * The primary gameplay canvas. Renders the sky, ground, floor grid, placed
 * rooms, and a build-mode ghost preview. A world container is panned/zoomed;
 * all world content lives inside it. Input handling for pan (drag),
 * zoom (wheel), and build placement is centralized here.
 */
export async function createGameScene(opts: GameSceneOptions): Promise<GameScene> {
  const app = new Application();
  const initialW = opts.host.clientWidth || window.innerWidth;
  const initialH = opts.host.clientHeight || window.innerHeight;
  await app.init({
    width: initialW,
    height: initialH,
    antialias: true,
    backgroundAlpha: 1,
    backgroundColor: 0x0b1733,
    resolution: window.devicePixelRatio || 1,
    autoDensity: true,
  });
  opts.host.appendChild(app.canvas);

  // --- Non-world layers (fixed to screen) ---
  // Layer order from back to front:
  //   sky (gradient + sun/moon/stars)
  //     ↳ atmosphericHaze (blue-grey horizon fog — softens distance)
  //   skylineFar  (8% parallax · most washed-out · cool blue tint)
  //     ↳ atmosphericHaze2 (second haze pass, between far and mid)
  //   skylineMid  (18% parallax · medium contrast)
  //   skylineNear (32% parallax · closest backdrop — gives the player tower
  //                a visible "neighbour" rather than empty sky behind it)
  //   rivalsLayer (deterministic rival towers)
  //   world (the player's tower — pans/zooms 1:1)
  const sky = new Graphics();
  const atmosphericHaze = new Graphics();
  const skylineFar = new Container();
  const skylineMid = new Container();
  const skylineNear = new Container();
  const farBuildings = new Graphics();
  const farWindowsGfx = new Graphics();
  const midBuildings = new Graphics();
  const midWindowsGfx = new Graphics();
  const nearBuildings = new Graphics();
  const nearWindowsGfx = new Graphics();
  const atmosphericHaze2 = new Graphics();
  skylineFar.addChild(farBuildings, farWindowsGfx);
  skylineMid.addChild(midBuildings, midWindowsGfx);
  skylineNear.addChild(nearBuildings, nearWindowsGfx);
  const groundOverlay = new Graphics();
  app.stage.addChild(sky, atmosphericHaze, skylineFar, atmosphericHaze2, skylineMid, skylineNear);

  // --- Rivals layer sits between mid skyline and the player tower world ---
  const rivalsLayer: RivalsLayer = createRivalsLayer();
  app.stage.addChild(rivalsLayer.container);

  // --- World: panned & zoomed together ---
  const world = new Container();
  app.stage.addChild(world);

  const groundWorld = new Graphics();
  const grid = new Graphics();
  const frame = new Graphics();
  const roomShadows = new Graphics(); // cast shadows under each room (drawn before rooms)
  const rooms = new Graphics();
  const rimLight = new Graphics(); // additive directional sun/moon highlight
  rimLight.blendMode = "add";
  const roomsOverlay = new Graphics(); // pulse / blackout tint on top of rooms
  const moodOverlay = new Graphics(); // per-room happiness heatmap (toggleable)
  // Person simulation layer — every named tenant becomes a runtime entity
  // with a real position and a state machine (walk → wait → ride elevator →
  // activity). The `tenantDots` Graphics now holds person sprites; the
  // `elevators` Graphics holds the cab + shaft visuals driven by the same sim.
  const tenantDots = new Graphics();
  const elevators = new Graphics();
  let personSim: PersonSimLayer | null = null;
  const ghost = new Graphics();
  // Synergy preview during build mode: highlights involved rooms + connection lines.
  // Sits on top of rooms so it pops, but below the ghost which it complements.
  const synergyHints = new Graphics();
  const synergyLabels = new Container();
  // Fire / smoke layer. Drawn additively for flames, normal blend for smoke.
  const fireLayer = new Graphics();
  const smokeLayer = new Graphics();
  const floorLabels = new Container();
  world.addChild(groundWorld, grid, frame, roomShadows, rooms, rimLight, tenantDots, roomsOverlay, moodOverlay, elevators, smokeLayer, fireLayer, synergyHints, ghost, synergyLabels, floorLabels);

  // Weather overlay is stage-fixed (falls across the screen regardless of pan)
  const weather = new Graphics();
  const heatOverlay = new Graphics();
  app.stage.addChild(weather, heatOverlay);

  // Effects layer (confetti, float text) lives at stage level — screen coords.
  const effects: Effects = createEffects(app, app.stage);

  // Rebuild floor labels once; they sit in world space so they pan/zoom.
  // Pushed well to the left so they don't compete with the tower footprint.
  function buildFloorLabels() {
    floorLabels.removeChildren();
    const LABEL_X = -CELL_PX * 16;
    for (let f = 1; f <= 80; f++) {
      if (f % 5 !== 0) continue;
      const y = -f * FLOOR_PX;
      const text = new Text({
        text: `${f}`,
        style: {
          fontFamily: "JetBrains Mono, ui-monospace, monospace",
          fontSize: 10,
          fill: 0xf5c451,
          align: "right",
        },
      });
      text.alpha = 0.3;
      text.x = LABEL_X;
      text.y = y - 7;
      floorLabels.addChild(text);
    }
    const gtext = new Text({
      text: "GROUND",
      style: {
        fontFamily: "Inter, sans-serif",
        fontSize: 9,
        fill: 0xf5c451,
        align: "right",
        letterSpacing: 2,
      },
    });
    gtext.alpha = 0.45;
    gtext.x = LABEL_X - 30;
    gtext.y = -6;
    floorLabels.addChild(gtext);
  }

  app.stage.addChild(groundOverlay);

  // --- Camera state ---
  // World origin (0,0) corresponds to the ground-floor left edge of cell 0.
  // We center the view on x=0 initially; ground Y=0 shown near bottom third.
  const camera = {
    x: 0,
    y: 0,
    zoom: 1.4,
  };
  function centerCamera() {
    camera.x = app.renderer.width / 2;
    camera.y = app.renderer.height * 0.78;
  }
  centerCamera();

  function applyCamera() {
    world.x = camera.x;
    world.y = camera.y;
    world.scale.set(camera.zoom);
  }

  interface BgWindow {
    x: number;
    y: number;
    w: number;
    h: number;
    phase: number;
    speed: number;
    color: number;
  }
  let farBgWindows: BgWindow[] = [];
  let midBgWindows: BgWindow[] = [];
  let nearBgWindows: BgWindow[] = [];
  let horizonScreenY = 0;
  // Cached viewport size used by day/night re-tint
  let vw = 0;
  let vh = 0;

  /**
   * Returns a factor 0..1 representing "day-ness":
   * 0 = deep night, 0.5 = dawn/dusk, 1 = noon.
   * Input is sim minutes since start; tick 0 starts at 06:00 (start of day).
   */
  function dayPhase(tickTotal: number): number {
    const MIN_PER_DAY = 24 * 60;
    const minutes = (tickTotal % MIN_PER_DAY + MIN_PER_DAY) % MIN_PER_DAY;
    // Offset: start at 06:00 so initial state feels like a morning build.
    const t = minutes / MIN_PER_DAY;
    // Cosine curve peaking at noon (t=0.25 → noon if offset by 6h)
    // We want noon at local-minute 720 → t=0.5 in our day axis
    const x = Math.cos(((minutes - 720) / MIN_PER_DAY) * Math.PI * 2);
    return Math.max(0, (x + 1) / 2); // Always 0..1
  }

  function rebuildStatic() {
    const w = app.renderer.width;
    const h = app.renderer.height;
    horizonScreenY = h * 0.78;
    vw = w;
    vh = h;

    // --- Sky: deep gradient with stars + subtle haze ---
    sky.clear();
    const bands = 160;
    for (let i = 0; i < bands; i++) {
      const t = i / (bands - 1);
      const e = Math.pow(t, 0.8);
      const r = Math.round(lerp(0x06, 0x2c, e));
      const g = Math.round(lerp(0x09, 0x22, e));
      const b = Math.round(lerp(0x1c, 0x48, e));
      sky
        .rect(0, (horizonScreenY * i) / bands, w, horizonScreenY / bands + 1)
        .fill({ color: (r << 16) | (g << 8) | b });
    }
    // Below horizon: subtle vertical gradient that fades to deep earth tone.
    // This sits BEHIND the world's groundWorld (which pans), but extends to
    // the bottom of the viewport so panning the camera down never reveals a
    // hard black band.
    const belowBands = 18;
    for (let i = 0; i < belowBands; i++) {
      const t = i / (belowBands - 1);
      const r = Math.round(lerp(0x06, 0x02, t));
      const g = Math.round(lerp(0x09, 0x04, t));
      const b = Math.round(lerp(0x18, 0x07, t));
      const bandY = horizonScreenY + ((h - horizonScreenY) * i) / belowBands;
      const bandH = (h - horizonScreenY) / belowBands + 1;
      sky.rect(0, bandY, w, bandH).fill({ color: (r << 16) | (g << 8) | b });
    }
    // Stars
    const starSeed = rng(777);
    const stars = Math.floor((w * horizonScreenY) / 9000);
    for (let i = 0; i < stars; i++) {
      const sx = starSeed() * w;
      const sy = starSeed() * horizonScreenY * 0.7;
      sky.circle(sx, sy, starSeed() < 0.92 ? 1 : 1.6).fill({
        color: 0xfaf7e0,
        alpha: 0.3 + starSeed() * 0.5,
      });
    }
    // Moon
    const moonX = w * 0.78;
    const moonY = horizonScreenY * 0.22;
    const moonR = Math.min(w, h) * 0.028;
    for (let i = 0; i < 8; i++) {
      sky
        .circle(moonX, moonY, moonR * (1.5 + i * 0.7))
        .fill({ color: 0xffe8b0, alpha: 0.04 - i * 0.004 });
    }
    sky.circle(moonX, moonY, moonR).fill({ color: 0xfff3d0, alpha: 0.92 });

    // Warm horizon glow
    for (let i = 0; i < 24; i++) {
      const t = i / 23;
      sky
        .rect(0, horizonScreenY - 40 * t, w, 3)
        .fill({ color: 0xf5c451, alpha: 0.04 * (1 - t) });
    }

    // --- Atmospheric haze: a wide, soft horizontal band that sits at the
    // horizon and fakes the bluish "fog of distance" you see in real
    // skylines. Drawn between sky and far skyline so the silhouettes feel
    // like they're embedded in air, not pasted on. ---
    atmosphericHaze.clear();
    const hazeBands = 28;
    for (let i = 0; i < hazeBands; i++) {
      const t = i / (hazeBands - 1);
      // Top of haze well above horizon, bottom right at horizon. Alpha peaks
      // mid-band and falls off at the edges so it reads as fog, not a stripe.
      const yTop = horizonScreenY - 80 + i * (140 / hazeBands);
      const fade = Math.sin(t * Math.PI); // 0..1..0
      atmosphericHaze
        .rect(0, yTop, w, 140 / hazeBands + 1)
        .fill({ color: 0x4a6080, alpha: 0.12 * fade });
    }

    // --- Far city silhouette (stage-space, parallaxed) ---
    farBuildings.clear();
    farBgWindows = [];
    const farSeed = rng(202);
    const farBase = horizonScreenY + 6;
    let fx = -200;
    while (fx < w * 3 + 200) {
      const bW = 24 + farSeed() * 60;
      const bH = 40 + farSeed() * 140;
      // Far buildings: cool, washed-out — atmospheric perspective.
      farBuildings.rect(fx, farBase - bH, bW, bH).fill({ color: 0x1a2444 });
      if (farSeed() > 0.6) {
        farBuildings
          .rect(fx + bW * 0.3, farBase - bH - 6, bW * 0.4, 6)
          .fill({ color: 0x1a2444 });
      }
      const rows = Math.floor(bH / 10);
      const cols = Math.floor(bW / 6);
      for (let r2 = 0; r2 < rows; r2++) {
        for (let c = 0; c < cols; c++) {
          if (farSeed() > 0.9) {
            farBgWindows.push({
              x: fx + c * 6 + 2,
              y: farBase - bH + r2 * 10 + 3,
              w: 2,
              h: 3,
              phase: farSeed() * Math.PI * 2,
              speed: 0.0005 + farSeed() * 0.001,
              color: farSeed() > 0.4 ? 0xffd587 : 0xffeac2,
            });
          }
        }
      }
      fx += bW + farSeed() * 10;
    }

    // --- Second haze pass between far and mid layers — adds tonal depth.
    atmosphericHaze2.clear();
    const haze2Bands = 16;
    for (let i = 0; i < haze2Bands; i++) {
      const t = i / (haze2Bands - 1);
      const yTop = horizonScreenY - 30 + i * (90 / haze2Bands);
      const fade = Math.sin(t * Math.PI);
      atmosphericHaze2
        .rect(0, yTop, w, 90 / haze2Bands + 1)
        .fill({ color: 0x2a3a58, alpha: 0.11 * fade });
    }

    // --- Mid city silhouette ---
    midBuildings.clear();
    midBgWindows = [];
    const midSeed = rng(505);
    const midBase = horizonScreenY + 40;
    let mx = -300;
    while (mx < w * 3 + 300) {
      const bW = 60 + midSeed() * 120;
      const bH = 90 + midSeed() * 220;
      midBuildings.rect(mx, midBase - bH, bW, bH).fill({ color: 0x0e1636 });
      if (midSeed() > 0.5) {
        const sH = bH * (0.15 + midSeed() * 0.2);
        midBuildings
          .rect(mx + bW * 0.15, midBase - bH - sH, bW * 0.7, sH)
          .fill({ color: 0x0e1636 });
      }
      if (midSeed() > 0.7) {
        midBuildings
          .rect(mx + bW / 2 - 1, midBase - bH - 14, 2, 14)
          .fill({ color: 0x0e1636 });
      }
      const rows = Math.floor(bH / 14);
      const cols = Math.floor(bW / 9);
      for (let r2 = 0; r2 < rows; r2++) {
        for (let c = 0; c < cols; c++) {
          if (midSeed() > 0.75) {
            midBgWindows.push({
              x: mx + c * 9 + 3,
              y: midBase - bH + r2 * 14 + 4,
              w: 3,
              h: 5,
              phase: midSeed() * Math.PI * 2,
              speed: 0.0008 + midSeed() * 0.0014,
              color: midSeed() > 0.35 ? 0xffc978 : 0xffe4a8,
            });
          }
        }
      }
      mx += bW + midSeed() * 20;
    }

    // --- Near city silhouette: chunkier, darker, slightly warmer.
    // Sits closest to the camera so it parallaxes the most. This adds the
    // "lived-in neighbourhood" feel behind the player tower instead of an
    // empty sky beyond the mid layer. ---
    nearBuildings.clear();
    nearBgWindows = [];
    const nearSeed = rng(818);
    const nearBase = horizonScreenY + 80;
    let nx = -400;
    while (nx < w * 3 + 400) {
      const bW = 80 + nearSeed() * 160;
      const bH = 130 + nearSeed() * 260;
      nearBuildings.rect(nx, nearBase - bH, bW, bH).fill({ color: 0x07102a });
      // Roof crown — most near buildings have a slim mechanical penthouse.
      if (nearSeed() > 0.4) {
        const cH = 8 + nearSeed() * 14;
        nearBuildings
          .rect(nx + bW * 0.2, nearBase - bH - cH, bW * 0.6, cH)
          .fill({ color: 0x07102a });
      }
      if (nearSeed() > 0.55) {
        nearBuildings
          .rect(nx + bW / 2 - 1.5, nearBase - bH - 22, 3, 22)
          .fill({ color: 0x07102a });
      }
      const rows = Math.floor(bH / 18);
      const cols = Math.floor(bW / 12);
      for (let r2 = 0; r2 < rows; r2++) {
        for (let c = 0; c < cols; c++) {
          if (nearSeed() > 0.7) {
            nearBgWindows.push({
              x: nx + c * 12 + 4,
              y: nearBase - bH + r2 * 18 + 5,
              w: 4,
              h: 6,
              phase: nearSeed() * Math.PI * 2,
              speed: 0.0009 + nearSeed() * 0.0016,
              color: nearSeed() > 0.3 ? 0xffb878 : 0xffd4a0,
            });
          }
        }
      }
      nx += bW + nearSeed() * 14;
    }

    // --- Ground (world space) — dark earth, subtle texture.
    // Extended very deep so panning the camera downward never reveals the
    // sky's screen-fixed bottom band as a hard edge. The fill is a single
    // rect so the cost is constant regardless of depth. ---
    groundWorld.clear();
    const GROUND_EXTENT = 4000;
    const GROUND_DEPTH = 200000;
    groundWorld
      .rect(-GROUND_EXTENT, 0, GROUND_EXTENT * 2, GROUND_DEPTH)
      .fill({ color: 0x050709 });
    // Street-level warm line
    groundWorld
      .rect(-GROUND_EXTENT, -1, GROUND_EXTENT * 2, 2)
      .fill({ color: 0xf5c451, alpha: 0.45 });
    // Sparse soil texture
    const groundSeed = rng(999);
    for (let i = 0; i < 120; i++) {
      const gx = -GROUND_EXTENT + groundSeed() * GROUND_EXTENT * 2;
      const gy = groundSeed() * 500;
      groundWorld
        .rect(gx, gy, 1 + groundSeed() * 3, 1)
        .fill({ color: 0x1a1a24, alpha: 0.5 });
    }

    // --- Grid: subtle floor lines, accented ground line ---
    grid.clear();
    const floors = 80;
    for (let f = -6; f <= floors; f++) {
      const y = -f * FLOOR_PX;
      const alpha = f === 0 ? 0.3 : f % 5 === 0 ? 0.08 : 0.03;
      grid
        .rect(-GROUND_EXTENT, y, GROUND_EXTENT * 2, 1)
        .fill({ color: 0xffffff, alpha });
    }
    const cells = 80;
    for (let c = -cells; c <= cells; c++) {
      const x = c * CELL_PX;
      grid
        .rect(x, -floors * FLOOR_PX, 1, floors * FLOOR_PX + 6 * FLOOR_PX)
        .fill({ color: 0xffffff, alpha: c === 0 ? 0.18 : 0.02 });
    }

    groundOverlay.clear();
  }

  function redrawRooms() {
    rooms.clear();
    const tick = opts.getClockTick();
    const stars = opts.getStars();
    const phase = dayPhase(tick);
    for (const r of opts.state.rooms) {
      const occ = roomOccupancy(r, tick, stars);
      drawRoom(rooms, r, {
        dayPhase: phase,
        occupancy: occ.fill,
        elapsed,
      });
    }
    redrawFrame();
    redrawShadowsAndRim();
    // Person sim depends on placed rooms — re-sync when layout changes.
    personSim?.syncRooms();
  }

  /**
   * Draw soft cast shadows under each room, plus a directional rim-light pass.
   * The sun arcs from east (-1) at dawn through zenith (0) to west (+1) at
   * dusk; we use that x-component to bias shadow length and rim-light side.
   */
  function redrawShadowsAndRim() {
    const visuals = opts.getVisualOptions();
    roomShadows.clear();
    rimLight.clear();
    if (!visuals.shadows && !visuals.depth) return;
    const phase = dayPhase(opts.getClockTick());
    // Sun horizontal position: minutes since midnight maps to angle. Noon is
    // overhead (sunDx≈0), morning sun is east (sunDx<0), evening west (sunDx>0).
    const minutes = (opts.getClockTick() % (24 * 60) + 24 * 60) % (24 * 60);
    const sunAngle = ((minutes - 720) / (24 * 60)) * Math.PI * 2; // -π..π
    const sunDx = Math.sin(sunAngle); // -1..1
    const sunUp = Math.cos(sunAngle); // 1 at noon, -1 midnight
    if (visuals.shadows) {
      const intensity = Math.max(0.15, Math.min(1, sunUp * 0.9 + 0.4));
      for (const r of opts.state.rooms) {
        drawRoomShadow(roomShadows, r, sunDx, intensity);
      }
    }
    if (visuals.depth) {
      // Rim-light: warm at sun-up, cool moon-light when sun is down.
      // Strong enough to read across the whole tower as a unified light source.
      const isDay = sunUp > 0;
      const rimColor = isDay ? 0xffe2b0 : 0xc6d4ff;
      const rimAlpha = isDay
        ? 0.42 * Math.min(1, Math.abs(sunUp) + 0.25)
        : 0.28 * Math.min(1, Math.abs(sunUp) + 0.25);
      // East sun hits left wall; west sun hits right wall. Moon mirrors.
      const hitsLeft = sunDx < 0;
      for (const r of opts.state.rooms) {
        if (r.kind === "stairs" || r.kind === "elevator-shaft") continue;
        const spec = ROOM_SPECS[r.kind];
        const w = spec.width * CELL_PX;
        const h = spec.height * FLOOR_PX;
        const x = r.x * CELL_PX;
        const y = -(r.floor + spec.height) * FLOOR_PX;
        // Two-band rim: thin bright edge + wider soft falloff inwards.
        const stripeW = 2;
        const stripeX = hitsLeft ? x : x + w - stripeW;
        rimLight.rect(stripeX, y + 1, stripeW, h - 2).fill({ color: rimColor, alpha: rimAlpha });
        const falloffW = 6;
        const falloffX = hitsLeft ? x + stripeW : x + w - stripeW - falloffW;
        rimLight.rect(falloffX, y + 1, falloffW, h - 2).fill({
          color: rimColor,
          alpha: rimAlpha * 0.35,
        });
        // Top edge always catches sky light — much stronger at noon.
        if (sunUp > 0) {
          rimLight.rect(x, y, w, 2).fill({ color: 0xffe2b0, alpha: 0.32 * sunUp });
        }
      }
    }
  }

  /**
   * Structural "shell" drawn from the union of placed rooms — a thin outer
   * silhouette plus floor slabs, so the player's tower reads as an object
   * against the city skyline instead of loose floating rectangles.
   */
  function redrawFrame() {
    frame.clear();
    if (opts.state.rooms.length === 0) return;
    // Collect per-floor horizontal extents
    const byFloor = new Map<number, { minX: number; maxX: number }>();
    for (const r of opts.state.rooms) {
      const spec = ROOM_SPECS[r.kind];
      for (let f = r.floor; f < r.floor + spec.height; f++) {
        const ext = byFloor.get(f);
        const left = r.x;
        const right = r.x + spec.width;
        if (!ext) byFloor.set(f, { minX: left, maxX: right });
        else {
          ext.minX = Math.min(ext.minX, left);
          ext.maxX = Math.max(ext.maxX, right);
        }
      }
    }
    // Foundation band slightly below ground spanning the tower footprint.
    const floors = [...byFloor.keys()].sort((a, b) => a - b);
    const lowest = floors[0];
    const highest = floors[floors.length - 1];
    if (lowest === undefined || highest === undefined) return;
    const footprintMinX = Math.min(...[...byFloor.values()].map((e) => e.minX));
    const footprintMaxX = Math.max(...[...byFloor.values()].map((e) => e.maxX));
    frame
      .rect(
        footprintMinX * CELL_PX - 4,
        2,
        (footprintMaxX - footprintMinX) * CELL_PX + 8,
        6,
      )
      .fill({ color: 0x0a0d18, alpha: 0.95 });
    frame
      .rect(
        footprintMinX * CELL_PX - 4,
        2,
        (footprintMaxX - footprintMinX) * CELL_PX + 8,
        1,
      )
      .fill({ color: 0xf5c451, alpha: 0.6 });

    // Per-floor slab lines — draw the bottom edge of each occupied floor
    for (const [f, ext] of byFloor) {
      const y = -f * FLOOR_PX;
      const x1 = ext.minX * CELL_PX;
      const x2 = ext.maxX * CELL_PX;
      frame.rect(x1, y, x2 - x1, 1).fill({ color: 0x2a3050, alpha: 0.9 });
      // Subtle slab shadow beneath
      frame.rect(x1, y + 1, x2 - x1, 1).fill({ color: 0x000000, alpha: 0.45 });
    }

    // Outer vertical pilasters along the tower's overall footprint
    const topY = -(highest + 1) * FLOOR_PX;
    const bottomY = -lowest * FLOOR_PX;
    const wallAlpha = 0.85;
    frame
      .rect(footprintMinX * CELL_PX - 1, topY, 1, bottomY - topY)
      .fill({ color: 0x4a5178, alpha: wallAlpha });
    frame
      .rect(footprintMaxX * CELL_PX, topY, 1, bottomY - topY)
      .fill({ color: 0x4a5178, alpha: wallAlpha });
  }

  // --- Input: pan via drag, zoom via wheel, place via click ---
  app.stage.eventMode = "static";
  app.stage.hitArea = app.screen;

  let dragging = false;
  let dragStart = { x: 0, y: 0 };
  let camStart = { x: 0, y: 0 };
  let pointerScreen = { x: 0, y: 0 };

  function onPointerDown(ev: FederatedPointerEvent) {
    // Right-click: demolish room under cursor (if any), else pan.
    if (ev.button === 2) {
      const cell = screenToCell(ev.global.x, ev.global.y);
      if (cell && opts.onDemolish(cell.floor, cell.x)) {
        redrawRooms();
        return;
      }
      dragging = true;
      dragStart = { x: ev.global.x, y: ev.global.y };
      camStart = { x: camera.x, y: camera.y };
      return;
    }
    if (ev.button === 1) {
      dragging = true;
      dragStart = { x: ev.global.x, y: ev.global.y };
      camStart = { x: camera.x, y: camera.y };
      return;
    }
    // Left click: if in build mode, place; otherwise try selecting a room
    // under the cursor (detail pane). If neither, begin pan.
    const kind = opts.getSelectedKind();
    if (kind) {
      const cell = screenToCell(ev.global.x, ev.global.y);
      if (cell) opts.onPlace(cell.floor, cell.x);
      return;
    }
    const cell = screenToCell(ev.global.x, ev.global.y);
    if (cell) opts.onRoomClick(cell.floor, cell.x);
    dragging = true;
    dragStart = { x: ev.global.x, y: ev.global.y };
    camStart = { x: camera.x, y: camera.y };
  }
  function onPointerUp() {
    dragging = false;
  }
  function onPointerMove(ev: FederatedPointerEvent) {
    pointerScreen = { x: ev.global.x, y: ev.global.y };
    if (dragging) {
      camera.x = camStart.x + (ev.global.x - dragStart.x);
      camera.y = camStart.y + (ev.global.y - dragStart.y);
      clampCamera();
      applyCamera();
    }
    const kind = opts.getSelectedKind();
    if (kind) {
      const cell = screenToCell(ev.global.x, ev.global.y);
      opts.onHover(cell?.floor ?? null, cell?.x ?? null);
    }
  }
  function onWheel(ev: WheelEvent) {
    ev.preventDefault();
    const rect = app.canvas.getBoundingClientRect();
    const cx = ev.clientX - rect.left;
    const cy = ev.clientY - rect.top;
    // Keep the point under cursor stationary while zooming
    const worldX = (cx - camera.x) / camera.zoom;
    const worldY = (cy - camera.y) / camera.zoom;
    const factor = ev.deltaY < 0 ? 1.12 : 1 / 1.12;
    const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, camera.zoom * factor));
    camera.zoom = nextZoom;
    camera.x = cx - worldX * camera.zoom;
    camera.y = cy - worldY * camera.zoom;
    clampCamera();
    applyCamera();
  }
  function clampCamera() {
    // Keep ground visible: don't let camera.y push ground off the top too far
    const h = app.renderer.height;
    camera.y = Math.min(camera.y, h * 0.95);
    camera.y = Math.max(camera.y, -3000 * camera.zoom);
    // Horizontal: allow generous panning, clamp to a reasonable world width
    camera.x = Math.max(Math.min(camera.x, 4000), -2000);
  }

  function screenToCell(sx: number, sy: number): { floor: number; x: number } | null {
    const worldX = (sx - camera.x) / camera.zoom;
    const worldY = (sy - camera.y) / camera.zoom;
    const cellX = Math.floor(worldX / CELL_PX);
    // world y is negative above ground; floor grows as -y / FLOOR_PX
    const floor = Math.floor(-worldY / FLOOR_PX);
    if (floor < -6 || floor > 80) return null;
    return { floor, x: cellX };
  }

  app.stage.on("pointerdown", onPointerDown);
  app.stage.on("pointerup", onPointerUp);
  app.stage.on("pointerupoutside", onPointerUp);
  app.stage.on("pointermove", onPointerMove);
  // disable context menu so right-drag-pan is painless
  app.canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  app.canvas.addEventListener("wheel", onWheel, { passive: false });

  // --- Keyboard pan / zoom ---
  function onKeyDown(e: KeyboardEvent) {
    const step = 60;
    if (e.key === "ArrowLeft" || e.key === "a") camera.x += step;
    else if (e.key === "ArrowRight" || e.key === "d") camera.x -= step;
    else if (e.key === "ArrowUp" || e.key === "w") camera.y += step;
    else if (e.key === "ArrowDown" || e.key === "s") camera.y -= step;
    else if (e.key === "+" || e.key === "=") camera.zoom = Math.min(MAX_ZOOM, camera.zoom * 1.15);
    else if (e.key === "-") camera.zoom = Math.max(MIN_ZOOM, camera.zoom / 1.15);
    else if (e.key === "0") {
      centerCamera();
      camera.zoom = 1;
    } else return;
    clampCamera();
    applyCamera();
  }
  window.addEventListener("keydown", onKeyDown);

  // --- Ghost preview (build mode) ---
  function redrawGhost() {
    ghost.clear();
    synergyHints.clear();
    synergyLabels.removeChildren();
    const kind = opts.getSelectedKind();
    if (!kind) return;
    const cell = screenToCell(pointerScreen.x, pointerScreen.y);
    if (!cell) return;
    const spec = ROOM_SPECS[kind];
    const w = spec.width * CELL_PX;
    const h = spec.height * FLOOR_PX;
    const x = cell.x * CELL_PX;
    const y = -(cell.floor + spec.height) * FLOOR_PX;
    const ok = cell.floor >= 0 || kind === "elevator-shaft" || kind === "stairs";
    const color = ok ? 0xf5c451 : 0xe8615a;
    ghost.rect(x, y, w, h).fill({ color, alpha: 0.12 });
    ghost.rect(x, y, w, h).stroke({ color, alpha: 0.85, width: 2 });
    if (ok) drawSynergyPreview(kind, cell.floor, cell.x, x, y, w, h);
  }

  /**
   * Draw rings around every existing room that the candidate would synergize
   * with, plus a connecting line and a percent label. Distinguishes:
   *  - bonuses the candidate *receives* or *grants* (green)
   *  - anti-synergies (red, both directions)
   * Multiple rules hitting the same pair are aggregated into one badge.
   */
  function drawSynergyPreview(
    kind: RoomKind,
    floor: number,
    cx: number,
    ghostX: number,
    ghostY: number,
    ghostW: number,
    ghostH: number,
  ) {
    const candSpec = ROOM_SPECS[kind];
    const candCenterX = (cx + candSpec.width / 2) * CELL_PX;
    const candCenterY = -(floor + candSpec.height / 2) * FLOOR_PX;

    const preview = previewSynergies(opts.state.rooms, { kind, floor, x: cx });
    if (preview.selfBonuses.length === 0 && preview.granted.length === 0) return;

    interface Hit {
      room: { id: string; floor: number; x: number; kind: RoomKind };
      pct: number;
      happy: number;
      receivesFromIt: boolean;
      grantsToIt: boolean;
      negative: boolean;
    }
    const byRoomId = new Map<string, Hit>();
    function collect(
      otherRoom: { id: string; floor: number; x: number; kind: RoomKind },
      pct: number,
      happy: number,
      isReceive: boolean,
    ) {
      const existing = byRoomId.get(otherRoom.id);
      if (existing) {
        existing.pct += pct;
        existing.happy += happy;
        if (isReceive) existing.receivesFromIt = true;
        else existing.grantsToIt = true;
        if (pct < 0) existing.negative = true;
      } else {
        byRoomId.set(otherRoom.id, {
          room: otherRoom,
          pct,
          happy,
          receivesFromIt: isReceive,
          grantsToIt: !isReceive,
          negative: pct < 0,
        });
      }
    }
    for (const { rule, sourceRoom } of preview.selfBonuses) {
      collect(sourceRoom, Math.round((rule.rentMul - 1) * 100), rule.happinessBonus ?? 0, true);
    }
    for (const { rule, targetRoom } of preview.granted) {
      collect(targetRoom, Math.round((rule.rentMul - 1) * 100), rule.happinessBonus ?? 0, false);
    }

    // Soft halo around the ghost itself, color-summarising the strongest signal
    const anyNegative = [...byRoomId.values()].some((h) => h.negative);
    const anyPositive = [...byRoomId.values()].some((h) => !h.negative && h.pct > 0);
    const haloColor = anyNegative && !anyPositive ? 0xe8615a : 0x9de6a8;
    synergyHints
      .roundRect(ghostX - 5, ghostY - 5, ghostW + 10, ghostH + 10, 8)
      .stroke({ color: haloColor, alpha: 0.5, width: 1.5 });

    // Aggregate net % on the ghost itself (signal-at-a-glance for the player)
    const totalReceive = preview.selfBonuses.reduce(
      (s, b) => s + Math.round((b.rule.rentMul - 1) * 100),
      0,
    );
    if (totalReceive !== 0) {
      const sign = totalReceive >= 0 ? "+" : "−";
      const ghostBadge = new Text({
        text: `${sign}${Math.abs(totalReceive)}%`,
        style: {
          fontFamily: "JetBrains Mono, ui-monospace, monospace",
          fontSize: 14,
          fontWeight: "700",
          fill: totalReceive >= 0 ? 0x9de6a8 : 0xe8615a,
          stroke: { color: 0x0a0e1c, width: 4 },
        },
      });
      ghostBadge.x = ghostX + ghostW / 2 - ghostBadge.width / 2;
      ghostBadge.y = ghostY - 18;
      synergyLabels.addChild(ghostBadge);
    }

    for (const hit of byRoomId.values()) {
      const otherSpec = ROOM_SPECS[hit.room.kind];
      const ox = hit.room.x * CELL_PX;
      const oy = -(hit.room.floor + otherSpec.height) * FLOOR_PX;
      const ow = otherSpec.width * CELL_PX;
      const oh = otherSpec.height * FLOOR_PX;
      const ocx = ox + ow / 2;
      const ocy = oy + oh / 2;

      const ringColor = hit.negative ? 0xe8615a : 0x9de6a8;
      // Halo glow around involved room
      synergyHints
        .roundRect(ox - 1, oy - 1, ow + 2, oh + 2, 5)
        .stroke({ color: ringColor, alpha: 0.35, width: 4 });
      synergyHints
        .roundRect(ox - 3, oy - 3, ow + 6, oh + 6, 6)
        .stroke({ color: ringColor, alpha: 0.95, width: 2 });

      // Connection line: ghost ↔ involved room
      synergyHints
        .moveTo(candCenterX, candCenterY)
        .lineTo(ocx, ocy)
        .stroke({ color: ringColor, alpha: 0.55, width: 1.5 });

      // Percent label near the involved room (above it)
      const pctSign = hit.pct >= 0 ? "+" : "−";
      const pctTxt = `${pctSign}${Math.abs(hit.pct)}%`;
      const happyTxt =
        hit.happy !== 0
          ? ` ♥${hit.happy >= 0 ? "+" : "−"}${Math.abs(hit.happy)}`
          : "";
      const lbl = new Text({
        text: pctTxt + happyTxt,
        style: {
          fontFamily: "JetBrains Mono, ui-monospace, monospace",
          fontSize: 11,
          fontWeight: "700",
          fill: ringColor,
          stroke: { color: 0x0a0e1c, width: 3 },
        },
      });
      lbl.x = ox + ow / 2 - lbl.width / 2;
      lbl.y = oy - 14;
      synergyLabels.addChild(lbl);
    }
  }

  let elapsed = 0;
  let lastDayPhase = -1;
  let focusTarget: { x: number; y: number } | null = null;
  /** Briefly ring the selected room if the pan was skipped because it was in view. */
  let pulseMarker: { x: number; y: number; expires: number } | null = null;

  // --- Per-frame redraw caches ---
  // Mood overlay only depends on persons + rooms + toggle. Cache and only
  // redraw when one of those changed — saves N×2 fills/strokes per frame
  // when the heatmap toggle is on.
  let moodCacheKey = "";
  // Event overlay's blackout pass is room-count × flags. The pulse pass needs
  // per-frame animation, so we keep them separate (blackout cached, pulse
  // redrawn).
  let eventBlackoutCacheKey = "";
  // Skyline windows: only animate at night. During the day they're zero alpha,
  // so skip the per-frame redraw entirely to save a couple thousand ops.
  let skylineWindowsClearedAtDay = false;

  // Elevator visuals are now driven by `person-sim.ts` — cabs move because
  // sims requested floors, not because of cosmetic bobbing. Drawing happens
  // inside `personSim.tick()` into the `elevators` Graphics.

  function retintForDay(phase: number) {
    // Phase 0 = night (what we built), 1 = day. Tint stage by drawing over sky
    // with a day-blue overlay at alpha = phase.
    // We overlay on the sky graphics directly — redraw a translucent layer.
    // For perf, only redraw when phase crossed a threshold (every 0.02).
    sky.clear();
    // Night sky baseline
    const bands = 160;
    for (let i = 0; i < bands; i++) {
      const t = i / (bands - 1);
      const e = Math.pow(t, 0.8);
      // Night colors
      let rr = lerp(0x06, 0x2c, e);
      let gg = lerp(0x09, 0x22, e);
      let bb = lerp(0x1c, 0x48, e);
      // Day colors
      const dR = lerp(0x6a, 0xc8, e);
      const dG = lerp(0x9a, 0xdc, e);
      const dB = lerp(0xc8, 0xf0, e);
      rr = lerp(rr, dR, phase);
      gg = lerp(gg, dG, phase);
      bb = lerp(bb, dB, phase);
      sky
        .rect(0, (horizonScreenY * i) / bands, vw, horizonScreenY / bands + 1)
        .fill({ color: (Math.round(rr) << 16) | (Math.round(gg) << 8) | Math.round(bb) });
    }
    // Below-horizon screen background — gradient from horizon down so panning
    // never reveals a hard edge between sky and ground (the world's groundWorld
    // sits on top once the camera pans up from below the horizon).
    const belowBands = 18;
    const r0 = lerp(0x06, 0x18, phase);
    const g0 = lerp(0x09, 0x14, phase);
    const b0 = lerp(0x18, 0x18, phase);
    const r1 = lerp(0x02, 0x0a, phase);
    const g1 = lerp(0x04, 0x08, phase);
    const b1 = lerp(0x07, 0x08, phase);
    for (let i = 0; i < belowBands; i++) {
      const t = i / (belowBands - 1);
      const rr = Math.round(lerp(r0, r1, t));
      const gg = Math.round(lerp(g0, g1, t));
      const bb = Math.round(lerp(b0, b1, t));
      const yTop = horizonScreenY + ((vh - horizonScreenY) * i) / belowBands;
      const bandH = (vh - horizonScreenY) / belowBands + 1;
      sky.rect(0, yTop, vw, bandH).fill({ color: (rr << 16) | (gg << 8) | bb });
    }

    // Stars only visible at night
    if (phase < 0.7) {
      const starSeed = rng(777);
      const stars = Math.floor((vw * horizonScreenY) / 9000);
      const starAlpha = Math.max(0, (0.7 - phase) / 0.7);
      for (let i = 0; i < stars; i++) {
        const sx = starSeed() * vw;
        const sy = starSeed() * horizonScreenY * 0.7;
        sky.circle(sx, sy, starSeed() < 0.92 ? 1 : 1.6).fill({
          color: 0xfaf7e0,
          alpha: (0.3 + starSeed() * 0.5) * starAlpha,
        });
      }
    }

    // Moon fades out as sun rises; sun fades in
    const moonR = Math.min(vw, vh) * 0.028;
    if (phase < 0.85) {
      const moonX = vw * 0.78;
      const moonY = horizonScreenY * 0.22;
      const moonAlpha = Math.max(0, 1 - phase * 1.2);
      for (let i = 0; i < 8; i++) {
        sky
          .circle(moonX, moonY, moonR * (1.5 + i * 0.7))
          .fill({ color: 0xffe8b0, alpha: (0.04 - i * 0.004) * moonAlpha });
      }
      sky.circle(moonX, moonY, moonR).fill({ color: 0xfff3d0, alpha: 0.92 * moonAlpha });
    }
    if (phase > 0.15) {
      // Sun on opposite side of screen
      const sunX = vw * 0.22;
      const sunY = horizonScreenY * 0.32;
      const sunAlpha = Math.min(1, (phase - 0.15) / 0.3);
      for (let i = 0; i < 10; i++) {
        sky
          .circle(sunX, sunY, moonR * 1.3 * (1.5 + i * 0.8))
          .fill({ color: 0xffd97a, alpha: (0.06 - i * 0.005) * sunAlpha });
      }
      sky.circle(sunX, sunY, moonR * 1.3).fill({ color: 0xfff0c0, alpha: 0.95 * sunAlpha });
    }

    // Warm horizon glow — stronger at dawn/dusk
    const duskBoost = 4 * phase * (1 - phase);
    for (let i = 0; i < 24; i++) {
      const t = i / 23;
      sky
        .rect(0, horizonScreenY - 40 * t, vw, 3)
        .fill({ color: 0xf5a050, alpha: (0.04 + 0.08 * duskBoost) * (1 - t) });
    }
  }

  // Dim distant skylines by day-phase too (via container alpha). Each tier
  // has its own falloff so the depth ordering stays readable: far is the most
  // washed-out (atmospheric perspective), near is the most opaque.
  function setSkylineMood(phase: number) {
    skylineFar.alpha = 0.4 + 0.5 * (1 - phase); // most ethereal at night
    skylineMid.alpha = 0.55 + 0.4 * (1 - phase);
    skylineNear.alpha = 0.7 + 0.3 * (1 - phase);
    // Atmospheric haze deepens at dusk/dawn; thinner at high noon.
    const duskBoost = 4 * phase * (1 - phase); // 0..1 peaks at phase=0.5
    atmosphericHaze.alpha = 0.7 + 0.3 * duskBoost;
    atmosphericHaze2.alpha = 0.7 + 0.3 * duskBoost;
  }

  // Persistent raindrops for the storm overlay. We reuse the same set each
  // frame and wrap positions so there's no allocation churn per tick.
  interface Raindrop {
    x: number;
    y: number;
    vy: number;
    len: number;
  }
  let raindrops: Raindrop[] | null = null;

  function ensureRaindrops() {
    if (raindrops) return;
    raindrops = [];
    const count = 140;
    const w = app.renderer.width;
    const h = app.renderer.height;
    for (let i = 0; i < count; i++) {
      raindrops.push({
        x: Math.random() * w,
        y: Math.random() * h,
        vy: 6 + Math.random() * 4,
        len: 8 + Math.random() * 8,
      });
    }
  }

  function redrawWeather() {
    const flags = opts.getActiveEventFlags();
    weather.clear();
    heatOverlay.clear();
    if (flags.storm) {
      ensureRaindrops();
      const w = app.renderer.width;
      const h = app.renderer.height;
      for (const d of raindrops!) {
        d.y += d.vy;
        if (d.y > h + 20) {
          d.y = -10;
          d.x = Math.random() * w;
        }
        weather
          .moveTo(d.x, d.y)
          .lineTo(d.x + 1.2, d.y + d.len)
          .stroke({ color: 0x6aa0d0, width: 1, alpha: 0.55 });
      }
      // Subtle blue wash on sky
      weather.rect(0, 0, w, h * 0.78).fill({ color: 0x0c1030, alpha: 0.25 });
    }
    if (flags.heatwave) {
      const w = app.renderer.width;
      const h = app.renderer.height;
      // Warm wash + faint shimmer lines
      heatOverlay.rect(0, 0, w, h * 0.78).fill({ color: 0xf5a050, alpha: 0.08 });
      const bands = 6;
      const phase = elapsed * 0.002;
      for (let i = 0; i < bands; i++) {
        const y = (h * 0.2) + i * 20 + Math.sin(phase + i) * 4;
        heatOverlay.rect(0, y, w, 1).fill({ color: 0xffd79a, alpha: 0.06 });
      }
    }
  }

  /**
   * Person sim: every named tenant has a real (worldX, floor) position and a
   * state machine that walks them between rooms via real elevators. The cabs
   * actually go where someone requested them; doors open and close, riders
   * board and alight. See `person-sim.ts`.
   */
  function redrawTenantDots() {
    if (!personSim) return;
    personSim.tick(app.ticker.deltaMS, elapsed, opts.getClockTick());
  }

  /**
   * Persistent smoke particles, one pool reused across frames. Each particle
   * has a position, velocity, and life. They drift up + sideways + fade.
   */
  interface SmokePuff {
    x: number;
    y: number;
    vx: number;
    vy: number;
    life: number;
    maxLife: number;
    radius: number;
  }
  const smokePuffs: SmokePuff[] = [];
  let lastSmokeSpawn = 0;

  function redrawFire() {
    fireLayer.clear();
    smokeLayer.clear();
    const flags = opts.getActiveEventFlags();
    const burning = flags.burningRoomIds;
    const dt = app.ticker.deltaMS;

    // Spawn new smoke puffs from each burning room (~ every 80ms).
    if (burning.size > 0 && elapsed - lastSmokeSpawn > 80) {
      lastSmokeSpawn = elapsed;
      for (const r of opts.state.rooms) {
        if (!burning.has(r.id)) continue;
        const spec = ROOM_SPECS[r.kind];
        const cx = (r.x + spec.width / 2) * CELL_PX + (Math.random() - 0.5) * spec.width * CELL_PX * 0.5;
        const cy = -(r.floor + spec.height) * FLOOR_PX + spec.height * FLOOR_PX * 0.3;
        smokePuffs.push({
          x: cx,
          y: cy,
          vx: (Math.random() - 0.3) * 0.4,
          vy: -0.5 - Math.random() * 0.6,
          life: 0,
          maxLife: 2400 + Math.random() * 1600,
          radius: 6 + Math.random() * 6,
        });
      }
    }

    // Update + render smoke (oldest fades first). Iterate in reverse so we can splice.
    for (let i = smokePuffs.length - 1; i >= 0; i--) {
      const p = smokePuffs[i]!;
      p.life += dt;
      if (p.life >= p.maxLife) {
        smokePuffs.splice(i, 1);
        continue;
      }
      p.x += p.vx * (dt / 16.67);
      p.y += p.vy * (dt / 16.67);
      // Slight horizontal drift wobble
      p.vx += (Math.random() - 0.5) * 0.04;
      const t = p.life / p.maxLife;
      const r = p.radius * (1 + t * 1.8);
      // Smoke fades from dark grey to transparent
      const alpha = (1 - t) * 0.55;
      // Two-color core: warmer at base, cooler higher up.
      const tint = t < 0.3 ? 0x55483a : 0x2a2a2e;
      smokeLayer.circle(p.x, p.y, r).fill({ color: tint, alpha });
    }

    // Cap pool size so fires running for hours don't grow unbounded.
    if (smokePuffs.length > 240) smokePuffs.splice(0, smokePuffs.length - 240);

    if (burning.size === 0) return;

    // Flames: 5–7 flickering triangles per burning room.
    fireLayer.blendMode = "add";
    const flicker = Math.sin(elapsed * 0.02);
    for (const r of opts.state.rooms) {
      if (!burning.has(r.id)) continue;
      const spec = ROOM_SPECS[r.kind];
      const baseY = -(r.floor) * FLOOR_PX; // bottom of room
      const left = r.x * CELL_PX;
      const w = spec.width * CELL_PX;
      // Warm orange wash inside the room
      const innerY = -(r.floor + spec.height) * FLOOR_PX;
      const innerH = spec.height * FLOOR_PX;
      fireLayer.rect(left, innerY, w, innerH).fill({ color: 0xff7a1a, alpha: 0.18 + 0.06 * flicker });

      // Individual flame tongues
      const flameCount = 5 + Math.floor(spec.width * 1.5);
      for (let i = 0; i < flameCount; i++) {
        const cx = left + ((i + 0.5) / flameCount) * w + Math.sin(elapsed * 0.01 + i) * 3;
        const baseW = 7 + Math.sin(elapsed * 0.012 + i * 1.7) * 2;
        const height = 22 + Math.sin(elapsed * 0.015 + i * 2.1) * 8 + Math.random() * 4;
        const peakY = baseY - height;
        // Outer (orange-yellow)
        fireLayer
          .moveTo(cx - baseW, baseY)
          .lineTo(cx, peakY)
          .lineTo(cx + baseW, baseY)
          .closePath()
          .fill({ color: 0xffb24a, alpha: 0.7 });
        // Inner core (yellow-white)
        fireLayer
          .moveTo(cx - baseW * 0.45, baseY)
          .lineTo(cx, peakY + height * 0.35)
          .lineTo(cx + baseW * 0.45, baseY)
          .closePath()
          .fill({ color: 0xfff0b8, alpha: 0.85 });
      }

      // Pulsing red warning ring around the room
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 0.01);
      fireLayer
        .rect(left - 3, innerY - 3, w + 6, innerH + 6)
        .stroke({ color: 0xff3a1a, width: 2, alpha: 0.5 + 0.4 * pulse });
    }
    fireLayer.blendMode = "normal";
  }

  /**
   * Heatmap that tints each room by the mean happiness of its inhabitants.
   * Red < 40, gold 40-69, green ≥ 70. Rooms with no associated Person
   * (transport, service, empty) get a subtle neutral wash so the eye still
   * registers them as "no signal" instead of misreading them as healthy.
   *
   * Cached: only redraw when toggle/persons/rooms changed. With 300 rooms
   * this saved ~600 graphics ops per frame.
   */
  function redrawMoodOverlay() {
    const visuals = opts.getVisualOptions();
    if (!visuals.mood) {
      if (moodCacheKey !== "off") {
        moodOverlay.clear();
        moodCacheKey = "off";
      }
      return;
    }
    const persons = opts.state.persons ?? [];
    // Cheap key: persons + rooms count + summed happiness (changes when
    // syncPersons runs, which is the only time mood actually moves).
    let happinessSum = 0;
    for (const p of persons) happinessSum += (p.happiness ?? 50) | 0;
    const key = `on|${persons.length}|${opts.state.rooms.length}|${happinessSum}`;
    if (key === moodCacheKey) return;
    moodCacheKey = key;
    moodOverlay.clear();
    for (const r of opts.state.rooms) {
      if (r.kind === "stairs" || r.kind === "elevator-shaft") continue;
      const spec = ROOM_SPECS[r.kind];
      const x = r.x * CELL_PX;
      const y = -(r.floor + spec.height) * FLOOR_PX;
      const w = spec.width * CELL_PX;
      const h = spec.height * FLOOR_PX;
      const mean = roomMeanHappiness(r, persons);
      let fillColor: number;
      let fillAlpha: number;
      let strokeColor: number;
      let strokeAlpha: number;
      if (mean === null) {
        fillColor = 0x6a7078;
        fillAlpha = 0.18;
        strokeColor = 0x6a7078;
        strokeAlpha = 0.4;
      } else if (mean < 40) {
        fillColor = 0xe8615a;
        fillAlpha = 0.42;
        strokeColor = 0xff8a82;
        strokeAlpha = 0.95;
      } else if (mean < 70) {
        fillColor = 0xf5c451;
        fillAlpha = 0.36;
        strokeColor = 0xffd97a;
        strokeAlpha = 0.85;
      } else {
        fillColor = 0x9de6a8;
        fillAlpha = 0.4;
        strokeColor = 0xc4f0cb;
        strokeAlpha = 0.9;
      }
      moodOverlay.rect(x, y, w, h).fill({ color: fillColor, alpha: fillAlpha });
      moodOverlay.rect(x, y, w, h).stroke({ color: strokeColor, alpha: strokeAlpha, width: 1.5 });
    }
  }

  /**
   * Event overlay split into two passes:
   * - Blackout: static-while-active. Cached by `eventBlackoutCacheKey` so we
   *   don't redraw 300+ rects every frame during a blackout.
   * - Pulse: animated halo around viral/VIP rooms. Cheap (typically 0–3 rooms)
   *   so we redraw it each frame.
   */
  function redrawEventOverlay() {
    const flags = opts.getActiveEventFlags();
    const blackoutKey = `${flags.blackout ? "1" : "0"}|${opts.state.rooms.length}`;
    const blackoutDirty = blackoutKey !== eventBlackoutCacheKey;
    if (blackoutDirty || flags.pulsingRoomIds.size > 0) {
      roomsOverlay.clear();
      eventBlackoutCacheKey = blackoutKey;
      if (flags.blackout) {
        for (const r of opts.state.rooms) {
          const spec = ROOM_SPECS[r.kind];
          roomsOverlay
            .rect(r.x * CELL_PX, -(r.floor + spec.height) * FLOOR_PX, spec.width * CELL_PX, spec.height * FLOOR_PX)
            .fill({ color: 0x000000, alpha: 0.62 });
        }
      }
      if (flags.pulsingRoomIds.size > 0) {
        const pulse = 0.5 + 0.5 * Math.sin(elapsed * 0.006);
        for (const r of opts.state.rooms) {
          if (!flags.pulsingRoomIds.has(r.id)) continue;
          const spec = ROOM_SPECS[r.kind];
          const x = r.x * CELL_PX;
          const y = -(r.floor + spec.height) * FLOOR_PX;
          const w = spec.width * CELL_PX;
          const h = spec.height * FLOOR_PX;
          roomsOverlay
            .rect(x - 4, y - 4, w + 8, h + 8)
            .stroke({ color: 0xff9ad6, width: 2, alpha: 0.35 + 0.5 * pulse });
          roomsOverlay
            .rect(x, y, w, h)
            .fill({ color: 0xffd79a, alpha: 0.06 + 0.08 * pulse });
        }
        // Pulse animates → invalidate so blackout-only frames after the
        // event ends will re-render once to clear the halo.
        eventBlackoutCacheKey = "";
      }
    }
  }

  const tickerFn = () => {
    elapsed += app.ticker.deltaMS;
    redrawGhost();
    // PersonSim writes both the cab visuals and the avatars in one step.
    redrawTenantDots();
    redrawEventOverlay();
    redrawMoodOverlay();
    redrawFire();
    redrawWeather();

    // Skyline rivals: derive deterministically from seed + tick + stars and
    // render into the parallax mid-layer. Cheap recompute; full re-render of
    // their silhouettes runs only when something changed.
    const visuals = opts.getVisualOptions();
    if (visuals.rivals) {
      const rivals = getRivals(opts.state.seed, opts.getClockTick(), opts.getStars());
      rivalsLayer.container.visible = true;
      rivalsLayer.update({
        rivals,
        cameraX: camera.x,
        elapsed,
        dayPhase: lastDayPhase < 0 ? 0 : lastDayPhase,
        horizonScreenY,
        viewportW: app.renderer.width,
        parallaxFactor: 0.18,
        showLabels: visuals.rivalLabels,
      });
      opts.onRivalsUpdate?.(rivals);
    } else {
      rivalsLayer.container.visible = false;
    }

    // Ephemeral pulse ring if focusWorld decided the target was visible.
    if (pulseMarker) {
      if (elapsed > pulseMarker.expires) {
        pulseMarker = null;
      } else {
        const lifeLeft = pulseMarker.expires - elapsed;
        const t = 1 - lifeLeft / 900;
        const r = 30 + t * 60;
        const alpha = (1 - t) * 0.7;
        roomsOverlay
          .circle(pulseMarker.x, pulseMarker.y, r)
          .stroke({ color: 0xf5c451, width: 2, alpha });
      }
    }

    // Smoothly ease camera toward focusTarget if set.
    if (focusTarget) {
      const w = app.renderer.width;
      const h = app.renderer.height;
      const desiredX = w / 2 - focusTarget.x * camera.zoom;
      const desiredY = h * 0.55 - focusTarget.y * camera.zoom;
      const dx = desiredX - camera.x;
      const dy = desiredY - camera.y;
      camera.x += dx * 0.08;
      camera.y += dy * 0.08;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) focusTarget = null;
      clampCamera();
      applyCamera();
    }

    // Parallax skyline — sign was previously inverted; the far layer should
    // drift in the SAME direction as the player tower, just slower, so the
    // depth reads correctly when panning. Three tiers: far ↦ slowest (most
    // distant), near ↦ fastest (closest). Vertical pan is intentionally NOT
    // parallaxed — the skylines are anchored to the horizon line.
    skylineFar.x = (camera.x * 0.08) % 800 - 200;
    skylineMid.x = (camera.x * 0.18) % 800 - 300;
    skylineNear.x = (camera.x * 0.32) % 800 - 400;

    // Day/night retint — recompute only on meaningful phase shifts. The
    // threshold was 0.015 (≈ 67 redraws per sim-day, 300 rooms each → ~20k
    // graphics ops per day). 0.06 cuts that ~4× while still feeling smooth
    // because the sky/sun motion is also gradient-interpolated.
    const phase = dayPhase(opts.getClockTick());
    if (Math.abs(phase - lastDayPhase) > 0.06) {
      lastDayPhase = phase;
      retintForDay(phase);
      setSkylineMood(phase);
      // Interior lit-state and shadow direction depend on dayPhase, so refresh
      // both when the sun moves a meaningful amount.
      redrawRooms();
    }

    // Animate background windows (flicker) — only lit at night. During the
    // day they're invisible (alpha → 0), so skip the per-frame redraw of
    // potentially thousands of fills entirely.
    const nightFactor = Math.max(0, 1 - phase * 1.3);
    if (nightFactor > 0.02) {
      skylineWindowsClearedAtDay = false;
      farWindowsGfx.clear();
      for (const wnd of farBgWindows) {
        const flick = 0.5 + 0.5 * Math.sin(elapsed * wnd.speed + wnd.phase);
        farWindowsGfx.rect(wnd.x, wnd.y, wnd.w, wnd.h).fill({
          color: wnd.color,
          alpha: Math.min(1, 0.5 * flick * nightFactor),
        });
      }
      midWindowsGfx.clear();
      for (const wnd of midBgWindows) {
        const flick = 0.55 + 0.45 * Math.sin(elapsed * wnd.speed + wnd.phase);
        midWindowsGfx.rect(wnd.x, wnd.y, wnd.w, wnd.h).fill({
          color: wnd.color,
          alpha: Math.min(1, 0.75 * flick * nightFactor),
        });
      }
      nearWindowsGfx.clear();
      for (const wnd of nearBgWindows) {
        const flick = 0.6 + 0.4 * Math.sin(elapsed * wnd.speed + wnd.phase);
        nearWindowsGfx.rect(wnd.x, wnd.y, wnd.w, wnd.h).fill({
          color: wnd.color,
          alpha: Math.min(1, 0.92 * flick * nightFactor),
        });
      }
    } else if (!skylineWindowsClearedAtDay) {
      // Wipe once when day breaks; then leave the buffers empty until dusk.
      farWindowsGfx.clear();
      midWindowsGfx.clear();
      nearWindowsGfx.clear();
      skylineWindowsClearedAtDay = true;
    }
  };
  app.ticker.add(tickerFn);

  rebuildStatic();
  buildFloorLabels();
  personSim = createPersonSim({
    state: opts.state,
    avatarsGfx: tenantDots,
    cabsGfx: elevators,
    getClockTick: opts.getClockTick,
    getBurningRoomIds: () => opts.getActiveEventFlags().burningRoomIds,
    getViewportWorldBounds: () => {
      const w = app.renderer.width;
      const h = app.renderer.height;
      const minX = (0 - camera.x) / camera.zoom;
      const maxX = (w - camera.x) / camera.zoom;
      const minY = (0 - camera.y) / camera.zoom;
      const maxY = (h - camera.y) / camera.zoom;
      return { minX, maxX, minY, maxY };
    },
  });
  redrawRooms();
  applyCamera();

  // --- Resize ---
  const observer = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const cr = entry.contentRect;
      if (cr.width > 0 && cr.height > 0) {
        app.renderer.resize(cr.width, cr.height);
        rebuildStatic();
      }
    }
  });
  observer.observe(opts.host);

  function worldToScreen(wx: number, wy: number): { x: number; y: number } {
    return {
      x: wx * camera.zoom + camera.x,
      y: wy * camera.zoom + camera.y,
    };
  }

  return {
    refreshRooms: redrawRooms,
    burstConfetti: (sx, sy) => effects.burstConfetti(sx, sy),
    floatTextWorld: (wx, wy, text, color) => {
      const s = worldToScreen(wx, wy);
      const opts = color !== undefined ? { color, size: 16 } : { size: 16 };
      effects.floatText(s.x, s.y, text, opts);
    },
    focusWorld: (worldX: number, worldY: number) => {
      // Only pan if the target is actually off-screen. Avoid a theatrical
      // lurch when the thing is already visible.
      const screenX = worldX * camera.zoom + camera.x;
      const screenY = worldY * camera.zoom + camera.y;
      const w = app.renderer.width;
      const h = app.renderer.height;
      const marginX = w * 0.18;
      const marginY = h * 0.18;
      const inView =
        screenX > marginX &&
        screenX < w - marginX &&
        screenY > marginY &&
        screenY < h - marginY;
      if (!inView) focusTarget = { x: worldX, y: worldY };
      else pulseMarker = { x: worldX, y: worldY, expires: elapsed + 900 };
    },
    destroy: () => {
      observer.disconnect();
      app.ticker.remove(tickerFn);
      window.removeEventListener("keydown", onKeyDown);
      app.canvas.removeEventListener("wheel", onWheel);
      rivalsLayer.destroy();
      app.canvas.remove();
      app.destroy(false, { children: true });
    },
  };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
