import { isModalOpen, isTypingTarget } from "../lib/modal.js";
import { drawMoon, drawSun } from "./celestial.js";
import { drawGround } from "./ground-art.js";
import { drawSkylineLayer, mixColor } from "./skyline-art.js";
import { createSkyClouds, type SkyCloudsLayer } from "./sky-clouds.js";
import {
  CELL_PX,
  FLOOR_PX,
  computeVibe,
  floorShort,
  getRivals,
  getSeason,
  previewSynergies,
  roomMeanHappiness,
  roomOccupancy,
  roomVacancy,
  ROOM_SPECS,
  type GameState,
  type RivalTower,
  type RoomKind,
  type Season,
  type TowerStars,
  type Vibe,
} from "@vibescraper/shared";
import { Application, BlurFilter, Container, Graphics, Rectangle, Sprite, Text, type FederatedPointerEvent } from "pixi.js";
import { createEffects, type Effects } from "./effects.js";
import { releaseFilterBindGroup } from "./filters.js";
import {
  getCachedDecorTexture,
  getDecorAssetsForSeason,
  warmDecorAssets,
  type DecorAsset,
} from "./street-decor-asset-loader.js";
import {
  getCachedVehicleTexture,
  getVehicleAssets,
  type VehicleAsset,
} from "./vehicle-asset-loader.js";
import { createFacadeFX, type FacadeFXLayer } from "./facade-fx.js";
import { createFireworks, type FireworksLayer } from "./fireworks.js";
import { createPersonSim, type PersonSimLayer } from "./person-sim.js";
import { drawRoom, drawRoomBlock, drawRoomShadow } from "./room-renderer.js";
import { createRoomSpriteRenderer, type RoomSpriteRenderer } from "./room-sprite-renderer.js";
import { createRivalsLayer, type RivalsLayer } from "./skyline-rivals.js";
import { createSkyAmbience, type SkyAmbienceLayer } from "./sky-ambience.js";
import { createStreetLife, type StreetLifeLayer } from "./street-life.js";
import { createSeasonParticles, type SeasonParticleLayer } from "./season-particles.js";

function rng(seed: number) {
  let s = seed | 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1_000_000) / 1_000_000;
  };
}

/**
 * Per-season sky palette overrides. Each tuple holds 6 anchor channels:
 * `[topR,topG,topB, horR,horG,horB]` for the night and day layers, plus a
 * subtle horizon-glow tint shift. The defaults (autumn) match the original
 * "neutral" palette that shipped before the season-aware sky.
 */
interface SeasonSky {
  /** Top-of-sky night color (deep zenith). */
  nightTop: readonly [number, number, number];
  /** Horizon night color. */
  nightHorizon: readonly [number, number, number];
  /** Top-of-sky day color. */
  dayTop: readonly [number, number, number];
  /** Horizon day color. */
  dayHorizon: readonly [number, number, number];
  /** Warm-glow color along the horizon (dusk/dawn). */
  glow: number;
}

const SEASON_SKY: Record<Season, SeasonSky> = {
  // Spring: clear pale-rose nights, soft cyan-aqua days, warm pink glow.
  spring: {
    nightTop: [0x07, 0x0c, 0x22],
    nightHorizon: [0x36, 0x2e, 0x52],
    dayTop: [0x6a, 0xa0, 0xd8],
    dayHorizon: [0xe2, 0xd4, 0xea],
    glow: 0xf5b8c4,
  },
  // Summer: warm dusty-blue nights, brilliant golden days, deep amber glow.
  summer: {
    nightTop: [0x06, 0x10, 0x2a],
    nightHorizon: [0x32, 0x33, 0x55],
    dayTop: [0x4f, 0x9c, 0xe0],
    dayHorizon: [0xe8, 0xd8, 0xa0],
    glow: 0xff9a40,
  },
  // Autumn: classic blue-violet nights, hazy gold days, copper glow.
  autumn: {
    nightTop: [0x06, 0x09, 0x1c],
    nightHorizon: [0x2c, 0x22, 0x48],
    dayTop: [0x6a, 0x9a, 0xc8],
    dayHorizon: [0xc8, 0xdc, 0xf0],
    glow: 0xf5a050,
  },
  // Winter: cold steel-blue nights, near-monochrome icy days, lavender glow.
  winter: {
    nightTop: [0x04, 0x0a, 0x1e],
    nightHorizon: [0x1c, 0x2a, 0x4a],
    dayTop: [0x88, 0xb0, 0xd2],
    dayHorizon: [0xdc, 0xe6, 0xee],
    glow: 0xb8c0e0,
  },
};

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
  /** Star-tier facade FX (marquee, banners, vibe-specific crown). */
  facadeFx: boolean;
  /** Reserved 3D-mode toggle (HUD-only — scene ignores). */
  mode3d?: boolean;
  /**
   * Auto-switch the room renderer to a flat category-bar LOD when the
   * camera zooms below 0.6×. Disable to keep full detail at any zoom.
   */
  densityMode: boolean;
}

export interface GameSceneOptions {
  host: HTMLElement;
  state: GameState;
  getSelectedKind: () => RoomKind | null;
  /**
   * Full placement verdict for the selected kind at a cell (affordability,
   * collisions, scenario rules …). Drives the ghost colour so "red" means
   * exactly "a click here will not build". Optional — the showroom has no
   * build store.
   */
  canPlaceAt?: (floor: number, x: number) => boolean;
  /** Short reason why the selected kind cannot go at a cell, or null. */
  placementReason?: (floor: number, x: number) => string | null;
  /** Scenario plot limits, drawn as a boundary while in build mode. */
  getPlotLimits?: () => {
    minX: number | undefined;
    maxX: number | undefined;
    maxFloor: number | undefined;
    noUnderground: boolean | undefined;
  } | null;
  getClockTick: () => number;
  getStars: () => TowerStars;
  /** True while the sim is paused (clock.speed === 0) — freezes ambient agents. */
  getIsPaused?: () => boolean;
  getActiveEventFlags: () => ActiveEventFlags;
  getVisualOptions: () => VisualOptions;
  onHover: (floor: number | null, x: number | null) => void;
  onPlace: (floor: number, x: number) => boolean;
  onDemolish: (floor: number, x: number) => boolean;
  onRoomClick: (floor: number, x: number) => void;
  onRivalsUpdate?: (rivals: RivalTower[]) => void;
  /**
   * Called whenever the camera viewport changes. Reports the floor range
   * currently on screen so the MiniStackMap can draw its viewport indicator.
   * Throttled internally to avoid hammering Vue reactivity each frame.
   */
  onCameraView?: (view: { minFloor: number; maxFloor: number }) => void;
  /**
   * Called whenever the stack-density LOD flips on/off (zoom-threshold
   * crossed). The host uses this to hide the redundant MiniStackMap.
   */
  onDensityChange?: (active: boolean) => void;
  /**
   * Per-frame snapshot of every shaft's current congestion state. Host wires
   * this to a sticky toast: shafts in the list get a persistent "Aufzugsstau"
   * alert that updates in place; shafts dropping out of the list have their
   * alert cleared. Replaces the old `onShaftCongestion` (which spammed a new
   * toast every 30 sim-minutes per shaft and stacked up over the HUD). Empty
   * array = no congestion right now.
   */
  onCongestionSnapshot?: (alerts: Array<{
    shaftX: number;
    waiting: number;
    floorLabel: string;
    severity: "warn" | "alarm";
  }>) => void;
  /**
   * Fired exactly once per cab when the watchdog detected a deadlock and
   * forced a reset. Host shows a one-shot toast so the player knows the
   * elevator was un-stuck (replaces the never-actually-triggered "Kabine
   * in Wartung" flavour text).
   */
  onCabRecovered?: (info: { shaftX: number; atFloor: number }) => void;
  /**
   * Returns the player's current tech-derived modifiers — re-read each
   * frame, with cheap reference-equality caching inside `personSim`. The
   * elevator-relevant slice (`cabCapacityBonus`, `cabSpeedMul`,
   * `cabExtras`) drives per-cab capacity, travel speed, and how many
   * cabs each shaft chain spawns. When the slice changes (player
   * researched a node), `personSim` immediately recomputes its cab map.
   */
  getElevatorMods?: () => import("@vibescraper/shared").TechModifiers;
  /**
   * Per-shaft live queue depth, refreshed when it actually changes. Wired
   * into the Pendelzeit/commute calc so the HUD chip reflects what's
   * happening in front of the player's eyes — not just the static
   * tower-population estimate.
   */
  onShaftLoadSnapshot?: (queueByShaft: Map<number, number>) => void;
  /**
   * Per-room live population (named persons currently inside) and the
   * tower-wide headcount (everyone not `absent`). Refreshed when the
   * per-room counts actually change. Wired into RoomDetail's "Belegung"
   * stat and PulseBar's "Köpfe" chip so both reflect what the player
   * sees on screen.
   */
  onRoomPopulationSnapshot?: (
    populationByRoom: Map<string, number>,
    towerHeadcount: number,
  ) => void;
  /**
   * Fired when metropolis-view (Shift+M) toggles. Hosts use it to mirror
   * the activation in the UI store (e.g. dim HUD chrome, show the keybind
   * hint).
   */
  onMetropolisChange?: (active: boolean) => void;
}

export interface GameScene {
  refreshRooms: () => void;
  focusWorld: (worldX: number, worldY: number) => void;
  /** Pan only vertically to a target floor; keeps current x-pan. */
  focusFloor: (floor: number) => void;
  /** Toggle metropolis-view (Shift+M): zoom out + label all towers. */
  toggleMetropolisView: () => void;
  /** Screen-space confetti burst — e.g. for quest completion. */
  burstConfetti: (sx: number, sy: number) => void;
  /** World-space floating text — e.g. "-$100,000" at a placement point. */
  floatTextWorld: (
    worldX: number,
    worldY: number,
    text: string,
    color?: number,
  ) => void;
  /**
   * Kick off a background-city fireworks show. The show is vibe-tinted and
   * spawns shells across the visible mid-skyline width. Safe to call while
   * a show is already running — the new one replaces the old.
   */
  startFireworks: (durationMs: number, vibe: Vibe) => void;
  /**
   * Returns a snapshot of the current Pixi canvas as a base64 PNG data URL.
   * Used by Photo Mode and the auto-memory pipeline. The capture matches
   * the renderer's current viewport size.
   */
  captureFrame: () => Promise<string>;
  /**
   * Imperative place-at-screen-coordinates. Used by the mobile drag-to-place
   * flow: the user drops a ghost card on the canvas and we route the screen
   * coordinates through the same `screenToCell` + `onPlace` path as a tap.
   * `clientX/Y` are page coordinates from the document-level pointer event,
   * converted to canvas-local coords internally.
   *
   * Returns true if the placement landed on a valid cell AND the host
   * accepted it; false otherwise (off-canvas, off-grid, or rejected).
   */
  placeAtScreen: (clientX: number, clientY: number) => boolean;
  /**
   * Mobile drag-to-place hover preview — same as native pointer hover but
   * works while a document-level drag is in progress over the canvas.
   * Pass null to clear the hover.
   */
  hoverAtScreen: (clientX: number | null, clientY: number | null) => void;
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
  // Soft drifting clouds: above the gradient, behind haze + skylines.
  const skyClouds: SkyCloudsLayer = createSkyClouds();
  app.stage.addChild(sky, skyClouds.container, atmosphericHaze, skylineFar, atmosphericHaze2, skylineMid, skylineNear);

  // --- Fireworks layer sits *between* the parallax city and the rivals ---
  // so bursts read as "back-of-the-city" celebration, not foreground confetti.
  // Rivals + the player's tower silhouette against the bursts.
  const fireworks: FireworksLayer = createFireworks();
  app.stage.addChild(fireworks.container);

  // --- Rivals layer sits between mid skyline and the player tower world ---
  const rivalsLayer: RivalsLayer = createRivalsLayer();
  app.stage.addChild(rivalsLayer.container);

  // --- Sky ambience: planes, UFOs, shooting stars, bird flocks at twilight,
  // hot-air balloons, drones, winter aurora. Sits in front of the city
  // skyline silhouettes (so a passing plane crosses the cityscape) but
  // behind the player's tower (so it never flies in front of placed rooms).
  const skyAmbience: SkyAmbienceLayer = createSkyAmbience();
  app.stage.addChild(skyAmbience.container);

  // --- World: panned & zoomed together ---
  const world = new Container();
  app.stage.addChild(world);

  // --- Metropolis-View overlay (Shift+M) ---
  // Lives in screen-space ABOVE world + rivals so labels read against the
  // zoomed-out city. Hidden by default. Texts are recycled between rivals so
  // we don't recreate them every frame; the player tower gets its own label.
  const metropolisLayer = new Container();
  metropolisLayer.visible = false;
  // Fade-in vignette: draw a subtle gold-edge frame around the panorama so
  // the temporary "snapshot" mode reads as a deliberate camera move.
  const metropolisFrame = new Graphics();
  const metropolisLabels = new Container();
  const metropolisHint = new Text({
    text: "METROPOLIS · Esc oder Shift+M zurück",
    style: {
      fontFamily: "Inter, sans-serif",
      fontSize: 10,
      fill: 0xf5c451,
      letterSpacing: 3,
      dropShadow: { color: 0x000000, blur: 4, distance: 1, alpha: 0.7 },
    },
  });
  metropolisHint.anchor.set(0.5, 0);
  metropolisLayer.addChild(metropolisFrame, metropolisLabels, metropolisHint);
  app.stage.addChild(metropolisLayer);
  /**
   * Pool of reusable texts for rival labels. Index 0 is reserved for the
   * player tower; rivals occupy indices 1..N. We hide unused entries instead
   * of destroying them so toggling the view is cheap.
   */
  const metropolisLabelPool: Array<{ name: Text; sub: Text }> = [];
  function ensureMetropolisLabel(idx: number): { name: Text; sub: Text } {
    let entry = metropolisLabelPool[idx];
    if (entry) return entry;
    const name = new Text({
      text: "",
      style: {
        fontFamily: "Inter, sans-serif",
        fontSize: 13,
        fill: 0xf5f5f0,
        align: "center",
        fontWeight: "600",
        letterSpacing: 1.5,
        dropShadow: { color: 0x000000, blur: 4, distance: 1, alpha: 0.7 },
      },
    });
    name.anchor.set(0.5, 1);
    const sub = new Text({
      text: "",
      style: {
        fontFamily: "Inter, sans-serif",
        fontSize: 11,
        fill: 0xf5c451,
        align: "center",
        letterSpacing: 1.2,
        dropShadow: { color: 0x000000, blur: 3, distance: 1, alpha: 0.6 },
      },
    });
    sub.anchor.set(0.5, 1);
    metropolisLabels.addChild(name, sub);
    entry = { name, sub };
    metropolisLabelPool[idx] = entry;
    return entry;
  }

  const groundWorld = new Graphics();
  // Street-level "city furniture" — trees, parked cars, streetlamps, hydrants,
  // benches, bus stops. The Container holds:
  //   - streetDecorGfx: a single Graphics child for procedural pieces
  //     (drop-shadows under sprites, lamp halos at night, fallbacks while
  //     PixelLab assets are still warming up).
  //   - Sprite children: tree/lamp/bus_stop/hydrant/bench/trash/bicycle_rack
  //     etc. mounted by `redrawStreetDecor()`. We track them in
  //     `streetDecorSprites` so we can destroy them all on each rebuild.
  // Re-rendered cheaply on placement / demolition; not re-rendered every
  // frame, so the alloc-and-destroy pattern is safe.
  const streetDecor = new Container();
  const streetDecorGfx = new Graphics();
  streetDecor.addChild(streetDecorGfx);
  const streetDecorSprites: Sprite[] = [];
  // Trigger asset warmup; once the PNGs land we redraw so the first scene
  // doesn't sit on procedural fallbacks for the whole session.
  void warmDecorAssets().then(() => redrawStreetDecor());
  const grid = new Graphics();
  const frame = new Graphics();
  const roomShadows = new Graphics(); // cast shadows under each room (drawn before rooms)
  const rooms = new Graphics();
  // Sprite-composed per-room interiors. Each room kind that has artwork in
  // `assets/rooms/` gets a child Container here; the Graphics-based `rooms`
  // layer above skips those kinds so we don't double-render. Kinds without
  // artwork keep using the legacy vector renderer.
  const roomSprites = new Container();
  // Atmospheric softening at very high zoom: PixelLab assets have crisp
  // pixel-art outlines that, when upscaled 4-6×, read as "stamped on top of"
  // the soft-rendered parallax background. A tiny blur filter knocks the
  // edges back so the sprites integrate. Strength is updated per redraw
  // based on camera zoom (0 below ~3×, ramps to ~0.28 at MAX_ZOOM=6).
  // Halved from the original 0.55 ceiling once the new PixelLab batch
  // landed — those sprites read sharp enough that the old blur was over-
  // softening detail that's now worth seeing.
  const roomSpriteBlur = new BlurFilter({ strength: 0, quality: 2 });
  roomSprites.filters = [roomSpriteBlur];
  const spriteRenderer: RoomSpriteRenderer = createRoomSpriteRenderer({
    parent: roomSprites,
    // Re-render once a family's PNGs finish loading. Without this, rooms
    // shown immediately after save-load stay as bare programmatic shells
    // until the next user-triggered redraw (e.g. placing a new room).
    onAssetsReady: () => redrawRooms(),
  });
  const rimLight = new Graphics(); // additive directional sun/moon highlight
  rimLight.blendMode = "add";
  const roomsOverlay = new Graphics(); // blackout / VIP-pulse — cached, redrawn on flag change
  const pulseRingGfx = new Graphics(); // ephemeral focus-pulse ring — cleared every frame
  const moodOverlay = new Graphics(); // per-room happiness heatmap (toggleable)
  // Vacancy badges — a small icon over each room that has empty residence
  // slots (cooldown after move-out, or just under-populated) or unstaffed
  // workplace positions. Drawn on top of the heatmap so it stays visible
  // when the heatmap is on.
  const vacancyOverlay = new Graphics();
  // Person simulation layer — every named tenant becomes a runtime entity
  // with a real position and a state machine (walk → wait → ride elevator →
  // activity). The `tenantDots` Graphics now holds person sprites; the
  // `elevators` Graphics holds the cab + shaft visuals driven by the same sim.
  const tenantDots = new Graphics();
  const elevators = new Graphics();
  // Stress aura around overloaded elevator shafts. Drawn behind the tenant
  // sprites so the queued gold-dots stay readable on top of the warning halo.
  const elevatorStress = new Graphics();
  // Sidewalk pedestrians + a sparse car flow — pure cosmetic ambient life.
  const streetLife: StreetLifeLayer = createStreetLife();
  // Seasonal weather particles — snow / leaves / blossoms. Stage-fixed.
  const seasonParticles: SeasonParticleLayer = createSeasonParticles();
  let personSim: PersonSimLayer | null = null;
  const ghost = new Graphics();
  // "Why can't I build here?" pill shown above a red ghost.
  const reasonLabel = new Container();
  const reasonBg = new Graphics();
  const reasonText = new Text({
    text: "",
    style: { fontFamily: "Inter, sans-serif", fontSize: 12, fontWeight: "600", fill: 0xffffff },
  });
  reasonText.anchor.set(0.5, 0.5);
  reasonLabel.addChild(reasonBg, reasonText);
  reasonLabel.visible = false;
  // Synergy preview during build mode: highlights involved rooms + connection lines.
  // Sits on top of rooms so it pops, but below the ghost which it complements.
  const synergyHints = new Graphics();
  const synergyLabels = new Container();
  // Fire / smoke layer. Drawn additively for flames, normal blend for smoke.
  const fireLayer = new Graphics();
  const smokeLayer = new Graphics();
  const floorLabels = new Container();
  // Facade FX — sits ABOVE rooms but BELOW pulseRing/ghost so the marquee
  // bulbs read on top of the lobby's interior detail. The night-glow halo
  // that lives inside this layer renders behind the bulbs via additive blend.
  const facadeFx: FacadeFXLayer = createFacadeFX();
  // Street decor sits ABOVE the deep ground but BELOW grid/rooms — so when a
  // room is placed at floor 0, the room's rectangle visually occludes the
  // decoration in those cells (and `redrawStreetDecor()` also explicitly
  // skips occupied cells so they stay clean and avatars walking past don't
  // see floating tree-tops poking out).
  // streetLife (moving cars + walkers) sits ABOVE rooms/roomSprites and
  // tower-internal visuals so vehicles read as driving "in front of" the
  // building plane — without this they ducked behind the lobby facade.
  // streetDecor stays below rooms (intentional: a placed room occludes
  // lampposts/trees in its footprint). Effects (smoke, fire, ghost preview,
  // floor labels) still render on top of streetLife so a fire's smoke etc.
  // remain visible above passing cars.
  world.addChild(groundWorld, streetDecor, grid, frame, roomShadows, rooms, roomSprites, rimLight, elevatorStress, tenantDots, roomsOverlay, moodOverlay, vacancyOverlay, elevators, facadeFx.container, streetLife.container, smokeLayer, fireLayer, pulseRingGfx, synergyHints, ghost, synergyLabels, floorLabels, reasonLabel);

  // Weather overlay is stage-fixed (falls across the screen regardless of pan)
  const weather = new Graphics();
  const heatOverlay = new Graphics();
  app.stage.addChild(weather, heatOverlay, seasonParticles.container);

  // Effects layer (confetti, float text) lives at stage level — screen coords.
  const effects: Effects = createEffects(app, app.stage);

  // Rebuild floor labels once; they sit in world space so they pan/zoom.
  // Pushed well to the left so they don't compete with the tower footprint.
  function buildFloorLabels() {
    floorLabels.removeChildren();
    const LABEL_X = -CELL_PX * 16;
    for (let f = 1; f <= 80; f++) {
      // Every fifth storey as the player counts them (index 4 = "5").
      if ((f + 1) % 5 !== 0) continue;
      const y = -f * FLOOR_PX;
      const text = new Text({
        text: floorShort(f),
        style: {
          fontFamily: "JetBrains Mono, ui-monospace, monospace",
          fontSize: 10,
          fill: 0xf5c451,
          align: "right",
        },
      });
      text.alpha = 0.3;
      text.x = LABEL_X;
      text.y = y - FLOOR_PX / 2 - 6;
      floorLabels.addChild(text);
    }
    // Negative-Floor-Labels in Kupfer-Bronze, damit sich der Untergrund
    // visuell vom Tagesgold abhebt. Jede Etage labelled (nicht jede 5te),
    // weil das Untergrundgebiet schmal ist.
    for (let f = -1; f >= -4; f--) {
      const y = -f * FLOOR_PX;
      const text = new Text({
        text: floorShort(f),
        style: {
          fontFamily: "JetBrains Mono, ui-monospace, monospace",
          fontSize: 10,
          fill: 0xc6925a,
          align: "right",
        },
      });
      text.alpha = 0.45;
      text.x = LABEL_X;
      text.y = y - FLOOR_PX / 2 - 6;
      floorLabels.addChild(text);
    }
    const gtext = new Text({
      text: "EG",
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
  /**
   * Frame the tower inside the part of the screen the HUD leaves free: below
   * the two top bars, left of the build rail. Zooms out just far enough that
   * the roof clears the top HUD (never in past 1×), so loading a tall tower
   * — or pressing 0 — shows the whole building instead of sliding its upper
   * floors under the status bar.
   */
  function centerCamera() {
    const w = app.renderer.width;
    const h = app.renderer.height;
    const narrow = w < 900;
    const insetTop = narrow ? 120 : 150;
    const insetRight = narrow ? 0 : 250;
    const groundY = h * 0.78;
    let minX = 0;
    let maxX = 1;
    let top = 1;
    for (const r of opts.state.rooms) {
      const spec = ROOM_SPECS[r.kind];
      minX = Math.min(minX, r.x);
      maxX = Math.max(maxX, r.x + spec.width);
      top = Math.max(top, r.floor + spec.height);
    }
    // +1.3 floors of headroom for the roofscape and the beacon mast.
    const needed = (top + 1.3) * FLOOR_PX;
    // A young tower is framed close (up to 2.2×): a lone lobby at 1× was a
    // 35px box lost under two rival skyscrapers.
    const zoomH = (groundY - insetTop) / (needed + 2 * FLOOR_PX);
    // …and wide towers must fit between the mini map and the build rail.
    const zoomW = (w - insetRight - (narrow ? 20 : 190)) / ((maxX - minX + 2) * CELL_PX);
    const zoom = Math.max(MIN_ZOOM, Math.min(2.2, zoomH, zoomW));
    camera.zoom = zoom;
    const midWorldX = ((minX + maxX) / 2) * CELL_PX;
    camera.x = (w - insetRight) / 2 - midWorldX * zoom;
    camera.y = groundY;
  }
  centerCamera();
  /**
   * Auto-framing. Until the player moves the camera themselves, every room
   * they place eases the view back to "whole tower, clear of the HUD" — so
   * the close-up opening shot widens by itself as the tower grows instead
   * of sliding floor five under the status bar. The first manual pan or
   * zoom hands the camera over for good; 0 takes the framing back.
   */
  let autoFrame = true;
  let frameTarget: { x: number; y: number; zoom: number } | null = null;
  /** `elapsed` timestamp from which the pending re-frame may start easing. */
  let frameDue = 0;
  function retargetFrame() {
    const keep = { x: camera.x, y: camera.y, zoom: camera.zoom };
    centerCamera();
    const target = { x: camera.x, y: camera.y, zoom: camera.zoom };
    camera.x = keep.x;
    camera.y = keep.y;
    camera.zoom = keep.zoom;
    // Only ever widen the shot. Re-centring after every click would slide
    // the cells out from under a player placing rooms one by one.
    if (target.zoom >= camera.zoom - 0.01) return;
    frameTarget = target;
    // …and wait a beat, so a quick series of placements is not disturbed.
    frameDue = elapsed + 900;
  }
  function releaseAutoFrame() {
    autoFrame = false;
    frameTarget = null;
  }
  // Captured ONCE so sky-ambience parallax is computed relative to the
  // scene's neutral camera position. Without this, ambient effects would
  // start out shifted on the first frame because the parallax formula
  // multiplies absolute camera.x — we want the *delta* from start.
  const initialCameraX = camera.x;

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
    drawMoon(sky, moonX, moonY, moonR, 1);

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

    // --- City silhouettes (stage-space, parallaxed). Geometry is greyscale;
    // `setSkylineMood` colours each layer through its tint. ---
    farBgWindows = drawSkylineLayer(farBuildings, {
      seed: 202, baseY: horizonScreenY + 6, startX: -200, endX: w * 3 + 200,
      minW: 24, maxW: 84, minH: 40, maxH: 180, gap: 10,
      pitchX: 6, pitchY: 10, winW: 2, winH: 3, litChance: 0.1, detail: 0,
      warmColors: [0xffd587, 0xffeac2],
    });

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

    // --- Mid + near city silhouettes ---
    midBgWindows = drawSkylineLayer(midBuildings, {
      seed: 505, baseY: horizonScreenY + 40, startX: -300, endX: w * 3 + 300,
      minW: 60, maxW: 180, minH: 90, maxH: 310, gap: 20,
      pitchX: 9, pitchY: 14, winW: 3, winH: 5, litChance: 0.25, detail: 0.5,
      warmColors: [0xffc978, 0xffe4a8],
    });
    nearBgWindows = drawSkylineLayer(nearBuildings, {
      seed: 818, baseY: horizonScreenY + 80, startX: -400, endX: w * 3 + 400,
      minW: 80, maxW: 240, minH: 130, maxH: 390, gap: 14,
      pitchX: 12, pitchY: 18, winW: 4, winH: 6, litChance: 0.3, detail: 1,
      warmColors: [0xffb878, 0xffd4a0],
    });

    // --- Ground (world space) — geological cross-section underneath the
    // tower. Now that the player can pan down past the street, the area below
    // Y=0 needs to feel intentional. Rendered as layered strata + utility
    // lines + a cosy street level. ---
    const GROUND_EXTENT = 4000;
    drawGround(groundWorld, GROUND_EXTENT, 200000);

    // --- Grid: subtle floor lines, accented ground line ---
    grid.clear();
    const floors = 80;
    for (let f = -6; f <= floors; f++) {
      const y = -f * FLOOR_PX;
      // Unter Floor 0: stärker betonen (Kupfer-Gold), damit man die Etagen
      // durch den dunklen Untergrund-Hintergrund klar sieht.
      // The street line itself is drawn by the pavement in `drawGround`.
      const alpha = f === 0 ? 0 : f < 0 ? 0.07 : f % 5 === 0 ? 0.055 : 0.03;
      const color = f < 0 ? 0xffe2b8 : 0xffffff;
      grid
        .rect(-GROUND_EXTENT, y, GROUND_EXTENT * 2, 1)
        .fill({ color, alpha });
    }
    const cells = 80;
    for (let c = -cells; c <= cells; c++) {
      const x = c * CELL_PX;
      grid
        .rect(x, -floors * FLOOR_PX, 1, floors * FLOOR_PX + 6 * FLOOR_PX)
        .fill({ color: 0xffffff, alpha: c === 0 ? 0.06 : 0.02 });
    }

    groundOverlay.clear();
    redrawStreetDecor();
    // The sky above was painted for deep night. Force the next frame to
    // re-tint for the actual hour — otherwise a tower loaded at 07:00 (or any
    // window resize) keeps a midnight sky over a daylit city until the sun
    // has moved far enough to trip the re-tint threshold.
    lastDayPhase = -1;
  }

  /**
   * Pseudo-random in [0,1) seeded by an integer cell index. Stable across
   * renders, so the same cell always gets the same decoration.
   */
  function decorRng(cellIdx: number, salt: number = 0): number {
    let h = (cellIdx * 0x9e3779b1 + salt * 0x85ebca6b + 0x12345) | 0;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  /**
   * Redraw all street-level "city furniture" (trees, parked cars, lamps,
   * hydrants, benches) into the `streetDecor` Graphics. Skips any cell that
   * is occupied by a ground-floor (floor=0) room so decorations vanish
   * cleanly under the player's build instead of poking through the floor.
   *
   * Called on initial setup, on resize (`rebuildStatic`), and from
   * `redrawRooms` so placement/demolition immediately reflects.
   */
  /**
   * Mount a sprite from a DecorAsset at world position (cx, baselineY) with
   * its visible silhouette scaled to `targetHeight` world px and the bottom
   * snapped to baselineY. Returns the mounted sprite (already added to
   * `streetDecor` and tracked in `streetDecorSprites`), or null if the
   * asset hasn't loaded yet — caller should fall back to procedural draw.
   */
  function mountDecorSprite(
    asset: DecorAsset,
    cx: number,
    baselineY: number,
    targetHeight: number,
    flipH: boolean = false,
  ): Sprite | null {
    const tex = getCachedDecorTexture(asset.url);
    if (!tex) return null;
    const sp = new Sprite(tex);
    sp.anchor.set(0.5, 1);
    const scale = targetHeight / sp.height;
    sp.scale.set(scale * (flipH ? -1 : 1), scale);
    sp.position.set(cx, baselineY);
    streetDecor.addChild(sp);
    streetDecorSprites.push(sp);
    return sp;
  }

  /**
   * Mount a vehicle sprite (parked car) at (cx, baselineY) with its
   * visible width scaled to `targetLen`. Reuses the same vehicle texture
   * pool as moving cars so the visual style matches.
   */
  function mountParkedCar(
    asset: VehicleAsset,
    cx: number,
    baselineY: number,
    targetLen: number,
    flipH: boolean,
  ): Sprite | null {
    const tex = getCachedVehicleTexture(asset.url);
    if (!tex) return null;
    const sp = new Sprite(tex);
    sp.anchor.set(0.5, 1);
    const scale = targetLen / sp.width;
    sp.scale.set(scale * (flipH ? -1 : 1), scale);
    sp.position.set(cx, baselineY);
    streetDecor.addChild(sp);
    streetDecorSprites.push(sp);
    return sp;
  }

  function pickFromSeed<T>(arr: readonly T[], seed: number): T | null {
    if (arr.length === 0) return null;
    return arr[Math.floor(seed * arr.length) % arr.length] ?? arr[0]!;
  }

  function redrawStreetDecor() {
    // Reset both layers: clear the procedural Graphics + dispose all sprite
    // children (kept tracked in `streetDecorSprites` for exactly this).
    streetDecorGfx.clear();
    for (const sp of streetDecorSprites) sp.destroy();
    streetDecorSprites.length = 0;

    const GROUND_EXTENT = 4000;
    const cellsHalfRange = Math.ceil(GROUND_EXTENT / CELL_PX);
    const season = getSeason(opts.getClockTick());

    // Build occupancy: every cell that a ground-floor room covers.
    const occupied = new Set<number>();
    for (const r of opts.state.rooms) {
      if (r.floor !== 0) continue;
      const spec = ROOM_SPECS[r.kind];
      for (let dx = 0; dx < spec.width; dx++) occupied.add(r.x + dx);
    }

    // Resolve seasonal asset pools once per redraw — cheap-but-non-trivial
    // filter, no point repeating per cell.
    const treeAssets = getDecorAssetsForSeason("tree", season);
    const lampAssets = getDecorAssetsForSeason("lamp", season);
    const busStopAssets = getDecorAssetsForSeason("bus_stop", season);
    const benchAssets = getDecorAssetsForSeason("bench", season);
    const hydrantAssets = getDecorAssetsForSeason("hydrant", season);
    const trashAssets = getDecorAssetsForSeason("trash_bin", season);
    const bicycleAssets = getDecorAssetsForSeason("bicycle_rack", season);
    const vehicleAssets = getVehicleAssets();

    for (let c = -cellsHalfRange; c < cellsHalfRange; c++) {
      if (occupied.has(c)) continue;
      const cx = c * CELL_PX + CELL_PX / 2;
      // Lamps anchor a regular rhythm every 5 cells so the eye sees a beat
      // along the street; everything else is per-cell roulette.
      if (Math.abs(c % 5) === 0) {
        drawStreetLamp(cx, lampAssets, c);
        continue;
      }
      // Bus stops are a rare every-17th-cell anchor so they read as a
      // notable landmark rather than a frequent prop. Skip if no asset yet.
      if (busStopAssets.length > 0 && Math.abs(c) % 17 === 7) {
        drawBusStop(cx, busStopAssets, c);
        continue;
      }
      const r = decorRng(c, 1);
      // Roulette weights. Parked-car range narrowed from [0.28..0.52]
      // (24% of cells) to [0.28..0.45] (17%) — ~30% fewer parked
      // vehicles after playtest feedback that the curb felt over-stuffed.
      // The freed range becomes empty sidewalk, which reads as breathing
      // room rather than wasted space.
      if (r < 0.28) drawTree(cx, treeAssets, c);
      else if (r < 0.45) drawCar(cx, vehicleAssets, c);
      else if (r < 0.51) drawHydrant(cx, hydrantAssets, c);
      else if (r < 0.59) drawBench(cx, benchAssets, c);
      else if (r < 0.65) drawTrashBin(cx, trashAssets, c);
      else if (r < 0.69) drawBicycleRack(cx, bicycleAssets, c);
      // remainder: empty sidewalk
    }
  }

  function drawStreetLamp(cx: number, assets: readonly DecorAsset[], cellIdx: number) {
    const asset = pickFromSeed(assets, decorRng(cellIdx, 23));
    let postTopY = -30; // halo center, procedural-fallback default
    let mounted = false;
    if (asset) {
      const sp = mountDecorSprite(asset, cx, 0, asset.displayHeight);
      if (sp) {
        // Bulb housing sits near the top of the sprite — push the halo a
        // few px down from the absolute top so it surrounds the bulb, not
        // empty air above it.
        postTopY = -asset.displayHeight + 4;
        mounted = true;
      }
    }
    if (!mounted) {
      // Procedural fallback (only triggers before the lamp PNG has loaded).
      streetDecorGfx.rect(cx - 0.5, -32, 1, 32).fill({ color: 0x2a2418, alpha: 0.92 });
      streetDecorGfx.rect(cx - 1.6, -3, 3.2, 3).fill({ color: 0x1a1410, alpha: 0.95 });
      streetDecorGfx.rect(cx - 5, -34, 10, 3).fill({ color: 0x2a2418, alpha: 0.95 });
      streetDecorGfx.rect(cx - 5, -31, 10, 1).fill({ color: 0x1a1410, alpha: 0.85 });
      streetDecorGfx.circle(cx, -30, 1.8).fill({ color: 0xffe4a8, alpha: 0.98 });
    }
    // Warm halo always rendered procedurally on top of the sprite — additive
    // glow doesn't bake well into the source PNG, and we want it to react
    // to the day/night cycle (currently static, but the layer is here).
    // Sprite-bulb sits offset from the post centerline (the lamp's curved
    // arm hangs the bulb slightly to the lower-left), so the halo follows:
    // -4 px horizontal, +5 px down from the cropped sprite's top corner.
    const haloX = cx - 4;
    const haloY = postTopY + 5;
    streetDecorGfx.circle(haloX, haloY, 4).fill({ color: 0xffd079, alpha: 0.22 });
    streetDecorGfx.circle(haloX, haloY, 8).fill({ color: 0xffd079, alpha: 0.10 });
    streetDecorGfx.circle(haloX, haloY, 14).fill({ color: 0xffd079, alpha: 0.04 });
    // Pool of light on the sidewalk below the bulb (also shifted left).
    streetDecorGfx.ellipse(haloX, -1, 12, 2.5).fill({ color: 0xffd079, alpha: 0.08 });
  }

  function drawTree(cx: number, assets: readonly DecorAsset[], cellIdx: number) {
    // Soft ground shadow always procedural — it adapts to the kerb tone
    // without baking shadow tone into every tree PNG.
    streetDecorGfx.ellipse(cx, -0.5, 6, 1.2).fill({ color: 0x000000, alpha: 0.3 });
    const asset = pickFromSeed(assets, decorRng(cellIdx, 7));
    if (asset && mountDecorSprite(asset, cx, 0, asset.displayHeight)) {
      return;
    }
    // Procedural fallback while the PNG warms up.
    streetDecorGfx.rect(cx - 0.7, -8, 1.4, 8).fill({ color: 0x2a1d12 });
    streetDecorGfx.rect(cx - 1, -8, 0.5, 8).fill({ color: 0x1a1108, alpha: 0.6 });
    const lush = decorRng(cellIdx, 7) < 0.5;
    const canopyBase = lush ? 0x2c4828 : 0x344a2a;
    const canopyMid = lush ? 0x3e5e36 : 0x466234;
    const canopyTop = lush ? 0x547a44 : 0x5a8246;
    streetDecorGfx.ellipse(cx, -10, 8, 5).fill({ color: canopyBase });
    streetDecorGfx.ellipse(cx - 3, -13, 6, 5).fill({ color: canopyMid });
    streetDecorGfx.ellipse(cx + 3, -13, 6, 5).fill({ color: canopyMid });
    streetDecorGfx.ellipse(cx, -16, 7, 5).fill({ color: canopyTop });
    streetDecorGfx.ellipse(cx + 1, -19, 4, 3).fill({ color: canopyTop });
  }

  function drawBusStop(cx: number, assets: readonly DecorAsset[], cellIdx: number) {
    const asset = pickFromSeed(assets, decorRng(cellIdx, 31));
    if (!asset) return;
    // Bus stops face either left or right; the sprite is drawn facing
    // right by default. Flip half of them by cell parity for visual mix.
    const flip = (cellIdx & 1) === 0;
    mountDecorSprite(asset, cx, 0, asset.displayHeight, flip);
    // Tiny ground shadow under the shelter base.
    streetDecorGfx.ellipse(cx, -0.4, 14, 1.4).fill({ color: 0x000000, alpha: 0.25 });
  }

  function drawCar(cx: number, assets: readonly VehicleAsset[], cellIdx: number) {
    // Reuse the vehicle sprite pool for parked cars. Excluded kinds are
    // the ones that "rarely park on a city street" — they're either in
    // active service (taxi, ambulance, bus) or only appear at events
    // (food_truck). Sedans, hatchbacks, sports cars, pickups, vans, and
    // motorcycles all read fine as residential street parking.
    const pool = assets.filter(
      (a) =>
        a.kind !== "ambulance" &&
        a.kind !== "food_truck" &&
        a.kind !== "bus" &&
        a.kind !== "taxi",
    );
    if (pool.length === 0) return;
    const asset = pool[Math.floor(decorRng(cellIdx, 13) * pool.length)] ?? pool[0]!;
    const flip = decorRng(cellIdx, 17) < 0.5;
    // Shadow rendered first — visible even before the texture loads.
    streetDecorGfx.ellipse(cx, -0.4, asset.displayLen * 0.55, 1.4).fill({ color: 0x000000, alpha: 0.35 });
    mountParkedCar(asset, cx, 0, asset.displayLen, flip);
  }

  function drawHydrant(cx: number, assets: readonly DecorAsset[], cellIdx: number) {
    const asset = pickFromSeed(assets, decorRng(cellIdx, 41));
    if (asset && mountDecorSprite(asset, cx, 0, asset.displayHeight)) return;
    // Procedural fallback.
    streetDecorGfx.rect(cx - 1.8, -8, 3.6, 8).fill({ color: 0xc83828 });
    streetDecorGfx.rect(cx - 2.6, -10, 5.2, 2).fill({ color: 0xc83828 });
    streetDecorGfx.rect(cx - 2.4, -5.5, 4.8, 0.9).fill({ color: 0x8a2418 });
    streetDecorGfx.rect(cx - 3.2, -6.5, 0.8, 1.4).fill({ color: 0x8a2418 });
    streetDecorGfx.rect(cx + 2.4, -6.5, 0.8, 1.4).fill({ color: 0x8a2418 });
    streetDecorGfx.circle(cx, -10, 0.7).fill({ color: 0xffd079 });
    streetDecorGfx.rect(cx - 1.4, -8, 0.5, 8).fill({ color: 0xff8a78, alpha: 0.45 });
  }

  function drawBench(cx: number, assets: readonly DecorAsset[], cellIdx: number) {
    const asset = pickFromSeed(assets, decorRng(cellIdx, 53));
    if (asset && mountDecorSprite(asset, cx, 0, asset.displayHeight)) return;
    // Procedural fallback.
    streetDecorGfx.rect(cx - 6, -3, 1, 3).fill({ color: 0x3a2a1c });
    streetDecorGfx.rect(cx + 5, -3, 1, 3).fill({ color: 0x3a2a1c });
    streetDecorGfx.rect(cx - 7, -4, 14, 1.2).fill({ color: 0x6a4a30 });
    streetDecorGfx.rect(cx - 7, -8, 14, 1).fill({ color: 0x6a4a30 });
    for (let i = -6; i <= 5; i += 3) {
      streetDecorGfx.rect(cx + i, -8, 0.5, 4).fill({ color: 0x4a3422 });
    }
    streetDecorGfx.rect(cx - 7, -3.4, 14, 0.4).fill({ color: 0x2a1d12, alpha: 0.7 });
  }

  function drawTrashBin(cx: number, assets: readonly DecorAsset[], cellIdx: number) {
    const asset = pickFromSeed(assets, decorRng(cellIdx, 67));
    if (asset && mountDecorSprite(asset, cx, 0, asset.displayHeight)) return;
    // Procedural fallback.
    streetDecorGfx.rect(cx - 2.4, -8, 4.8, 8).fill({ color: 0x2a3a3e });
    streetDecorGfx.rect(cx - 3, -9.4, 6, 1.6).fill({ color: 0x1a2528 });
    streetDecorGfx.rect(cx - 3, -9.6, 6, 0.5).fill({ color: 0x4a5a5e });
    streetDecorGfx.rect(cx - 1.4, -6, 2.8, 0.6).fill({ color: 0x6a8a4a });
    streetDecorGfx.rect(cx - 1.4, -4, 2.8, 0.6).fill({ color: 0x6a8a4a });
    streetDecorGfx.rect(cx - 2, -8, 0.6, 8).fill({ color: 0x4a5a5e, alpha: 0.5 });
  }

  function drawBicycleRack(cx: number, assets: readonly DecorAsset[], cellIdx: number) {
    const asset = pickFromSeed(assets, decorRng(cellIdx, 79));
    if (!asset) return; // No procedural fallback — feature is sprite-only.
    const flip = (cellIdx & 1) === 1;
    mountDecorSprite(asset, cx, 0, asset.displayHeight, flip);
  }


  function redrawRooms() {
    rooms.clear();
    const tick = opts.getClockTick();
    const stars = opts.getStars();
    const phase = dayPhase(tick);
    const liveSpriteIds = new Set<string>();
    if (isDensityModeActive()) {
      // Compact LOD: a single colored bar per room. No per-instance furniture,
      // no occupancy lookups (the bar tint is purely category-driven).
      // Sprite layer is hidden in this mode — clear all sprite nodes too.
      for (const r of opts.state.rooms) {
        drawRoomBlock(rooms, r);
      }
      roomSprites.visible = false;
    } else {
      roomSprites.visible = true;
      for (const r of opts.state.rooms) {
        const occ = roomOccupancy(r, tick, stars);
        const ctx = { dayPhase: phase, occupancy: occ.fill, elapsed };
        if (spriteRenderer.canRender(r.kind)) {
          spriteRenderer.upsertRoom(r, ctx);
          liveSpriteIds.add(r.id);
        } else {
          drawRoom(rooms, r, ctx);
        }
      }
      // Drop sprite nodes for rooms that no longer exist (demolish, kind change).
      spriteRenderer.retain(liveSpriteIds);
      // Zoom-driven atmospheric blur: 0 strength below ~3× zoom (sprites read
      // crisp at typical play zooms), then linearly ramp toward 0.55 as we
      // approach MAX_ZOOM. The 3× threshold matches the inflection point
      // where pixel-art outlines start dominating screen-space and feel
      // "stamped on" relative to the soft parallax skyline.
      const z = camera.zoom;
      // Blur disabled — testing whether the new PixelLab assets read
      // well at all zooms without softening. Re-enable by restoring:
      //   roomSpriteBlur.strength = z <= 3 ? 0 : Math.min(0.28, (z - 3) * 0.09);
      roomSpriteBlur.strength = 0;
    }
    redrawFrame();
    redrawShadowsAndRim();
    // Street furniture: occupied ground-floor cells get hidden; freshly
    // demolished cells repopulate with deterministic decor.
    redrawStreetDecor();
    // Person sim depends on placed rooms — re-sync when layout changes.
    personSim?.syncRooms();
  }

  /**
   * Density-Mode (Stack-LOD): when the camera zooms below this threshold,
   * the per-room renderer collapses to flat category-colored bars so the
   * full tower fits on screen and the player can read the macro structure.
   * The user can disable this auto-switch via the Visual-Options HUD.
   */
  const DENSITY_ZOOM_THRESHOLD = 0.6;
  let lastDensityActive = false;
  function isDensityModeActive(): boolean {
    return opts.getVisualOptions().densityMode && camera.zoom < DENSITY_ZOOM_THRESHOLD;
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
    // Density-LOD mode swaps rooms for flat category bars; per-room shadows
    // and rim-light would just clutter that view, so skip them entirely.
    if (isDensityModeActive()) return;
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

    // Outer vertical pilasters, per floor, hugging that floor's own extent.
    // (They used to span the tower's *overall* footprint top-to-bottom, which
    // left a free-standing hairline in mid-air beside every floor narrower
    // than the widest one.)
    const wallAlpha = 0.85;
    for (const [f, ext] of byFloor) {
      const y = -(f + 1) * FLOOR_PX;
      frame
        .rect(ext.minX * CELL_PX - 1, y, 1, FLOOR_PX)
        .fill({ color: 0x4a5178, alpha: wallAlpha });
      frame
        .rect(ext.maxX * CELL_PX, y, 1, FLOOR_PX)
        .fill({ color: 0x4a5178, alpha: wallAlpha });
    }

    drawRoofs(highest);
  }

  /**
   * Roofscape. Wherever a room has open sky above it, the tower gets a
   * parapet and — on runs wide enough — rooftop furniture: AC units, vent
   * stacks, a water tank, a dish. The single highest roof carries the mast
   * with the aviation beacon. Without this the tower simply stopped at the
   * last room's ceiling, like a cut-away drawing rather than a building.
   * Props are picked from a hash of the cell, so they never shuffle when
   * something unrelated is built.
   */
  function drawRoofs(highest: number) {
    const occupied = new Set<string>();
    const openTop = new Set<RoomKind>(["rooftop-garden", "rooftop-bar", "cathedral"]);
    const kindAt = new Map<string, RoomKind>();
    for (const r of opts.state.rooms) {
      const spec = ROOM_SPECS[r.kind];
      for (let f = r.floor; f < r.floor + spec.height; f++) {
        for (let cx = r.x; cx < r.x + spec.width; cx++) {
          occupied.add(`${f}:${cx}`);
          kindAt.set(`${f}:${cx}`, r.kind);
        }
      }
    }
    // Collect contiguous exposed runs per floor.
    const runs: { f: number; x0: number; x1: number; bare: boolean }[] = [];
    const cellsByFloor = new Map<number, number[]>();
    for (const key of occupied) {
      const [fs, xs] = key.split(":");
      const f = Number(fs);
      if (f < 0 || occupied.has(`${f + 1}:${xs}`)) continue;
      if (!cellsByFloor.has(f)) cellsByFloor.set(f, []);
      cellsByFloor.get(f)!.push(Number(xs));
    }
    for (const [f, xs] of cellsByFloor) {
      xs.sort((a, b) => a - b);
      let start = xs[0]!;
      let prev = start;
      const flush = (x0: number, x1: number) => {
        let bare = true;
        for (let cx = x0; cx <= x1; cx++) if (openTop.has(kindAt.get(`${f}:${cx}`)!)) bare = false;
        runs.push({ f, x0, x1: x1 + 1, bare });
      };
      for (let i = 1; i < xs.length; i++) {
        const cx = xs[i]!;
        if (cx !== prev + 1) {
          flush(start, prev);
          start = cx;
        }
        prev = cx;
      }
      flush(start, prev);
    }
    const hash = (a: number, b: number) => {
      let h = (a * 73856093) ^ (b * 19349663) ^ 0x9e3779b9;
      h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
      return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
    };
    const BODY = 0x7780a2;
    const LIGHT = 0xb4bcd8;
    const DARK = 0x363c5c;
    let mastDone = false;
    for (const run of runs) {
      const y = -(run.f + 1) * FLOOR_PX;
      const x0 = run.x0 * CELL_PX;
      const x1 = run.x1 * CELL_PX;
      // Parapet: slab + lit coping + end caps.
      frame.rect(x0 - 2, y - 4, x1 - x0 + 4, 4).fill({ color: DARK });
      frame.rect(x0 - 2, y - 5, x1 - x0 + 4, 1.5).fill({ color: LIGHT, alpha: 0.9 });
      frame.rect(x0 - 2, y - 1, x1 - x0 + 4, 1).fill({ color: 0x000000, alpha: 0.4 });
      if (!run.bare) continue;
      const cells = run.x1 - run.x0;
      for (let c = 0; c < cells; c++) {
        const cx = x0 + c * CELL_PX;
        const h = hash(run.f, run.x0 + c);
        const top = y - 5;
        if (h < 0.22) {
          // AC unit with grille.
          frame.rect(cx + 8, top - 8, 14, 8).fill({ color: BODY });
          frame.rect(cx + 8, top - 8, 14, 1.5).fill({ color: LIGHT });
          for (let gx = cx + 10; gx < cx + 21; gx += 3) frame.rect(gx, top - 5, 1, 4).fill({ color: DARK, alpha: 0.8 });
        } else if (h < 0.36) {
          // Vent stack with cap.
          frame.rect(cx + 14, top - 10, 3, 10).fill({ color: BODY });
          frame.rect(cx + 12, top - 12, 7, 2.5).fill({ color: LIGHT });
        } else if (h < 0.46 && c + 1 < cells) {
          // Water tank on stilts.
          frame.rect(cx + 9, top - 5, 1.5, 5).fill({ color: DARK });
          frame.rect(cx + 21, top - 5, 1.5, 5).fill({ color: DARK });
          frame.rect(cx + 7, top - 16, 18, 11).fill({ color: 0x8a6f58 });
          frame.rect(cx + 7, top - 16, 4, 11).fill({ color: 0xffffff, alpha: 0.14 });
          frame.rect(cx + 7, top - 12, 18, 1).fill({ color: 0x000000, alpha: 0.3 });
          frame.poly([cx + 6, top - 16, cx + 26, top - 16, cx + 16, top - 21]).fill({ color: 0x6a5546 });
        } else if (h < 0.54) {
          // Satellite dish.
          frame.rect(cx + 15, top - 6, 1.5, 6).fill({ color: DARK });
          frame.ellipse(cx + 16, top - 8, 6, 3).fill({ color: LIGHT });
          frame.ellipse(cx + 17, top - 8, 4, 2).fill({ color: BODY });
        } else if (h < 0.6) {
          // Skylight.
          frame.poly([cx + 6, top, cx + 12, top - 6, cx + 22, top - 6, cx + 28, top]).fill({ color: 0x9fd2e8, alpha: 0.55 });
          frame.poly([cx + 6, top, cx + 12, top - 6, cx + 22, top - 6, cx + 28, top]).stroke({ color: LIGHT, width: 1, alpha: 0.8 });
        }
      }
      // Mast + beacon on the highest bare roof, centred on its run.
      if (!mastDone && run.f === highest) {
        mastDone = true;
        const mx = (x0 + x1) / 2;
        frame.rect(mx - 1, y - 39, 2, 34).fill({ color: BODY });
        frame.rect(mx - 5, y - 27, 10, 1.5).fill({ color: BODY });
        frame.rect(mx - 3, y - 33, 6, 1.5).fill({ color: BODY });
        frame.circle(mx, y - 40, 2.2).fill({ color: 0xff5a4a });
        frame.circle(mx, y - 40, 5).fill({ color: 0xff5a4a, alpha: 0.22 });
      }
    }
  }

  // --- Input: pan via drag, zoom via wheel/pinch, place via click ---
  // Touch support: a single finger drags-to-pan or taps-to-place exactly
  // like a left-click. Two fingers pinch-zoom around their midpoint AND
  // pan via that midpoint, matching the desktop "wheel zooms toward cursor"
  // feel. We track active pointers by id so two-finger gestures don't
  // get confused with rapid tap sequences.
  app.stage.eventMode = "static";
  app.stage.hitArea = app.screen;

  let dragging = false;
  let dragStart = { x: 0, y: 0 };
  /** Where the right button went down — decides click (demolish) vs drag (pan). */
  let rightDownAt: { x: number; y: number } | null = null;
  /** Active drag-to-build stroke (mouse only), or null. */
  let paint: {
    origin: { floor: number; x: number };
    last: { floor: number; x: number };
    axis: "h" | "v" | null;
  } | null = null;
  let camStart = { x: 0, y: 0 };
  let pointerScreen = { x: 0, y: 0 };
  /** Suppresses the trailing pointerup tap-action after a multi-touch gesture. */
  let suppressTapUntilAllUp = false;
  /**
   * Active touch pointers (mouse pointers are ignored here — they go through
   * the normal click path). When ≥2 are active, single-finger drag is paused
   * and pinch-zoom takes over.
   */
  const touches = new Map<number, { x: number; y: number }>();
  let pinchStartDist = 0;
  let pinchStartZoom = 1;
  let pinchStartMid = { x: 0, y: 0 };
  let pinchStartCam = { x: 0, y: 0 };

  function pinchMid() {
    const [a, b] = Array.from(touches.values());
    if (!a || !b) return { x: 0, y: 0 };
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }
  function pinchDist() {
    const [a, b] = Array.from(touches.values());
    if (!a || !b) return 0;
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function onPointerDown(ev: FederatedPointerEvent) {
    // Track touch pointers so we can detect 2-finger pinch.
    if (ev.pointerType === "touch") {
      touches.set(ev.pointerId, { x: ev.global.x, y: ev.global.y });
      if (touches.size === 2) {
        // Second finger landed — start a pinch and cancel any in-flight
        // single-finger pan. The first tap-action is also cancelled because
        // the user's intent is clearly "zoom", not "place a room".
        dragging = false;
        suppressTapUntilAllUp = true;
        pinchStartDist = pinchDist();
        pinchStartZoom = camera.zoom;
        pinchStartMid = pinchMid();
        pinchStartCam = { x: camera.x, y: camera.y };
        return;
      }
      if (touches.size > 2) return; // ignore extra fingers
    }

    // Right button: a *click* demolishes the room under the cursor, a
    // *drag* pans. The demolition therefore waits for the button release —
    // it used to fire on press, so starting a right-drag over the tower to
    // pan the camera tore down whatever room happened to be under the cursor.
    if (ev.button === 2) {
      rightDownAt = { x: ev.global.x, y: ev.global.y };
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
    // Left click / single-finger touch: if in build mode, place; otherwise
    // try selecting a room under the cursor (detail pane). If neither,
    // begin pan. On touch we *defer* the tap-action to pointer-up so a
    // drag-to-pan doesn't accidentally place a room.
    const kind = opts.getSelectedKind();
    if (kind) {
      // Build-mode is sticky on mobile too — but defer to up so a swipe-pan
      // doesn't place. On mouse the original click-to-place is preserved.
      if (ev.pointerType !== "touch") {
        const cell = screenToCell(ev.global.x, ev.global.y);
        if (cell) {
          opts.onPlace(cell.floor, cell.x);
          // Holding the button turns the click into a brush: dragging lays
          // a row (or a column) of the same room. See `paintTo`.
          paint = { origin: cell, last: cell, axis: null };
        }
        return;
      }
    } else if (ev.pointerType !== "touch") {
      const cell = screenToCell(ev.global.x, ev.global.y);
      if (cell) opts.onRoomClick(cell.floor, cell.x);
    }
    dragging = true;
    dragStart = { x: ev.global.x, y: ev.global.y };
    camStart = { x: camera.x, y: camera.y };
  }
  /**
   * Drag-to-build. The first cell the pointer leaves the origin through
   * locks the stroke to that axis, so a slightly wobbly drag still yields a
   * clean row of offices or a straight elevator shaft. Every cell between
   * the last painted one and the pointer is tried in order — a fast mouse
   * move skips pointer events, and without the walk it would leave gaps.
   * Cells where nothing can be built (occupied, too expensive, outside the
   * plot) are skipped silently: only the initial click explains itself.
   */
  function paintTo(cell: { floor: number; x: number }) {
    if (!paint || !opts.canPlaceAt) return;
    if (!paint.axis) {
      if (cell.floor !== paint.origin.floor) paint.axis = "v";
      else if (cell.x !== paint.origin.x) paint.axis = "h";
      else return;
    }
    const horizontal = paint.axis === "h";
    const from = horizontal ? paint.last.x : paint.last.floor;
    const to = horizontal ? cell.x : cell.floor;
    if (from === to) return;
    const step = to > from ? 1 : -1;
    for (let v = from + step; v !== to + step; v += step) {
      // A relocation ends with the first placement — nothing left to paint.
      if (!opts.getSelectedKind()) {
        paint = null;
        return;
      }
      const floor = horizontal ? paint.origin.floor : v;
      const x = horizontal ? v : paint.origin.x;
      if (opts.canPlaceAt(floor, x)) opts.onPlace(floor, x);
    }
    paint.last = horizontal ? { floor: paint.origin.floor, x: to } : { floor: to, x: paint.origin.x };
  }

  function onPointerUp(ev: FederatedPointerEvent) {
    paint = null;
    if (ev.button === 2 && rightDownAt) {
      const moved = Math.hypot(ev.global.x - rightDownAt.x, ev.global.y - rightDownAt.y);
      rightDownAt = null;
      if (moved < 6) {
        const cell = screenToCell(ev.global.x, ev.global.y);
        if (cell && opts.onDemolish(cell.floor, cell.x)) redrawRooms();
      }
    }
    if (ev.pointerType === "touch") {
      const wasTouching = touches.has(ev.pointerId);
      touches.delete(ev.pointerId);
      // Pinch ended (one finger lifted from a 2-finger gesture). Re-anchor
      // the surviving finger as a fresh pan origin so the camera doesn't
      // jump.
      if (touches.size === 1) {
        const [remaining] = Array.from(touches.values());
        if (remaining) {
          dragging = true;
          dragStart = { x: remaining.x, y: remaining.y };
          camStart = { x: camera.x, y: camera.y };
        }
        return;
      }
      // All fingers up: if this was a real tap (no significant drag) and not
      // suppressed by a prior multi-touch, fire the place / select action.
      if (touches.size === 0) {
        const dx = ev.global.x - dragStart.x;
        const dy = ev.global.y - dragStart.y;
        const moved = Math.hypot(dx, dy);
        const wasTap = wasTouching && moved < 8 && !suppressTapUntilAllUp;
        suppressTapUntilAllUp = false;
        dragging = false;
        if (wasTap) {
          const kind = opts.getSelectedKind();
          if (kind) {
            const cell = screenToCell(ev.global.x, ev.global.y);
            if (cell) opts.onPlace(cell.floor, cell.x);
          } else {
            const cell = screenToCell(ev.global.x, ev.global.y);
            if (cell) opts.onRoomClick(cell.floor, cell.x);
          }
        }
        return;
      }
    }
    dragging = false;
  }
  function onPointerMove(ev: FederatedPointerEvent) {
    pointerScreen = { x: ev.global.x, y: ev.global.y };
    if (ev.pointerType === "touch" && touches.has(ev.pointerId)) {
      touches.set(ev.pointerId, { x: ev.global.x, y: ev.global.y });
      // Two-finger pinch: zoom around the midpoint, keeping that point
      // anchored under the fingers (matches the desktop wheel-zoom math).
      if (touches.size === 2 && pinchStartDist > 0) {
        const dist = pinchDist();
        const mid = pinchMid();
        const factor = dist / pinchStartDist;
        const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, pinchStartZoom * factor));
        // Keep the *initial* midpoint stable in world space, then translate
        // by however far the midpoint has drifted (so two-finger drag pans
        // simultaneously).
        const worldMidX = (pinchStartMid.x - pinchStartCam.x) / pinchStartZoom;
        const worldMidY = (pinchStartMid.y - pinchStartCam.y) / pinchStartZoom;
        camera.zoom = nextZoom;
        camera.x = mid.x - worldMidX * camera.zoom;
        camera.y = mid.y - worldMidY * camera.zoom;
        clampCamera();
        applyCamera();
        return;
      }
    }
    if (paint) {
      const cell = screenToCell(ev.global.x, ev.global.y);
      if (cell) paintTo(cell);
    }
    if (dragging) {
      if (Math.hypot(ev.global.x - dragStart.x, ev.global.y - dragStart.y) > 4) releaseAutoFrame();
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
    releaseAutoFrame();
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
    // Metropolis-View toggle. Shift+M activates the panorama; pressing it
    // again or Esc returns to the stashed camera state. Skip if user is
    // typing in an input.
    // Typing in a field or a modal in front of the game: every camera key
    // is inert (the pan/zoom branch below used to run regardless).
    if (isTypingTarget(e) || isModalOpen()) return;
    const inField = false;
    if (!inField && e.shiftKey && (e.key === "M" || e.key === "m")) {
      e.preventDefault();
      toggleMetropolisView();
      return;
    }
    if (!inField && e.key === "Escape" && metropolisActive) {
      e.preventDefault();
      toggleMetropolisView();
      return;
    }
    // While metropolis-view is active, swallow regular pan/zoom — the player
    // is in a "snapshot" mode and shouldn't be able to drift away.
    if (metropolisActive) return;
    // Ctrl/Cmd/Alt combos belong to the browser (Ctrl+S, Ctrl+D …).
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const step = 60;
    // Lower-cased so WASD keeps working with CapsLock on.
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (key === "ArrowLeft" || key === "a") camera.x += step;
    else if (key === "ArrowRight" || key === "d") camera.x -= step;
    else if (key === "ArrowUp" || key === "w") camera.y += step;
    else if (key === "ArrowDown" || key === "s") camera.y -= step;
    else if (e.key === "+" || e.key === "=") camera.zoom = Math.min(MAX_ZOOM, camera.zoom * 1.15);
    else if (e.key === "-") camera.zoom = Math.max(MIN_ZOOM, camera.zoom / 1.15);
    else if (e.key === "0") {
      centerCamera();
      autoFrame = true;
      frameTarget = null;
    } else return;
    if (e.key !== "0") releaseAutoFrame();
    clampCamera();
    applyCamera();
  }
  window.addEventListener("keydown", onKeyDown);

  function toggleMetropolisView() {
    if (!metropolisActive) {
      // Enter: stash camera, set focus to "centered on player tower at the
      // street horizon" so the easing target frames the city. The label pass
      // happens in the ticker; the world's zoom is also lerped there.
      metropolisStashedCamera = { x: camera.x, y: camera.y, zoom: camera.zoom };
      metropolisActive = true;
      metropolisLayer.visible = true;
      // Center the player tower (worldX ≈ 0 is the left edge of cell 0;
      // the typical tower spans ~30 cells, so the center is ~15 cells in).
      // Use a y target near the ground so the panorama reads as a city sweep
      // rather than a sky shot.
      const playerCenterX = CELL_PX * 15;
      focusTarget = { x: playerCenterX, y: -FLOOR_PX * 8 };
      zoomTarget = METROPOLIS_ZOOM;
      opts.onMetropolisChange?.(true);
    } else {
      // Exit: replay the stashed camera. We force the focus target to the
      // stash's effective world-center so the easing transitions back fluidly.
      const stash = metropolisStashedCamera;
      metropolisActive = false;
      metropolisLayer.visible = false;
      if (stash) {
        const w = app.renderer.width;
        const h = app.renderer.height;
        // Derive worldX/Y from the stash and use it as the easing target.
        // We invert the focusTarget formula so the stash position is exactly
        // recoverable: focusTarget = ((w/2 - cam.x)/zoom, (h*0.55 - cam.y)/zoom).
        const stashWorldX = (w / 2 - stash.x) / Math.max(0.001, stash.zoom);
        const stashWorldY = (h * 0.55 - stash.y) / Math.max(0.001, stash.zoom);
        focusTarget = { x: stashWorldX, y: stashWorldY };
        zoomTarget = stash.zoom;
      }
      opts.onMetropolisChange?.(false);
    }
  }

  // --- Ghost preview (build mode) ---
  function redrawGhost() {
    ghost.clear();
    reasonLabel.visible = false;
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
    // Legalitäts-Check: requiresUnderground/forbidsUnderground sind jetzt
    // explizit am Spec. Treppe + Aufzug dürfen überall.
    const undergroundOk = cell.floor < 0
      ? !spec.forbidsUnderground
      : !spec.requiresUnderground;
    const ok = undergroundOk && (opts.canPlaceAt ? opts.canPlaceAt(cell.floor, cell.x) : true);
    const color = ok ? 0xf5c451 : 0xe8615a;
    drawPlotLimits();
    ghost.rect(x, y, w, h).fill({ color, alpha: ok ? 0.12 : 0.2 });
    ghost.rect(x, y, w, h).stroke({ color, alpha: 0.85, width: 2 });
    // A red ghost says why, right where the player is looking — a dark pill
    // above it, held at screen size whatever the zoom.
    const reason = ok ? null : (opts.placementReason?.(cell.floor, cell.x) ?? null);
    if (reason) {
      if (reasonText.text !== reason) reasonText.text = reason;
      const inv = 1 / camera.zoom;
      reasonLabel.scale.set(inv);
      reasonLabel.x = x + w / 2;
      reasonLabel.y = y - 14 * inv;
      const tw = reasonText.width + 16;
      reasonBg.clear();
      reasonBg.roundRect(-tw / 2, -11, tw, 22, 11).fill({ color: 0x0a0e1c, alpha: 0.92 });
      reasonBg.roundRect(-tw / 2, -11, tw, 22, 11).stroke({ color: 0xe8615a, alpha: 0.8, width: 1 });
      reasonLabel.visible = true;
    }
    if (ok) drawSynergyPreview(kind, cell.floor, cell.x, x, y, w, h);
  }

  /**
   * Scenario plot boundary — shades everything outside the buildable plot
   * and draws its edge, so a "nur 8 Zellen breit" rule is something the
   * player sees instead of discovering by red ghosts.
   */
  function drawPlotLimits() {
    const lim = opts.getPlotLimits?.();
    if (!lim) return;
    const FAR = 4000;
    // Dark enough to read as "not yours" at a glance, on any sky.
    const shade = { color: 0x0a0c18, alpha: 0.34 };
    const edge = { color: 0xe8615a, alpha: 0.7, width: 2 };
    // Side edges span only the band that is buildable at all — from the
    // deepest basement up — and are dashed, so they read as a surveyor's
    // marking instead of a line glitching across the whole screen.
    const bottom = lim.noUnderground ? 0 : 4 * FLOOR_PX;
    const top = lim.maxFloor !== undefined ? -(lim.maxFloor + 1) * FLOOR_PX : -FAR;
    const dashed = (px: number) => {
      for (let y = bottom; y > top; y -= 18) {
        ghost.moveTo(px, y).lineTo(px, Math.max(top, y - 10));
      }
      ghost.stroke(edge);
    };
    if (lim.minX !== undefined) {
      const px = lim.minX * CELL_PX;
      ghost.rect(px - FAR, top, FAR, bottom - top).fill(shade);
      dashed(px);
    }
    if (lim.maxX !== undefined) {
      const px = lim.maxX * CELL_PX;
      ghost.rect(px, top, FAR, bottom - top).fill(shade);
      dashed(px);
    }
    if (lim.maxFloor !== undefined) {
      const py = -(lim.maxFloor + 1) * FLOOR_PX;
      ghost.rect(-FAR, py - FAR, FAR * 2, FAR).fill(shade);
      ghost.moveTo(-FAR, py).lineTo(FAR, py).stroke(edge);
    }
    if (lim.noUnderground) {
      ghost.rect(-FAR, 0, FAR * 2, FAR).fill(shade);
      ghost.moveTo(-FAR, 0).lineTo(FAR, 0).stroke(edge);
    }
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
  let lastSeason: Season | null = null;
  let focusTarget: { x: number; y: number } | null = null;
  /** Briefly ring the selected room if the pan was skipped because it was in view. */
  let pulseMarker: { x: number; y: number; expires: number } | null = null;

  // --- Metropolis-View ---
  // Temporary "panorama" camera mode (Shift+M) — zooms out to ~0.3 and pans
  // to frame the player tower + all rivals, with floating labels above each.
  // Stores the camera state at activation so we can return to it on exit.
  // The cinematic ease uses the same focusTarget mechanism the rest of the
  // scene already trusts; we just additionally lerp the zoom toward
  // METROPOLIS_ZOOM (no need for a separate animation system).
  let metropolisActive = false;
  let metropolisStashedCamera: { x: number; y: number; zoom: number } | null = null;
  /**
   * Optional zoom to ease toward, alongside `focusTarget`. Set when entering
   * or leaving metropolis-view; cleared when within ~1% of the target.
   */
  let zoomTarget: number | null = null;
  /** Target zoom while metropolis-view is active (0..1, lower = wider). */
  const METROPOLIS_ZOOM = 0.3;
  // MiniStackMap throttle book-keeping. We don't want to fire reactivity 60x/s.
  let lastCameraReport = -1000;
  let lastReportedMinFloor = Number.NaN;
  let lastReportedMaxFloor = Number.NaN;
  // Elevator-stress book-keeping (per shaft chain id):
  //  - `stressOverloadSinceTick`: sim-minute when the shaft first crossed
  //    the alert threshold and started accumulating sustained-overload
  //    time. Cleared once the queue drains below the *clear* threshold
  //    (hysteresis).
  //  - `stressLastFireTick`: sim-minute of the most recent snapshot that
  //    actually emitted an alert for this shaft. Anchors the rearm
  //    cooldown so a flickering 7↔8 queue can't immediately re-fire a
  //    toast every minute.
  // Tunables (sim-minutes):
  //  - ARM_DURATION: must stay ≥ ALERT_THRESHOLD this long before firing
  //  - ALERT_THRESHOLD: queue size that arms the alert
  //  - ALARM_THRESHOLD: queue size that bumps the toast to "alarm" tone
  //  - CLEAR_THRESHOLD: queue must drop below this to disarm (hysteresis)
  //  - REFIRE_COOLDOWN: after disarming, this long with no fire required
  //    before we'll re-arm (so a brief lull doesn't immediately re-toast)
  const stressOverloadSinceTick = new Map<string, number>();
  const stressLastFireTick = new Map<string, number>();
  const ALERT_ARM_DURATION = 8;
  // Thresholds tuned against the 2026-04-29 base-capacity buff (8 → 10
  // riders) — the cab now clears 10 waiters in one round trip, so a
  // queue of 9 isn't urgent. Scaled up from 8/14/6 so a single-cab
  // shaft only alerts when it's genuinely behind.
  const ALERT_THRESHOLD = 10;
  const ALARM_THRESHOLD = 18;
  const ALERT_CLEAR_THRESHOLD = 7;
  const ALERT_REFIRE_COOLDOWN = 12;
  // Cached fingerprint of the last congestion snapshot. The redraw fires
  // every frame; we only call back into Vue when the snapshot actually
  // *changes* so the toast layer doesn't churn on each tick.
  let lastCongestionFingerprint = "";
  // Same idea for the per-shaft live queue: only push to the Pinia store
  // when the per-shaft counts changed, otherwise commute stats would
  // re-compute every frame for no observable change.
  let lastShaftLoadFingerprint = "";
  // Same idea for the per-room live population (powers RoomDetail's
  // "Belegung"): only push when at least one room's count changed.
  let lastRoomPopulationFingerprint = "";

  // --- Per-frame redraw caches ---
  // Mood overlay only depends on persons + rooms + toggle. Cache and only
  // redraw when one of those changed — saves N×2 fills/strokes per frame
  // when the heatmap toggle is on.
  let moodCacheKey = "";
  let vacancyCacheKey = "";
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

  /** Hour of day (fractional) the sky was last painted for. */
  let skyHour = 12;
  function retintForDay(phase: number, season: Season = "autumn") {
    // Phase 0 = night (what we built), 1 = day. Tint stage by drawing over sky
    // with a day-blue overlay at alpha = phase.
    // We overlay on the sky graphics directly — redraw a translucent layer.
    // For perf, only redraw when phase or season crossed a threshold.
    sky.clear();
    const palette = SEASON_SKY[season];
    // Night sky baseline
    const bands = 160;
    for (let i = 0; i < bands; i++) {
      const t = i / (bands - 1);
      const e = Math.pow(t, 0.8);
      // Night colors per season (top → horizon).
      let rr = lerp(palette.nightTop[0], palette.nightHorizon[0], e);
      let gg = lerp(palette.nightTop[1], palette.nightHorizon[1], e);
      let bb = lerp(palette.nightTop[2], palette.nightHorizon[2], e);
      // Day colors per season (top → horizon).
      const dR = lerp(palette.dayTop[0], palette.dayHorizon[0], e);
      const dG = lerp(palette.dayTop[1], palette.dayHorizon[1], e);
      const dB = lerp(palette.dayTop[2], palette.dayHorizon[2], e);
      rr = lerp(rr, dR, phase);
      gg = lerp(gg, dG, phase);
      bb = lerp(bb, dB, phase);
      // Golden hour. A straight night↔day blend passes through a muddy
      // grey-mauve at twilight; instead the season's glow floods the lower
      // sky and a rose band sits above it, both peaking mid-transition.
      const dusk = 4 * phase * (1 - phase);
      if (dusk > 0.02) {
        const low = Math.pow(e, 1.7) * 0.8 * dusk;
        const mid = Math.sin(Math.min(1, e * 1.15) * Math.PI) * 0.2 * dusk;
        rr = lerp(lerp(rr, 0xd8, mid), (palette.glow >> 16) & 255, low);
        gg = lerp(lerp(gg, 0x7c, mid), (palette.glow >> 8) & 255, low);
        bb = lerp(lerp(bb, 0x9a, mid), palette.glow & 255, low);
      }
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
      const moonAlpha = Math.max(0, 1 - phase * 1.2);
      // The moon sinks toward the horizon as it fades, and picks up the
      // season's dusk glow so it never reads as a flat grey disc at twilight.
      const moonY = horizonScreenY * (0.22 + 0.2 * (1 - moonAlpha));
      drawMoon(sky, moonX, moonY, moonR, moonAlpha, palette.glow, 0.45 * (1 - moonAlpha));
    }
    if (phase > 0.15) {
      // Sun on opposite side of screen
      // The sun crosses the sky: rising left, setting toward the right of
      // the play area (the build rail covers the far right).
      const dayFrac = Math.max(0, Math.min(1, (skyHour - 6) / 13));
      const sunX = vw * (0.14 + 0.5 * dayFrac);
      const sunAlpha = Math.min(1, (phase - 0.15) / 0.3);
      // Height + warmth follow the day phase: a low orange sun at dawn/dusk
      // climbing to a white-gold disc at full day.
      const climb = Math.max(0, Math.min(1, (phase - 0.15) / 0.7));
      const eased = climb * climb * (3 - 2 * climb);
      const sunY = horizonScreenY * (0.74 - 0.44 * eased);
      drawSun(sky, sunX, sunY, moonR * 1.35, sunAlpha, 1 - eased);
    }

    // Warm horizon glow — stronger at dawn/dusk; season-tinted.
    const duskBoost = 4 * phase * (1 - phase);
    for (let i = 0; i < 24; i++) {
      const t = i / 23;
      sky
        .rect(0, horizonScreenY - 40 * t, vw, 3)
        .fill({ color: palette.glow, alpha: (0.04 + 0.08 * duskBoost) * (1 - t) });
    }
  }

  // Dim distant skylines by day-phase too (via container alpha). Each tier
  // has its own falloff so the depth ordering stays readable: far is the most
  // washed-out (atmospheric perspective), near is the most opaque.
  function setSkylineMood(phase: number, season: Season = "autumn") {
    // Atmospheric haze deepens at dusk/dawn; thinner at high noon.
    const duskBoost = 4 * phase * (1 - phase); // 0..1 peaks at phase=0.5
    // Atmospheric perspective: by day the far layer is nearly the colour of
    // the horizon sky and each nearer layer gains contrast; at night all
    // three sink to navy. Dusk bleeds the season's glow into the far layers.
    const palette = SEASON_SKY[season];
    const horizonDay =
      (palette.dayHorizon[0] << 16) | (palette.dayHorizon[1] << 8) | palette.dayHorizon[2];
    const tintFor = (night: number, day: number, hazeMix: number, glowMix: number) =>
      mixColor(
        mixColor(night, mixColor(day, horizonDay, hazeMix), phase),
        palette.glow,
        glowMix * duskBoost,
      );
    farBuildings.tint = tintFor(0x1a2444, 0x8fa6c8, 0.55, 0.3);
    midBuildings.tint = tintFor(0x0e1636, 0x6c84ad, 0.3, 0.2);
    nearBuildings.tint = tintFor(0x07102a, 0x4d6590, 0.12, 0.1);
    // The earth is painted in daylight colours and cooled down at night.
    groundWorld.tint = mixColor(0x7c86b4, 0xffffff, phase);
    // Night reaches indoors too: room art cools and dims a little after
    // dark (lamps and lit windows are drawn on top by the lit-state pass).
    const roomTint = mixColor(0xb4bade, 0xffffff, Math.min(1, phase * 1.4));
    roomSprites.tint = roomTint;
    rooms.tint = roomTint;
    // Rivals step back until the player's own tower has some presence.
    rivalsLayer.container.alpha = opts.getStars() < 2 ? 0.55 : 1;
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
   * Stress aura around overloaded elevator shafts. The thresholds are tuned
   * to read at the edge of the player's peripheral vision — a soft amber halo
   * for "watch this", an angry red halo + pulsing ring for "you have a real
   * bottleneck". Drawn into a dedicated Graphics that lives in world-space
   * behind tenant sprites so the queued gold-dots stay readable on top.
   */
  function redrawElevatorStress() {
    elevatorStress.clear();
    if (!personSim) return;
    const pressures = personSim.getShaftPressure();
    const tick = opts.getClockTick();
    /** Snapshot fed to the host once per frame so the sticky-toast layer
     *  can upsert one alert per congested shaft (and clear ones that have
     *  cooled down) instead of pushing a fresh toast every 30 sim-min. */
    const congestionAlerts: Array<{
      shaftX: number;
      waiting: number;
      floorLabel: string;
      severity: "warn" | "alarm";
    }> = [];
    for (const sp of pressures) {
      // Stress aura tiers scale with the number of cabs serving the chain
      // — a Doppelschacht has roughly 2× throughput, so it shouldn't
      // glow red at the same waiter count a single-cab shaft does.
      const auraCabScale = Math.max(1, sp.cabCount);
      const auraStart = 5 * auraCabScale;
      const auraRed = 10 * auraCabScale;
      const auraAlarm = 18 * auraCabScale;
      if (sp.waiting < auraStart) {
        // Clear sustained-overload tracking so we re-arm after the rush dies.
        stressOverloadSinceTick.delete(sp.id);
        continue;
      }
      const cx = sp.shaftX * CELL_PX + CELL_PX / 2;
      const lowY = -sp.lowFloor * FLOOR_PX;
      const highY = -(sp.highFloor + 1) * FLOOR_PX;
      const top = Math.min(lowY, highY);
      const height = Math.abs(lowY - highY);
      // Color + intensity ramp: amber early, red middle, alarm-red worst.
      let color = 0xffae5a;
      let baseAlpha = 0.14;
      if (sp.waiting >= auraAlarm) { color = 0xff5050; baseAlpha = 0.26; }
      else if (sp.waiting >= auraRed) { color = 0xff7a3a; baseAlpha = 0.2; }
      const pulse = sp.waiting >= auraRed
        ? 0.5 + 0.5 * Math.sin(elapsed * 0.0048)
        : 0.7 + 0.3 * Math.sin(elapsed * 0.003);
      const alpha = baseAlpha * pulse;
      // Fat soft halo (rounded rect spanning the shaft's vertical run).
      // Kept tight to the shaft so the warning does not wash over the rooms beside it.
      const padX = 5;
      elevatorStress
        .roundRect(cx - CELL_PX / 2 - padX, top - 6, CELL_PX + 2 * padX, height + 12, 8)
        .fill({ color, alpha: alpha * 0.5 });
      elevatorStress
        .roundRect(cx - CELL_PX / 2 - padX / 2, top - 3, CELL_PX + padX, height + 6, 6)
        .fill({ color, alpha: alpha * 0.7 });
      // Pulsing edge ring once the shaft hits the red tier.
      if (sp.waiting >= auraRed) {
        elevatorStress
          .roundRect(cx - CELL_PX / 2 - 3, top, CELL_PX + 6, height, 4)
          .stroke({ color, alpha: Math.min(0.95, alpha * 1.6), width: 1.5 });
      }
      // Sweat-drop icons over the most-loaded floor at the alarm tier.
      if (sp.waiting >= auraAlarm) {
        let worstFloor = sp.lowFloor;
        let worstCount = 0;
        for (const [f, c] of sp.byFloor) {
          if (c > worstCount) { worstCount = c; worstFloor = f; }
        }
        const dropY = -worstFloor * FLOOR_PX - FLOOR_PX - 4;
        const wob = Math.sin(elapsed * 0.006) * 1.5;
        for (let i = 0; i < 3; i++) {
          const dx = (i - 1) * 4;
          elevatorStress
            .ellipse(cx + dx + wob * (i % 2 ? -1 : 1), dropY - i, 1.6, 2.4)
            .fill({ color: 0xc6e8ff, alpha: 0.85 });
        }
      }
      // Sustained-overload tracking with hysteresis + refire cooldown.
      // Thresholds scale with cab count (Doppelschacht-Schächte tolerate
      // proportionally more before alerting):
      //  - Need >= ALERT_THRESHOLD × cabs for ARM_DURATION (8 sim-min)
      //    before a toast fires.
      //  - Queue oscillating in the hysteresis band keeps
      //    `stressOverloadSinceTick` set (we only delete below
      //    CLEAR_THRESHOLD × cabs).
      //  - After the queue clears, REFIRE_COOLDOWN (12 sim-min) of quiet
      //    is required before a fresh spike can re-arm.
      //  - The `waiting` count fed into the snapshot is rounded down to
      //    the nearest 2 so small fluctuations don't churn the toast
      //    text every minute (sticky toasts dedup by key, but message
      //    updates would still flicker).
      // Scale thresholds with the number of cabs on this chain — a Doppel-
      // schacht handles roughly twice the throughput, so the same waiter
      // count is half as urgent. Without this, every multi-cab shaft would
      // still fire warnings at exactly 8 even though the player just paid
      // 8 TP for the upgrade specifically to suppress them.
      const cabScale = Math.max(1, sp.cabCount);
      const scaledAlert = ALERT_THRESHOLD * cabScale;
      const scaledAlarm = ALARM_THRESHOLD * cabScale;
      const scaledClear = ALERT_CLEAR_THRESHOLD * cabScale;
      if (sp.waiting >= scaledAlert) {
        if (!stressOverloadSinceTick.has(sp.id)) {
          // Block re-arming until the post-clear cooldown has elapsed.
          const lastFire = stressLastFireTick.get(sp.id) ?? -Infinity;
          if (tick - lastFire >= ALERT_REFIRE_COOLDOWN) {
            stressOverloadSinceTick.set(sp.id, tick);
          }
        }
        const since = stressOverloadSinceTick.get(sp.id);
        if (since !== undefined && tick - since >= ALERT_ARM_DURATION) {
          const floorLabel = sp.byFloor.size === 1
            ? `Etage ${[...sp.byFloor.keys()][0]! + 1}`
            : "auf mehreren Etagen";
          // Coarsen waiting count so 9 vs 10 vs 11 doesn't churn the toast.
          const coarse = Math.max(scaledAlert, Math.floor(sp.waiting / 2) * 2);
          congestionAlerts.push({
            shaftX: sp.shaftX,
            waiting: coarse,
            floorLabel,
            severity: sp.waiting >= scaledAlarm ? "alarm" : "warn",
          });
          stressLastFireTick.set(sp.id, tick);
        }
      } else if (sp.waiting < scaledClear) {
        stressOverloadSinceTick.delete(sp.id);
      }
      // else: in the hysteresis band [CLEAR_THRESHOLD, ALERT_THRESHOLD).
      // Keep tracking state as-is — neither arm fresh nor disarm.
    }
    // Snapshot the host once per *change*: same alert content frame-after-
    // frame is suppressed via fingerprint. Empty array still gets through
    // when going from "alerts" to "all clear" so the host clears its
    // sticky toasts.
    const fingerprint = congestionAlerts
      .map((a) => `${a.shaftX}:${a.waiting}:${a.severity}:${a.floorLabel}`)
      .sort()
      .join("|");
    if (fingerprint !== lastCongestionFingerprint) {
      lastCongestionFingerprint = fingerprint;
      opts.onCongestionSnapshot?.(congestionAlerts);
    }
    // Per-shaft queue depth → Pendelzeit. We aggregate ShaftPressure by
    // shaftX (multiple chains in one column would otherwise show as
    // separate entries) and only push the map when the totals shift.
    const queueByShaft = new Map<number, number>();
    for (const sp of pressures) {
      if (sp.waiting <= 0) continue;
      queueByShaft.set(sp.shaftX, (queueByShaft.get(sp.shaftX) ?? 0) + sp.waiting);
    }
    const loadFingerprint = [...queueByShaft.entries()]
      .map(([k, v]) => `${k}:${v}`)
      .sort()
      .join("|");
    if (loadFingerprint !== lastShaftLoadFingerprint) {
      lastShaftLoadFingerprint = loadFingerprint;
      opts.onShaftLoadSnapshot?.(queueByShaft);
    }
    // Per-room live population → RoomDetail "Belegung" + tower headcount
    // → PulseBar "Köpfe". Same fingerprint pattern: only push when at
    // least one room's count or the headcount changed.
    const populationByRoom = personSim.getRoomPopulation();
    const headcount = personSim.getTowerHeadcount();
    const popFingerprint = [...populationByRoom.entries()]
      .map(([k, v]) => `${k}:${v}`)
      .sort()
      .join("|") + `#${headcount}`;
    if (popFingerprint !== lastRoomPopulationFingerprint) {
      lastRoomPopulationFingerprint = popFingerprint;
      opts.onRoomPopulationSnapshot?.(populationByRoom, headcount);
    }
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
   * Vacancy badges — small colored circles in the top-right of each room
   * that has open positions. Three states with distinct colors so the
   * player can scan the whole tower at a glance:
   *   • blue  → residence in cooldown after a move-out
   *   • green → residence with open slots (waiting for a tenant)
   *   • amber → workplace with open slots (hiring)
   *
   * Cached by a key that bundles persons-count, rooms-count, current tick
   * (cooldowns expire per tick) and the cooldown-room ids — so the redraw
   * only fires when something actually changed. The badge layer's overall
   * alpha is then animated each frame for a soft pulse.
   */
  function redrawVacancyOverlay() {
    const cooldowns = opts.state.vacatedRoomCooldowns ?? {};
    const cooldownIds = Object.keys(cooldowns).sort().join(",");
    const persons = opts.state.persons ?? [];
    const key = `${persons.length}|${opts.state.rooms.length}|${cooldownIds}|${opts.state.tick}`;
    if (key !== vacancyCacheKey) {
      vacancyCacheKey = key;
      vacancyOverlay.clear();
      for (const r of opts.state.rooms) {
        const v = roomVacancy(r, opts.state);
        if (v.kind === "none") continue;
        let color: number;
        if (v.kind === "residence" && v.cooldownTicksLeft > 0) {
          color = 0x6a8aff; // sleep-blue: empty after move-out
        } else if (v.kind === "residence" && v.open > 0) {
          color = 0x9de6a8; // green: waiting for tenant
        } else if (v.kind === "workplace" && v.open > 0) {
          color = 0xff9d6a; // amber: hiring
        } else {
          continue;
        }
        const spec = ROOM_SPECS[r.kind];
        // Top-right corner of the room — positioned just inside so it
        // overlaps the room's stroke for legibility against any backdrop.
        const cx = (r.x + spec.width) * CELL_PX - 9;
        const cy = -(r.floor + spec.height) * FLOOR_PX + 8;
        // Soft outer glow
        vacancyOverlay.circle(cx, cy, 7).fill({ color, alpha: 0.20 });
        // Dark base for contrast against any room interior
        vacancyOverlay.circle(cx, cy, 4.5).fill({ color: 0x0a0e18, alpha: 0.85 });
        // Colored stroke ring
        vacancyOverlay.circle(cx, cy, 4.5).stroke({ color, width: 1.2, alpha: 0.95 });
        // Inner colored dot
        vacancyOverlay.circle(cx, cy, 1.8).fill({ color, alpha: 1 });
      }
    }
    // Soft per-frame pulse so the eye notices new vacancies. Workplaces
    // (amber) need the most attention; residences pulse softly.
    vacancyOverlay.alpha = 0.78 + 0.22 * Math.sin(elapsed * 0.0034);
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
    const deltaMs = app.ticker.deltaMS;
    elapsed += deltaMs;
    if (frameTarget && elapsed >= frameDue && !paint) {
      const k = Math.min(1, deltaMs / 160);
      camera.x += (frameTarget.x - camera.x) * k;
      camera.y += (frameTarget.y - camera.y) * k;
      camera.zoom += (frameTarget.zoom - camera.zoom) * k;
      if (
        Math.abs(frameTarget.x - camera.x) < 0.5 &&
        Math.abs(frameTarget.y - camera.y) < 0.5 &&
        Math.abs(frameTarget.zoom - camera.zoom) < 0.002
      ) {
        camera.x = frameTarget.x;
        camera.y = frameTarget.y;
        camera.zoom = frameTarget.zoom;
        frameTarget = null;
      }
      applyCamera();
    }
    redrawGhost();
    // PersonSim writes both the cab visuals and the avatars in one step.
    redrawTenantDots();
    // Must run AFTER redrawTenantDots so we read the latest queue snapshot.
    redrawElevatorStress();
    // Cosmetic ambient life — sidewalk pedestrians + a sparse car flow.
    // Both ambient and seasonal weather honor the sim pause: cars and
    // snowflakes freeze when speed=0, so the player gets a clear visual
    // signal that "the world is on hold". Headlights / day-night tinting
    // still react to dayPhase because dayPhase is sim-tick-derived (also
    // frozen during pause).
    const isPaused = opts.getIsPaused?.() === true;
    {
      const w = app.renderer.width;
      const minX = (0 - camera.x) / camera.zoom;
      const maxX = (w - camera.x) / camera.zoom;
      streetLife.update({
        deltaMs,
        elapsed,
        viewMinX: minX,
        viewMaxX: maxX,
        dayPhase: lastDayPhase < 0 ? 0 : lastDayPhase,
        paused: isPaused,
      });
    }
    {
      const season = getSeason(opts.getClockTick());
      seasonParticles.setSeason(season);
      seasonParticles.update({
        deltaMs,
        viewportW: app.renderer.width,
        viewportH: app.renderer.height,
        paused: isPaused,
      });
      // Sky-ambience: planes + UFOs + shooting stars + twilight birds +
      // balloons + drones + winter aurora. Same pause/season inputs. Pass
      // camera deltas so the layer can apply per-tier parallax (otherwise
      // ambient effects would slide against the city skylines on pan/zoom).
      skyClouds.update({
        deltaMs,
        viewportW: app.renderer.width,
        horizonY: horizonScreenY,
        dayPhase: lastDayPhase < 0 ? 0 : lastDayPhase,
        glow: SEASON_SKY[season].glow,
        paused: isPaused,
        cameraDx: camera.x - initialCameraX,
      });
      skyAmbience.update({
        deltaMs,
        elapsed,
        viewportW: app.renderer.width,
        viewportH: app.renderer.height,
        horizonY: horizonScreenY,
        dayPhase: lastDayPhase < 0 ? 0 : lastDayPhase,
        season,
        paused: isPaused,
        cameraDx: camera.x - initialCameraX,
        cameraDy: camera.y - horizonScreenY,
      });
    }
    redrawEventOverlay();
    redrawMoodOverlay();
    redrawVacancyOverlay();
    redrawFire();
    redrawWeather();
    // Fireworks: cheap when no show is running.
    fireworks.update(deltaMs);

    // Star-tier facade FX — marquee, banners, vibe-specific crown.
    // Cheap when disabled or below 2★; full pass scales linearly with
    // star tier (a 5★ Eco crown is ~80 graphics ops per frame).
    {
      const visuals = opts.getVisualOptions();
      const vibe = computeVibe(opts.state.rooms).vibe;
      facadeFx.update({
        rooms: opts.state.rooms,
        vibe,
        stars: opts.getStars(),
        dayPhase: lastDayPhase < 0 ? 0 : lastDayPhase,
        elapsed,
        enabled: visuals.facadeFx,
      });
    }

    // Skyline rivals: derive deterministically from seed + tick + stars and
    // render into the parallax mid-layer. Cheap recompute; full re-render of
    // their silhouettes runs only when something changed.
    const visuals = opts.getVisualOptions();
    let metropolisRivals: RivalTower[] = [];
    if (visuals.rivals) {
      const rivals = getRivals(opts.state.seed, opts.getClockTick(), opts.getStars());
      rivalsLayer.container.visible = true;
      rivalsLayer.update({
        rivals,
        cameraX: camera.x,
        cameraYDelta: camera.y - horizonScreenY,
        elapsed,
        dayPhase: lastDayPhase < 0 ? 0 : lastDayPhase,
        horizonScreenY,
        viewportW: app.renderer.width,
        parallaxFactor: 0.18,
        showLabels: visuals.rivalLabels,
      });
      opts.onRivalsUpdate?.(rivals);
      metropolisRivals = rivals;
    } else {
      rivalsLayer.container.visible = false;
    }

    // Metropolis-View labels — small overlays above each tower in the
    // panorama. Recomputed every frame because the camera is still easing,
    // but it's cheap (≤ 5 anchors). Placement formulas mirror the rivals
    // layer and the world-to-screen transform exactly so the labels stay
    // glued to their towers throughout the zoom-out.
    if (metropolisActive) {
      const w = app.renderer.width;
      // --- Frame ---
      // Soft inner border tints the screen edges so the panorama reads as a
      // distinct "snapshot" mode without obscuring the city.
      metropolisFrame.clear();
      const h = app.renderer.height;
      metropolisFrame.rect(0, 0, w, h).stroke({ color: 0xf5c451, width: 2, alpha: 0.45 });
      metropolisFrame.rect(0, 0, w, 4).fill({ color: 0xf5c451, alpha: 0.15 });
      metropolisFrame.rect(0, h - 4, w, 4).fill({ color: 0xf5c451, alpha: 0.15 });
      metropolisHint.x = w / 2;
      metropolisHint.y = 18;
      metropolisHint.visible = true;

      // --- Player tower label ---
      // The world's anchor for the tower is roughly cell-15 horizontally;
      // we compute the screen position via the same camera transform applied
      // to the world container.
      const playerWorldX = CELL_PX * 15;
      const playerScreenX = playerWorldX * camera.zoom + camera.x;
      // Vertical anchor: float just above the player tower's roof. Tower
      // height = highest occupied floor + 1 (use rooms list).
      let topFloor = 0;
      for (const r of opts.state.rooms) {
        if (r.floor + 1 > topFloor) topFloor = r.floor + 1;
      }
      const playerTopWorldY = -(topFloor + 1) * FLOOR_PX;
      const playerScreenY = playerTopWorldY * camera.zoom + camera.y;
      const playerLabel = ensureMetropolisLabel(0);
      playerLabel.name.text = "Dein Turm";
      playerLabel.sub.text = "★".repeat(opts.getStars());
      playerLabel.name.x = playerScreenX;
      playerLabel.name.y = playerScreenY - 18;
      playerLabel.sub.x = playerScreenX;
      playerLabel.sub.y = playerScreenY - 4;
      playerLabel.name.visible = true;
      playerLabel.sub.visible = true;

      // --- Rival labels ---
      // Mirror the placement math from `createRivalsLayer.update()` so the
      // label sits dead center above each silhouette.
      const RIVAL_FLOOR_PX = 8;
      for (let i = 0; i < metropolisRivals.length; i++) {
        const rival = metropolisRivals[i]!;
        const baseY = horizonScreenY + 36 + (camera.y - horizonScreenY) * 0.97;
        const towerH = rival.floors * RIVAL_FLOOR_PX;
        const anchorPx = rival.anchorX * w;
        const x = anchorPx + ((camera.x * 0.18) % w) - w * 0.5 + rival.width / 2;
        const y = baseY - towerH - (rival.growth > 0.78 ? 36 : rival.growth > 0.55 ? 26 : 12);
        const label = ensureMetropolisLabel(i + 1);
        const stars = rival.growth >= 0.85 ? 5
          : rival.growth >= 0.65 ? 4
          : rival.growth >= 0.40 ? 3
          : rival.growth >= 0.18 ? 2
          : 1;
        label.name.text = rival.name;
        label.sub.text = "★".repeat(stars);
        label.name.x = x;
        label.name.y = y - 12;
        label.sub.x = x;
        label.sub.y = y + 2;
        label.name.visible = true;
        label.sub.visible = true;
      }
      // Hide unused pool entries (e.g. when rivals visual-toggle is off mid-view).
      for (let i = metropolisRivals.length + 1; i < metropolisLabelPool.length; i++) {
        const entry = metropolisLabelPool[i];
        if (!entry) continue;
        entry.name.visible = false;
        entry.sub.visible = false;
      }
    }

    // Ephemeral pulse ring on its own layer — cleared every frame so the
    // animated stroke doesn't accumulate. (The previous shared `roomsOverlay`
    // is now cached/dirty-tracked and only repainted on flag changes, so
    // drawing the pulse there left a permanent halo.)
    pulseRingGfx.clear();
    if (pulseMarker) {
      if (elapsed > pulseMarker.expires) {
        pulseMarker = null;
      } else {
        const lifeLeft = pulseMarker.expires - elapsed;
        const t = 1 - lifeLeft / 900;
        const r = 30 + t * 60;
        const alpha = (1 - t) * 0.7;
        pulseRingGfx
          .circle(pulseMarker.x, pulseMarker.y, r)
          .stroke({ color: 0xf5c451, width: 2, alpha });
      }
    }

    // Smoothly ease camera toward focusTarget if set. When `zoomTarget` is
    // also set (metropolis-view), ease it on the same curve so position and
    // scale arrive together rather than racing.
    if (focusTarget || zoomTarget !== null) {
      releaseAutoFrame();
      const w = app.renderer.width;
      const h = app.renderer.height;
      if (zoomTarget !== null) {
        const dz = zoomTarget - camera.zoom;
        camera.zoom += dz * 0.08;
        if (Math.abs(dz) < 0.005) {
          camera.zoom = zoomTarget;
          zoomTarget = null;
        }
      }
      if (focusTarget) {
        const desiredX = w / 2 - focusTarget.x * camera.zoom;
        const desiredY = h * 0.55 - focusTarget.y * camera.zoom;
        const dx = desiredX - camera.x;
        const dy = desiredY - camera.y;
        camera.x += dx * 0.08;
        camera.y += dy * 0.08;
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && zoomTarget === null) focusTarget = null;
      }
      clampCamera();
      applyCamera();
    }

    // Parallax skyline — sign was previously inverted; the far layer should
    // drift in the SAME direction as the player tower, just slower, so the
    // depth reads correctly when panning. Three tiers: far ↦ slowest (most
    // distant), near ↦ fastest (closest).
    //
    // Vertical anchoring: the skylines are drawn relative to `horizonScreenY`
    // (= initial camera.y), so by default they sit at "screen-fixed" horizon.
    // To make their ground line track the player tower's ground (so the
    // background never appears to "hang in the air" when panning), we offset
    // their y by the camera-y delta multiplied by a per-layer factor.
    // factor=1.0 ↦ moves perfectly with the world; smaller ↦ feels more
    // distant. We bias each layer slightly LESS than 1.0 so distant skylines
    // still feel further away than the player tower while never exposing
    // empty void below them.
    skylineFar.x = (camera.x * 0.08) % 800 - 200;
    skylineMid.x = (camera.x * 0.18) % 800 - 300;
    skylineNear.x = (camera.x * 0.32) % 800 - 400;
    const cameraYDelta = camera.y - horizonScreenY;
    skylineFar.y = cameraYDelta * 0.92;
    skylineMid.y = cameraYDelta * 0.96;
    skylineNear.y = cameraYDelta * 0.99;
    atmosphericHaze.y = cameraYDelta * 0.92;
    atmosphericHaze2.y = cameraYDelta * 0.96;

    // Day/night retint — recompute only on meaningful phase shifts. The
    // threshold was 0.015 (≈ 67 redraws per sim-day, 300 rooms each → ~20k
    // graphics ops per day). 0.06 cuts that ~4× while still feeling smooth
    // because the sky/sun motion is also gradient-interpolated.
    const phase = dayPhase(opts.getClockTick());
    const currentSeason = getSeason(opts.getClockTick());
    const seasonChanged = currentSeason !== lastSeason;
    // The sun's position follows the hour, so the sky alone is repainted
    // every 20 sim-minutes even while the day phase sits flat at noon.
    const hourNow = (opts.getClockTick() % 1440) / 60;
    if (Math.abs(hourNow - skyHour) > 1 / 3 && Math.abs(phase - lastDayPhase) <= 0.06 && !seasonChanged) {
      skyHour = hourNow;
      retintForDay(phase, currentSeason);
    }
    if (Math.abs(phase - lastDayPhase) > 0.06 || seasonChanged) {
      skyHour = hourNow;
      lastDayPhase = phase;
      lastSeason = currentSeason;
      retintForDay(phase, currentSeason);
      setSkylineMood(phase, currentSeason);
      // Interior lit-state and shadow direction depend on dayPhase, so refresh
      // both when the sun moves a meaningful amount.
      redrawRooms();
    }

    // Stack-Density-LOD: redraw rooms whenever we cross the zoom threshold
    // in either direction so the bar↔detail swap is immediate. Also hide
    // the person-dot and elevator-cab layers in density mode — they'd be
    // sub-pixel anyway and confuse the macro view.
    {
      const densityNow = isDensityModeActive();
      if (densityNow !== lastDensityActive) {
        lastDensityActive = densityNow;
        tenantDots.visible = !densityNow;
        elevators.visible = !densityNow;
        elevatorStress.visible = !densityNow;
        synergyHints.visible = !densityNow;
        synergyLabels.visible = !densityNow;
        floorLabels.visible = !densityNow;
        redrawRooms();
        opts.onDensityChange?.(densityNow);
      }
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

    // Camera viewport report for the MiniStackMap. Convert the visible
    // screen-space rectangle into floor-space using the inverse of
    // `screenY = worldY * zoom + camera.y` and `worldY = -floor * FLOOR_PX`.
    // Throttle to ~10Hz: the mini-map only needs coarse updates and Vue
    // reactivity is wasted on per-frame churn.
    if (opts.onCameraView) {
      const now = elapsed;
      if (now - lastCameraReport > 100) {
        lastCameraReport = now;
        const h = app.renderer.height;
        // floorAtScreenY = (camera.y - screenY) / (zoom * FLOOR_PX)
        const topFloor = camera.y / (camera.zoom * FLOOR_PX);
        const bottomFloor = (camera.y - h) / (camera.zoom * FLOOR_PX);
        const minF = Math.min(topFloor, bottomFloor);
        const maxF = Math.max(topFloor, bottomFloor);
        if (Math.abs(minF - lastReportedMinFloor) > 0.05 || Math.abs(maxF - lastReportedMaxFloor) > 0.05) {
          lastReportedMinFloor = minF;
          lastReportedMaxFloor = maxF;
          opts.onCameraView({ minFloor: minF, maxFloor: maxF });
        }
      }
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
    getIsPaused: () => opts.getIsPaused?.() === true,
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
    getCameraZoom: () => camera.zoom,
    ...(opts.onCabRecovered ? { onCabRecovered: opts.onCabRecovered } : {}),
    ...(opts.getElevatorMods ? { getElevatorMods: opts.getElevatorMods } : {}),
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
    refreshRooms: () => {
      redrawRooms();
      if (autoFrame) retargetFrame();
    },
    burstConfetti: (sx, sy) => effects.burstConfetti(sx, sy),
    floatTextWorld: (wx, wy, text, color) => {
      const s = worldToScreen(wx, wy);
      const opts = color !== undefined ? { color, size: 16 } : { size: 16 };
      effects.floatText(s.x, s.y, text, opts);
    },
    startFireworks: (durationMs, vibe) => {
      fireworks.startShow({
        durationMs,
        vibe,
        viewportW: app.renderer.width,
        horizonY: horizonScreenY,
      });
    },
    captureFrame: async () => {
      // Force a render pass before extracting so any in-flight ticker work
      // (e.g. just-placed rooms, just-fired effects) is visible in the snap.
      app.renderer.render(app.stage);
      // Constrain extraction to the visible viewport — `extract.base64` with
      // just `target: stage` uses the stage's full scene-graph bounds, which
      // span the entire world container (every floor × every cell). On a
      // medium tower that allocation can exceed GPU texture limits and
      // throws "Array buffer allocation failed". The screen rect (in stage-
      // local coords, since stage has no transform) gives us exactly what
      // the player sees.
      return await app.renderer.extract.base64({
        target: app.stage,
        format: "png",
        frame: new Rectangle(0, 0, app.screen.width, app.screen.height),
      });
    },
    placeAtScreen: (clientX: number, clientY: number): boolean => {
      const rect = app.canvas.getBoundingClientRect();
      // Reject drops outside the canvas — caller should fall back to "cancel".
      if (
        clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom
      ) {
        return false;
      }
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      const cell = screenToCell(sx, sy);
      if (!cell) return false;
      return opts.onPlace(cell.floor, cell.x);
    },
    hoverAtScreen: (clientX: number | null, clientY: number | null) => {
      if (clientX === null || clientY === null) {
        opts.onHover(null, null);
        return;
      }
      const rect = app.canvas.getBoundingClientRect();
      if (
        clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom
      ) {
        opts.onHover(null, null);
        return;
      }
      const cell = screenToCell(clientX - rect.left, clientY - rect.top);
      opts.onHover(cell?.floor ?? null, cell?.x ?? null);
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
    focusFloor: (floor: number) => {
      // Vertical-only pan: keep the camera's current x-translation and only
      // move y. We do this by deriving the worldX that the camera is
      // currently centered on (worldX = (w/2 - camera.x) / camera.zoom)
      // and using it as the focus target. That way clicking a floor in the
      // MiniStackMap doesn't yank the player back to the tower's center
      // when they were panned aside to inspect something.
      const w = app.renderer.width;
      const currentWorldX = (w / 2 - camera.x) / camera.zoom;
      focusTarget = { x: currentWorldX, y: -(floor + 0.5) * FLOOR_PX };
    },
    toggleMetropolisView,
    destroy: () => {
      observer.disconnect();
      app.ticker.remove(tickerFn);
      window.removeEventListener("keydown", onKeyDown);
      app.canvas.removeEventListener("wheel", onWheel);
      rivalsLayer.destroy();
      facadeFx.destroy();
      fireworks.destroy();
      streetLife.destroy();
      seasonParticles.destroy();
      skyAmbience.destroy();
      skyClouds.destroy();
      spriteRenderer.destroy();
      app.canvas.remove();
      releaseFilterBindGroup(app.renderer);
      app.destroy(false, { children: true });
    },
  };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
