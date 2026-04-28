<script setup lang="ts">
/**
 * MiniStackMap — a permanent vertical "x-ray" of the tower, anchored on the
 * right edge under the ActionRail. Each floor is rendered as a thin colored
 * stripe (color = dominant room category on that floor), and a gold viewport
 * indicator tracks the camera's current vertical framing.
 *
 * Click any floor to pan the main camera there. Drag along the strip for
 * continuous scrolling. Hidden when there are too few floors to bother
 * (≤ 6).
 */
import { ROOM_SPECS, roomMeanHappiness, type RoomKind } from "@vibescraper/shared";
import { computed, ref } from "vue";
import { useGameStore } from "../stores/game.js";
import { useUiStore } from "../stores/ui.js";

const game = useGameStore();
const ui = useUiStore();

type CategoryKey = "residential" | "work" | "leisure" | "service" | "transport" | "wellness" | "iconic";

const CATEGORY_OF: Record<RoomKind, CategoryKey> = {
  lobby: "transport",
  office: "work",
  coworking: "work",
  "data-center": "work",
  warehouse: "work",
  condo: "residential",
  hotel: "residential",
  restaurant: "leisure",
  cafe: "leisure",
  shop: "leisure",
  cinema: "leisure",
  "party-hall": "leisure",
  "rooftop-garden": "leisure",
  library: "leisure",
  housekeeping: "service",
  security: "service",
  "ev-charger": "service",
  gym: "wellness",
  clinic: "wellness",
  metro: "transport",
  stairs: "transport",
  "elevator-shaft": "transport",
  cathedral: "iconic",
  "rooftop-bar": "leisure",
  "yoga-studio": "wellness",
  "podcast-studio": "work",
  "art-gallery": "leisure",
};

const CATEGORY_COLOR: Record<CategoryKey, string> = {
  residential: "#ff9a6a",
  work: "#6fa8d6",
  leisure: "#e09acc",
  service: "#9de6a8",
  transport: "#7a7a78",
  wellness: "#7adfd0",
  iconic: "#f5c451",
};

type StripMode = "category" | "mood";

const mode = ref<StripMode>("category");

/**
 * Derive the visible floor span from the rooms themselves: ground plus the
 * highest occupied floor, with a small buffer so the player can navigate to
 * empty floors above their tower.
 */
const floorRange = computed(() => {
  let minF = 0;
  let maxF = 6; // start with a sensible "sky" buffer even on an empty tower
  for (const r of game.state.rooms) {
    const spec = ROOM_SPECS[r.kind];
    if (r.floor < minF) minF = r.floor;
    if (r.floor + spec.height > maxF) maxF = r.floor + spec.height;
  }
  return { minF, maxF: Math.max(maxF, minF + 6) };
});

interface FloorRow {
  floor: number;
  color: string;
  isGround: boolean;
}

/**
 * Group rooms by floor, pick the dominant category by total cell-width, and
 * pick a color. In mood-mode we instead colorize by mean happiness of the
 * room's inhabitants. Empty floors get a neutral charcoal.
 */
const rows = computed<FloorRow[]>(() => {
  const { minF, maxF } = floorRange.value;
  const result: FloorRow[] = [];
  for (let f = maxF - 1; f >= minF; f--) {
    const occupants: Record<CategoryKey, number> = {
      residential: 0,
      work: 0,
      leisure: 0,
      service: 0,
      transport: 0,
      wellness: 0,
      iconic: 0,
    };
    let happinessSum = 0;
    let happinessCount = 0;
    for (const r of game.state.rooms) {
      const spec = ROOM_SPECS[r.kind];
      // Room covers floor f if r.floor <= f < r.floor + spec.height
      if (f < r.floor || f >= r.floor + spec.height) continue;
      const cat = CATEGORY_OF[r.kind];
      occupants[cat] += spec.width;
      if (mode.value === "mood") {
        const mean = roomMeanHappiness(r, game.state.persons ?? []);
        if (mean !== null) {
          happinessSum += mean;
          happinessCount++;
        }
      }
    }
    let color = "rgba(255,255,255,0.04)";
    let dominant: CategoryKey | null = null;
    let max = 0;
    for (const [k, v] of Object.entries(occupants)) {
      if (v > max) {
        max = v;
        dominant = k as CategoryKey;
      }
    }
    if (mode.value === "mood") {
      if (happinessCount > 0) {
        const mean = happinessSum / happinessCount;
        if (mean < 40) color = "#e8615a";
        else if (mean < 70) color = "#f5c451";
        else color = "#9de6a8";
      } else if (dominant) {
        color = "rgba(255,255,255,0.08)"; // building present but no people yet
      }
    } else if (dominant && max > 0) {
      color = CATEGORY_COLOR[dominant];
    }
    result.push({ floor: f, color, isGround: f === 0 });
  }
  return result;
});

// Layout: a viewport ~600px tall, scaled to fit the rows. We compute pixel
// height per floor so the viewport indicator math is straightforward.
const STRIP_H = 540;
const STRIP_W = 26;

const rowH = computed(() => {
  const { minF, maxF } = floorRange.value;
  const count = Math.max(1, maxF - minF);
  return STRIP_H / count;
});

const totalFloors = computed(() => Math.max(1, floorRange.value.maxF - floorRange.value.minF));

const viewportRect = computed(() => {
  const { minF, maxF } = floorRange.value;
  const cv = ui.cameraView;
  // Convert floor space to strip-pixel space. Top of strip is the highest floor.
  const fromTop = (f: number) => (maxF - f) * rowH.value;
  const top = Math.max(0, fromTop(Math.min(cv.maxFloor, maxF)));
  const bottom = Math.min(STRIP_H, fromTop(Math.max(cv.minFloor, minF)));
  return {
    y: Math.min(top, bottom),
    h: Math.max(4, Math.abs(bottom - top)),
  };
});

const dragging = ref(false);

function floorAtClientY(clientY: number, rect: DOMRect): number {
  const { minF, maxF } = floorRange.value;
  const yIn = clientY - rect.top;
  const ratio = Math.max(0, Math.min(1, yIn / rect.height));
  // Top of strip = highest floor.
  const floor = Math.round(maxF - ratio * (maxF - minF) - 0.5);
  return Math.max(minF, Math.min(maxF - 1, floor));
}

function onPointerDown(e: PointerEvent) {
  const target = e.currentTarget as HTMLElement;
  target.setPointerCapture(e.pointerId);
  dragging.value = true;
  const rect = target.getBoundingClientRect();
  ui.requestFloorFocus(floorAtClientY(e.clientY, rect));
}
function onPointerMove(e: PointerEvent) {
  if (!dragging.value) return;
  const target = e.currentTarget as HTMLElement;
  const rect = target.getBoundingClientRect();
  ui.requestFloorFocus(floorAtClientY(e.clientY, rect));
}
function onPointerUp(e: PointerEvent) {
  const target = e.currentTarget as HTMLElement;
  if (target.hasPointerCapture(e.pointerId)) target.releasePointerCapture(e.pointerId);
  dragging.value = false;
}

// Hide while the main canvas is in stack-density LOD: that view IS the
// minimap blown up to full size — drawing both is redundant noise.
const visible = computed(() => totalFloors.value >= 6 && !ui.densityActive);

const labelEvery = computed(() => (totalFloors.value > 40 ? 10 : totalFloors.value > 20 ? 5 : 5));
const labelFloors = computed(() => {
  const out: number[] = [];
  const { minF, maxF } = floorRange.value;
  for (let f = minF; f < maxF; f++) {
    if (f === 0 || f % labelEvery.value === 0) out.push(f);
  }
  return out;
});

function fromTopPx(f: number): number {
  const { maxF } = floorRange.value;
  return (maxF - f - 0.5) * rowH.value;
}

function toggleMode() {
  mode.value = mode.value === "category" ? "mood" : "category";
}
</script>

<template>
  <aside v-if="visible" class="mini-map" :class="{ 'mini-map--mood': mode === 'mood', 'mini-map--build-collapsed': ui.buildMenuCollapsed }" aria-label="Mini-Stack-Karte">
    <button class="mini-map__mode" :title="mode === 'category' ? 'Modus: Kategorie · Klick für Stimmung' : 'Modus: Stimmung · Klick für Kategorie'" @click="toggleMode">
      {{ mode === "category" ? "KAT" : "MOOD" }}
    </button>
    <div class="mini-map__frame" :style="{ height: STRIP_H + 'px' }">
      <!-- Floor labels overlay (sits to the left of the strip, outside its overflow clip). -->
      <div class="mini-map__labels" :style="{ height: STRIP_H + 'px' }">
        <span
          v-for="f in labelFloors"
          :key="'label-' + f"
          class="mini-map__label"
          :class="{ 'mini-map__label--ground': f === 0 }"
          :style="{ top: fromTopPx(f) + 'px' }"
        >{{ f === 0 ? "EG" : f }}</span>
      </div>
      <div
        class="mini-map__strip"
        :style="{ height: STRIP_H + 'px', width: STRIP_W + 'px' }"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
      >
        <div
          v-for="row in rows"
          :key="row.floor"
          class="mini-map__row"
          :class="{ 'mini-map__row--ground': row.isGround }"
          :style="{ height: rowH + 'px', background: row.color }"
          :title="`Etage ${row.floor + 1}`"
        ></div>

        <!-- Viewport indicator (gold frame around the currently visible floors) -->
        <div
          class="mini-map__viewport"
          :style="{ top: viewportRect.y + 'px', height: viewportRect.h + 'px', width: STRIP_W + 'px' }"
        ></div>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.mini-map {
  position: absolute;
  /* Sits to the LEFT of the build menu. The build menu's expanded width is
     ~208 px and its collapsed rail is 38 px — we sit clear of either. The
     parent `.app-shell--build-collapsed` toggle slides us closer when the
     rail is in collapsed mode (transition handled by the rule below). */
  right: 240px;
  top: 50%;
  transition: right 220ms cubic-bezier(0.22, 1, 0.36, 1);
  transform: translateY(-50%);
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
  padding: 8px 6px;
  background: var(--surf-1);
  border: 1px solid var(--gold-line);
  border-radius: var(--r-md);
  backdrop-filter: blur(var(--blur-soft));
  -webkit-backdrop-filter: blur(var(--blur-soft));
  box-shadow: var(--shadow-1);
  z-index: 5;
  user-select: none;
  font-variant-numeric: tabular-nums;
}
/* When the build-menu is collapsed to its slim rail, slide the mini-map
   right so we don't waste horizontal space. The class is mirrored on the
   mini-map host via `ui.buildMenuCollapsed`. */
.mini-map--build-collapsed {
  right: 70px;
}
.mini-map__mode {
  font-size: 8px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  text-align: center;
  font-family: var(--font-mono, monospace);
  color: var(--c-text-mute);
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid var(--line-soft);
  border-radius: 4px;
  padding: 3px 0;
  cursor: pointer;
  transition: color 160ms ease, background 160ms ease, border-color 160ms ease;
}
.mini-map__mode:hover {
  color: var(--c-accent);
  border-color: var(--gold-line-strong);
  background: var(--gold-fill);
}
.mini-map--mood .mini-map__mode {
  color: var(--c-accent);
  border-color: var(--gold-line-strong);
}
.mini-map__frame {
  display: flex;
  flex-direction: row;
  align-items: stretch;
  gap: 4px;
}
.mini-map__labels {
  position: relative;
  width: 18px;
  flex-shrink: 0;
}
.mini-map__strip {
  position: relative;
  border-radius: 4px;
  overflow: hidden;
  cursor: ns-resize;
  background: rgba(0, 0, 0, 0.3);
  /* A thin inset so the rows don't touch the gold viewport border. */
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.04);
}
.mini-map__row {
  width: 100%;
  transition: background 280ms ease;
}
.mini-map__row--ground {
  box-shadow: inset 0 -1px 0 rgba(245, 196, 81, 0.45);
}
.mini-map__viewport {
  position: absolute;
  left: 0;
  border: 1px solid var(--gold-line-active);
  border-left: 2px solid var(--c-accent);
  background: var(--gold-fill);
  border-radius: 2px;
  pointer-events: none;
  box-shadow: 0 0 8px -2px rgba(245, 196, 81, 0.5);
  transition: top 80ms linear, height 80ms linear;
}
.mini-map__label {
  position: absolute;
  right: 0;
  font-size: 8px;
  font-family: var(--font-mono, monospace);
  letter-spacing: 0.04em;
  color: var(--c-text-mute);
  pointer-events: none;
  transform: translateY(-50%);
  white-space: nowrap;
}
.mini-map__label--ground {
  color: var(--c-accent);
}
</style>
