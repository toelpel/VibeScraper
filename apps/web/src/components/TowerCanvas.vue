<script setup lang="ts">
import {
  CELL_PX,
  DEMOLITION_REFUND_RATIO,
  FLOOR_PX,
  computeTechModifiers,
  computeVibe,
  emptyTechModifiers,
  isEventActive,
  plotBounds,
  ROOM_ECONOMY,
  ROOM_SPECS,
  type TechModifiers,
} from "@vibescraper/shared";
// Used by the MiniStackMap focus watcher below.
import { onMounted, onUnmounted, useTemplateRef, watch } from "vue";
import { useBuildStore } from "../stores/build.js";
import { useClockStore } from "../stores/clock.js";
import { useEffectsStore } from "../stores/effects.js";
import { useElevatorStore } from "../stores/elevator.js";
import { useGameStore } from "../stores/game.js";
import { useOccupancyStore } from "../stores/occupancy.js";
import { usePhotoStore } from "../stores/photo.js";
import { useToastStore } from "../stores/toasts.js";
import { useUiStore } from "../stores/ui.js";
import { createGameScene, type GameScene } from "../pixi/game-scene.js";

const hostRef = useTemplateRef<HTMLDivElement>("host");
const game = useGameStore();
const build = useBuildStore();
const ui = useUiStore();
const toasts = useToastStore();
const fx = useEffectsStore();
const photo = usePhotoStore();
const clock = useClockStore();
const elevator = useElevatorStore();
const occupancy = useOccupancyStore();
let scene: GameScene | null = null;

/**
 * Tech-mod cache for the elevator getter — `computeTechModifiers` walks
 * every researched node, which we don't want to repeat 60×/sec. The cache
 * is keyed on the `unlockedNodes` array reference: the game store
 * replaces the array whole each time a node is researched, so reference
 * inequality is the cheapest precise change-signal.
 */
let cachedTechMods: TechModifiers = emptyTechModifiers();
let cachedTechNodesRef: readonly string[] | null = null;
function getElevatorTechMods(): TechModifiers {
  const nodes = game.state.unlockedNodes ?? [];
  if (nodes !== cachedTechNodesRef) {
    cachedTechNodesRef = nodes;
    cachedTechMods = computeTechModifiers(nodes);
  }
  return cachedTechMods;
}

/**
 * Per-shaft cooldown for the "Aufzug zurückgesetzt" recovery toast.
 * Recoveries can fire in bursts during stress (multi-cab shaft, busy
 * morning rush) and the player doesn't need a toast for each one — they
 * read the same way at the HUD level. 8 real-time seconds between toasts
 * per shaft keeps the channel calm. The watchdog itself still recovers
 * every cab that needs it; only the *notification* is throttled.
 */
const lastRecoveryToastByShaft = new Map<number, number>();
const RECOVERY_TOAST_COOLDOWN_MS = 8000;

function roomAtCell(floor: number, x: number) {
  for (const r of game.state.rooms) {
    const spec = ROOM_SPECS[r.kind];
    if (x >= r.x && x < r.x + spec.width && floor >= r.floor && floor < r.floor + spec.height) {
      return r;
    }
  }
  return null;
}

onMounted(async () => {
  if (!hostRef.value) return;
  scene = await createGameScene({
    host: hostRef.value,
    state: game.state,
    getSelectedKind: () => build.selected,
    canPlaceAt: (floor, x) => build.canPlaceAt(floor, x),
    placementReason: (floor, x) => build.placementBlocker(floor, x),
    getPlotLimits: () => {
      const rules = game.state.scenario?.rules;
      if (!rules) return null;
      const bounds = rules.maxWidth !== undefined ? plotBounds(rules.maxWidth) : null;
      return {
        minX: bounds?.min,
        maxX: bounds?.max,
        maxFloor: rules.maxFloor,
        noUnderground: rules.noUnderground,
      };
    },
    getClockTick: () => game.state.tick,
    getStars: () => game.state.stars,
    getIsPaused: () => clock.speed === 0,
    getActiveEventFlags: () => {
      const active = (game.state.events ?? []).filter((e) =>
        isEventActive(e, game.state.tick),
      );
      const pulsingRoomIds = new Set<string>();
      const burningRoomIds = new Set<string>();
      let blackout = false;
      let storm = false;
      let heatwave = false;
      for (const e of active) {
        if (e.kind === "blackout") blackout = true;
        else if (e.kind === "storm") storm = true;
        else if (e.kind === "heatwave") heatwave = true;
        else if (e.kind === "fire") {
          if (e.affectedRoomId) burningRoomIds.add(e.affectedRoomId);
        }
        if (e.kind === "viral-moment" || e.kind === "vip-visit") {
          if (e.affectedRoomId) pulsingRoomIds.add(e.affectedRoomId);
        }
      }
      // A scheduled or active wedding pulses the cathedral so the player
      // can spot the ceremony at a glance — even with the camera on a
      // different floor. Reuses the existing viral/VIP halo so we don't
      // pay for a new render pass.
      const w = game.state.wedding;
      if (w && (w.phase === "scheduled" || w.phase === "active")) {
        pulsingRoomIds.add(w.cathedralId);
      }
      return { blackout, storm, heatwave, pulsingRoomIds, burningRoomIds };
    },
    getVisualOptions: () => ({
      rivals: ui.visualOptions.rivals,
      shadows: ui.visualOptions.shadows,
      depth: ui.visualOptions.depth,
      rivalLabels: ui.visualOptions.rivalLabels,
      mood: ui.visualOptions.mood,
      facadeFx: ui.visualOptions.facadeFx,
      mode3d: ui.visualOptions.mode3d,
      densityMode: ui.visualOptions.densityMode,
    }),
    onRivalsUpdate: (rivals) => ui.setRivals(rivals),
    onCameraView: (view) => ui.setCameraView(view),
    onDensityChange: (active) => ui.setDensityActive(active),
    onMetropolisChange: (active) => ui.setMetropolisView(active),
    onCongestionSnapshot: (alerts) => {
      // Sticky toasts: one per congested shaft, keyed by shaftX so updates
      // mutate in place (no flicker). Shafts dropping out of the alert
      // list have their toast cleared. Replaces the old per-30-sim-min
      // spam that piled cards over the HUD even after the jam had cooled.
      const seen = new Set<string>();
      for (const a of alerts) {
        const key = `congestion:${a.shaftX}`;
        seen.add(key);
        toasts.set(key, {
          kind: "warn",
          title: a.severity === "alarm" ? "Aufzug überlastet" : "Aufzugsstau",
          message: `${a.waiting} Personen warten · ${a.floorLabel}. Mehr Schächte oder eine Express-Linie würden helfen.`,
          icon: "🛗",
        });
      }
      for (const t of toasts.list) {
        if (t.key && t.key.startsWith("congestion:") && !seen.has(t.key)) {
          toasts.clear(t.key);
        }
      }
    },
    onCabRecovered: ({ shaftX, atFloor }) => {
      const now = Date.now();
      const last = lastRecoveryToastByShaft.get(shaftX) ?? 0;
      if (now - last < RECOVERY_TOAST_COOLDOWN_MS) return;
      lastRecoveryToastByShaft.set(shaftX, now);
      toasts.push({
        kind: "warn",
        title: "Aufzug zurückgesetzt",
        message: `Eine festsitzende Kabine auf Etage ${atFloor + 1} wurde automatisch entstaut.`,
        icon: "🛠️",
      }, 6000);
    },
    getElevatorMods: getElevatorTechMods,
    onShaftLoadSnapshot: (queueByShaft) => {
      // Feeds the Pendelzeit / commute calc so the HUD chip honestly
      // degrades while a shaft is overloaded right now.
      elevator.setQueue(queueByShaft);
    },
    onRoomPopulationSnapshot: (populationByRoom, towerHeadcount) => {
      // Feeds RoomDetail's "Belegung" stat and PulseBar's "Köpfe" chip
      // so both reflect real on-screen person count instead of the
      // legacy diurnal sine-wave.
      occupancy.setPopulation(populationByRoom, towerHeadcount);
    },
    onHover: (floor, x) => build.setHover(floor, x),
    onPlace: (floor, x) => {
      const kind = build.selected;
      const wasMoving = build.movingId !== null;
      // Ask *before* placing: a failed click should say why, not just do
      // nothing. (After a successful place the blocker would read "belegt".)
      const blocker = kind ? build.placementBlocker(floor, x) : null;
      const ok = build.place(floor, x);
      if (!ok && kind && blocker) {
        const spec = ROOM_SPECS[kind];
        scene?.floatTextWorld(
          (x + spec.width / 2) * CELL_PX,
          -(floor + spec.height) * FLOOR_PX - 8,
          blocker,
          0xe8615a,
        );
      }
      if (ok && kind) {
        scene?.refreshRooms();
        const spec = ROOM_SPECS[kind];
        const wx = (x + spec.width / 2) * CELL_PX;
        const wy = -(floor + spec.height) * FLOOR_PX - 8;
        if (wasMoving) {
          // Move is gratis — surface a gold confirmation instead of a cost.
          scene?.floatTextWorld(wx, wy, "Verschoben", 0xf5c451);
        } else {
          const econ = ROOM_ECONOMY[kind];
          // Echte Ausgabekosten anzeigen — inkl. Tech-Discounts und Aushub-
          // Surcharge (Untergrund). `build.effectiveCost(kind, floor)` rechnet
          // beides ein und matcht damit, was tatsächlich von game.cash abging.
          const paid = build.effectiveCost(kind, floor);
          scene?.floatTextWorld(wx, wy, `−$${paid.toLocaleString("en-US")}`, 0xff9a6a);
          // Net, not gross — the same figure the tips and the status bar use.
          const net = Math.round(econ.rent - econ.maintenance);
          if (net > 0) {
            setTimeout(() => {
              // One line lower than the cost: both float upward at the same
              // speed, so sharing a start point made them unreadable.
              scene?.floatTextWorld(wx, wy + 20, `+$${net}/min`, 0x9de6a8);
            }, 260);
          }
        }
      }
      return ok;
    },
    onDemolish: (floor, x) => {
      const room = roomAtCell(floor, x);
      // Echter Refund spiegelt auch Aushub + Tech-Discounts — siehe build store.
      const refund = room
        ? Math.round(build.effectiveCost(room.kind, room.floor) * DEMOLITION_REFUND_RATIO)
        : 0;
      const ok = build.demolishAt(floor, x);
      if (ok) {
        ui.selectRoom(null);
        scene?.refreshRooms();
        if (room && refund > 0) {
          const spec = ROOM_SPECS[room.kind];
          const wx = (room.x + spec.width / 2) * CELL_PX;
          const wy = -(room.floor + spec.height) * FLOOR_PX - 8;
          scene?.floatTextWorld(wx, wy, `+$${refund.toLocaleString("en-US")}`, 0x9de6a8);
        }
      }
      return ok;
    },
    onRoomClick: (floor, x) => {
      const room = roomAtCell(floor, x);
      ui.selectRoom(room ? room.id : null);
    },
  });
  // Bridge the Pixi capture API to the photo store so any UI can take a
  // snapshot without reaching into the scene.
  photo.setCapture(() => scene!.captureFrame());
  // Bridge mobile drag-to-place: MobileShell pumps document-level pointer
  // events through these while a build card is being dragged from the carousel.
  build.setSceneHooks(
    (cx, cy) => scene!.placeAtScreen(cx, cy),
    (cx, cy) => scene!.hoverAtScreen(cx, cy),
  );
});

onUnmounted(() => {
  photo.setCapture(null);
  build.setSceneHooks(null, null);
  scene?.destroy();
  scene = null;
});

watch(
  () => game.state.rooms.length,
  () => scene?.refreshRooms(),
);

// Quest/star celebration: emit a confetti burst centered below the clock.
watch(
  () => fx.lastConfetti?.id,
  () => {
    if (!scene || !hostRef.value) return;
    const req = fx.lastConfetti;
    if (!req) return;
    const host = hostRef.value;
    const sx = req.screenX !== null ? req.screenX : host.clientWidth / 2;
    const sy = req.screenY !== null ? req.screenY : 160;
    scene.burstConfetti(sx, sy);
  },
);

// Star-up / wedding celebration: kick off a multi-second background-city
// fireworks show. Vibe-tinted so the player's tower identity ripples out
// into the sky during the moment.
watch(
  () => fx.lastFireworks?.id,
  () => {
    if (!scene) return;
    const req = fx.lastFireworks;
    if (!req) return;
    const vibe = computeVibe(game.state.rooms).vibe;
    scene.startFireworks(req.durationMs, vibe);
  },
);

// When user selects a room via a panel (tenants, quests), pan the camera to it.
watch(
  () => ui.selectedRoomId,
  (id) => {
    if (!id || !scene) return;
    const room = game.state.rooms.find((r) => r.id === id);
    if (!room) return;
    const spec = ROOM_SPECS[room.kind];
    const centerX = room.x * CELL_PX + (spec.width * CELL_PX) / 2;
    const centerY = -(room.floor + spec.height / 2) * FLOOR_PX;
    scene.focusWorld(centerX, centerY);
  },
);

// MiniStackMap clicked a floor — pan vertically without changing horizontal
// framing.
watch(
  () => ui.floorFocusTicket,
  () => {
    if (!scene) return;
    scene.focusFloor(ui.requestedFloor);
  },
);
</script>

<template>
  <div ref="host" class="tower-canvas"></div>
</template>
