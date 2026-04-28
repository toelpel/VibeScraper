<script setup lang="ts">
import { CELL_PX, FLOOR_PX, computeVibe, isEventActive, ROOM_ECONOMY, ROOM_SPECS } from "@vibescraper/shared";
// Used by the MiniStackMap focus watcher below.
import { onMounted, onUnmounted, useTemplateRef, watch } from "vue";
import { useBuildStore } from "../stores/build.js";
import { useClockStore } from "../stores/clock.js";
import { useEffectsStore } from "../stores/effects.js";
import { useGameStore } from "../stores/game.js";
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
let scene: GameScene | null = null;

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
      mascot: ui.visualOptions.mascot,
      mode3d: ui.visualOptions.mode3d,
      densityMode: ui.visualOptions.densityMode,
    }),
    onRivalsUpdate: (rivals) => ui.setRivals(rivals),
    onCameraView: (view) => ui.setCameraView(view),
    onDensityChange: (active) => ui.setDensityActive(active),
    onMetropolisChange: (active) => ui.setMetropolisView(active),
    onShaftCongestion: ({ waiting, floorLabel }) => {
      toasts.push({
        kind: "warn",
        title: "Aufzugsstau",
        message: `${waiting} Personen warten · ${floorLabel}. Mehr Schächte oder eine Express-Linie könnten helfen.`,
        icon: "🛗",
      });
    },
    onHover: (floor, x) => build.setHover(floor, x),
    onPlace: (floor, x) => {
      const kind = build.selected;
      const ok = build.place(floor, x);
      if (ok && kind) {
        scene?.refreshRooms();
        const spec = ROOM_SPECS[kind];
        const econ = ROOM_ECONOMY[kind];
        const wx = (x + spec.width / 2) * CELL_PX;
        const wy = -(floor + spec.height) * FLOOR_PX - 8;
        scene?.floatTextWorld(wx, wy, `−$${spec.cost.toLocaleString("en-US")}`, 0xff9a6a);
        if (econ.rent > 0) {
          setTimeout(() => {
            scene?.floatTextWorld(wx, wy, `+$${econ.rent}/min`, 0x9de6a8);
          }, 260);
        }
      }
      return ok;
    },
    onDemolish: (floor, x) => {
      const room = roomAtCell(floor, x);
      const refund = room ? Math.round(ROOM_SPECS[room.kind].cost * 0.5) : 0;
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
});

onUnmounted(() => {
  photo.setCapture(null);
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
