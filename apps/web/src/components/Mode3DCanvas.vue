<script setup lang="ts">
import { ROOM_SPECS } from "@vibescraper/shared";
import { onMounted, onUnmounted, ref, useTemplateRef, watch } from "vue";
import { useBuildStore } from "../stores/build.js";
import { useGameStore } from "../stores/game.js";
import { useUiStore } from "../stores/ui.js";
import type { Tower3DScene } from "../three/tower-3d.js";

const hostRef = useTemplateRef<HTMLDivElement>("host");
const game = useGameStore();
const build = useBuildStore();
const ui = useUiStore();
let scene: Tower3DScene | null = null;
let loading = false;

// Reactive mirror of the active build floor — the 3D scene pushes updates
// into this ref via onActiveFloorChanged so the HUD badge stays in sync.
const activeFloor = ref(0);

function roomAtCell(floor: number, x: number) {
  for (const r of game.state.rooms) {
    const spec = ROOM_SPECS[r.kind];
    if (x >= r.x && x < r.x + spec.width && floor >= r.floor && floor < r.floor + spec.height) {
      return r;
    }
  }
  return null;
}

function changeFloor(delta: number) {
  if (!scene) return;
  scene.setActiveFloor(scene.getActiveFloor() + delta);
}

async function bootScene() {
  if (!hostRef.value || scene || loading) return;
  loading = true;
  // Lazy-import the 3D module so the Three.js bundle stays out of the initial chunk.
  const mod = await import("../three/tower-3d.js");
  if (!hostRef.value) {
    loading = false;
    return;
  }
  scene = await mod.createTower3D({
    host: hostRef.value,
    state: game.state,
    getClockTick: () => game.state.tick,
    getStars: () => game.state.stars,
    getSelectedKind: () => build.selected,
    collidesAt: (floor, x) => build.collides(floor, x),
    onActiveFloorChanged: (floor) => {
      activeFloor.value = floor;
    },
    onPlace: (floor, x) => {
      const ok = build.place(floor, x);
      if (ok) scene?.refreshRooms();
      return ok;
    },
    onDemolish: (floor, x) => {
      const ok = build.demolishAt(floor, x);
      if (ok) {
        ui.selectRoom(null);
        scene?.refreshRooms();
      }
      return ok;
    },
    onRoomClick: (floor, x) => {
      const room = roomAtCell(floor, x);
      ui.selectRoom(room ? room.id : null);
    },
  });
  loading = false;
}

onMounted(bootScene);

onUnmounted(() => {
  scene?.destroy();
  scene = null;
});

watch(
  () => game.state.rooms.length,
  () => scene?.refreshRooms(),
);
</script>

<template>
  <div class="tower-canvas tower-canvas--3d" ref="host">
    <div class="three-overlay">
      <span class="three-overlay__badge">3D PREVIEW</span>
      <span class="three-overlay__hint">
        Drehen: linke Maustaste · Zoom: Scrollrad · Etage: Q/E oder Shift+Scroll ·
        Bauen: Linksklick · Abreissen: Rechtsklick
      </span>
    </div>
    <div class="three-floor-badge" v-show="!!build.selected">
      <button
        type="button"
        class="three-floor-badge__btn"
        aria-label="Eine Etage tiefer"
        @click="changeFloor(-1)"
      >
        &#9660;
      </button>
      <div class="three-floor-badge__core">
        <span class="three-floor-badge__label">Etage</span>
        <span class="three-floor-badge__value">{{ activeFloor }}</span>
      </div>
      <button
        type="button"
        class="three-floor-badge__btn"
        aria-label="Eine Etage höher"
        @click="changeFloor(1)"
      >
        &#9650;
      </button>
    </div>
  </div>
</template>

<style scoped>
.tower-canvas--3d {
  position: relative;
  background: #050810;
}
.three-overlay {
  position: absolute;
  top: 16px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 6px 14px;
  background: rgba(10, 14, 28, 0.78);
  border: 1px solid rgba(245, 196, 81, 0.35);
  border-radius: 999px;
  pointer-events: none;
  z-index: 4;
  backdrop-filter: blur(6px);
}
.three-overlay__badge {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.18em;
  color: #f5c451;
  text-transform: uppercase;
}
.three-overlay__hint {
  font-size: 10px;
  color: var(--c-text-dim, #b8b8b0);
  letter-spacing: 0.04em;
}
.three-floor-badge {
  position: absolute;
  top: 16px;
  right: 16px;
  display: flex;
  align-items: stretch;
  gap: 4px;
  padding: 6px 8px;
  background: rgba(10, 14, 28, 0.82);
  border: 1px solid rgba(245, 196, 81, 0.45);
  border-radius: 12px;
  z-index: 4;
  backdrop-filter: blur(6px);
  box-shadow: 0 6px 22px rgba(0, 0, 0, 0.45);
  font-family: inherit;
  pointer-events: auto;
}
.three-floor-badge__core {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-width: 56px;
  padding: 0 8px;
}
.three-floor-badge__label {
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.18em;
  color: #f5c451;
  text-transform: uppercase;
}
.three-floor-badge__value {
  font-size: 22px;
  font-weight: 700;
  color: #f5f5f0;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  margin-top: 2px;
}
.three-floor-badge__btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  background: rgba(245, 196, 81, 0.10);
  border: 1px solid rgba(245, 196, 81, 0.35);
  border-radius: 8px;
  color: #f5c451;
  font-size: 14px;
  cursor: pointer;
  transition: background 160ms ease, transform 160ms ease;
}
.three-floor-badge__btn:hover {
  background: rgba(245, 196, 81, 0.22);
}
.three-floor-badge__btn:active {
  transform: scale(0.94);
}
</style>
