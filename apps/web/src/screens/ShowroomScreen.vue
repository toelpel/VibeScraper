<script setup lang="ts">
/**
 * Dev-only asset showroom. Reach via `#showroom` in dev.
 *
 * Goals:
 *  - See every RoomKind side-by-side at honest 1× zoom, no game state in the way.
 *  - Compare deterministic variants per kind in one frame.
 *  - Toggle day/night and occupancy uniformly to spot lit-state issues.
 *  - Inspect each raw PNG asset at 1:1 + 2× on a transparent grid, with name.
 *
 * Pure dev plumbing — does not touch Pinia, save state, or the audio engine.
 */

import { onMounted, onUnmounted, ref, useTemplateRef, watch } from "vue";
import type { RoomKind } from "@vibescraper/shared";
import { ROOM_SPECS } from "@vibescraper/shared";
import {
  createShowroomScene,
  type ShowroomScene,
  type ShowroomState,
} from "../pixi/showroom-scene";
import { listAssets, warmAll, type AssetEntry } from "../pixi/room-asset-loader";

const hostRef = useTemplateRef<HTMLDivElement>("host");
let scene: ShowroomScene | null = null;

/**
 * Read controls from query string so automated screenshot scripts can capture
 * deterministic states without driving the sliders programmatically. E.g.
 * `?day=0.05&occupancy=0.2&variants=6&kinds=lobby,office#showroom` →
 * deep-night, low-occupancy, 6 variants, only lobby + office.
 *
 * Falls back to sensible defaults when a param is absent or invalid.
 *
 * Param names avoid Vite's reserved query suffixes (`raw`, `url`, `inline`,
 * `worker`) which would trigger module-import handling on the dev server
 * and 403 the whole HTML response. Hence `gallery` instead of `raw`.
 */
function readQuery() {
  const q = typeof window !== "undefined"
    ? new URLSearchParams(window.location.search)
    : new URLSearchParams();
  const num = (key: string, fallback: number, min: number, max: number) => {
    const raw = q.get(key);
    if (raw === null) return fallback;
    const n = Number(raw);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  };
  const allKindsLocal = Object.keys(ROOM_SPECS) as RoomKind[];
  const kindParam = q.get("kinds");
  const kindFilter = kindParam
    ? new Set(
        kindParam
          .split(",")
          .map((s) => s.trim())
          .filter((s): s is RoomKind => allKindsLocal.includes(s as RoomKind)),
      )
    : new Set<RoomKind>();
  return {
    dayPhase: num("day", 0.5, 0, 1),
    occupancy: num("occupancy", 0.6, 0, 1),
    variantCount: Math.round(num("variants", 4, 1, 8)),
    forceVector: q.get("vector") === "1",
    selectedKinds: kindFilter,
    showRawAssets: q.get("gallery") !== "0",
  };
}
const initialQuery = readQuery();

/** Controls state. Defaults are mid-day, comfortably-occupied tower. */
const dayPhase = ref(initialQuery.dayPhase);
const occupancy = ref(initialQuery.occupancy);
const variantCount = ref(initialQuery.variantCount);
const forceVector = ref(initialQuery.forceVector);
const showRawAssets = ref(initialQuery.showRawAssets);

const allKinds = Object.keys(ROOM_SPECS) as RoomKind[];
/** Empty selectedKinds === "all" so the default view is the full grid. */
const selectedKinds = ref<Set<RoomKind>>(initialQuery.selectedKinds);

/** Asset entries for the raw-sprite inspector, lazily loaded. */
const assetEntries = ref<AssetEntry[]>([]);
const assetsByFamily = ref<Map<string, AssetEntry[]>>(new Map());

function dayPhaseLabel(p: number): string {
  if (p < 0.18) return "Nacht";
  if (p < 0.32) return "Morgendämmerung";
  if (p < 0.5) return "Vormittag";
  if (p < 0.6) return "Mittag";
  if (p < 0.78) return "Nachmittag";
  if (p < 0.92) return "Abenddämmerung";
  return "Nacht";
}

function buildState(): ShowroomState {
  return {
    dayPhase: dayPhase.value,
    occupancy: occupancy.value,
    variantCount: variantCount.value,
    kindFilter: selectedKinds.value.size === 0 ? null : selectedKinds.value,
    forceVector: forceVector.value,
  };
}

function pushState() {
  scene?.update(buildState());
}

function toggleKind(k: RoomKind) {
  const next = new Set(selectedKinds.value);
  if (next.has(k)) next.delete(k);
  else next.add(k);
  selectedKinds.value = next;
}

function selectAllKinds() {
  selectedKinds.value = new Set();
}

function selectNoKinds() {
  // Pick a single kind (lobby) as a fallback so the canvas isn't empty.
  selectedKinds.value = new Set(["lobby"]);
}

onMounted(async () => {
  if (!hostRef.value) return;
  scene = await createShowroomScene({
    host: hostRef.value,
    initial: buildState(),
  });

  // Warm all sprite textures so the raw-asset gallery shows real pixels
  // (the <img> tags below pull from the same URLs Pixi's loader cached,
  // so this doesn't strictly require warming — but it ensures Vite has
  // emitted every URL before listAssets() snapshots the manifest).
  await warmAll();
  assetEntries.value = listAssets();
  const grouped = new Map<string, AssetEntry[]>();
  for (const a of assetEntries.value) {
    const list = grouped.get(a.family) ?? [];
    list.push(a);
    grouped.set(a.family, list);
  }
  assetsByFamily.value = grouped;
});

onUnmounted(() => {
  scene?.destroy();
  scene = null;
});

// Re-render on any control change. State construction is cheap and the
// scene's update() already short-circuits the layout pass when only ctx
// changes.
watch(
  [dayPhase, occupancy, variantCount, forceVector, selectedKinds],
  () => pushState(),
);
</script>

<template>
  <div class="showroom">
    <header class="showroom__header">
      <div class="showroom__title">
        <span class="showroom__badge">DEV</span>
        VibeScraper Asset Showroom
      </div>
      <a class="showroom__back" href="#">← zurück zum Spiel</a>
    </header>

    <section class="showroom__controls">
      <div class="control">
        <label>Tageszeit · {{ dayPhaseLabel(dayPhase) }} ({{ dayPhase.toFixed(2) }})</label>
        <input
          type="range"
          min="0"
          max="1"
          step="0.01"
          v-model.number="dayPhase"
        />
      </div>
      <div class="control">
        <label>Belegung · {{ Math.round(occupancy * 100) }}%</label>
        <input
          type="range"
          min="0"
          max="1"
          step="0.01"
          v-model.number="occupancy"
        />
      </div>
      <div class="control">
        <label>Varianten pro Raum · {{ variantCount }}</label>
        <input
          type="range"
          min="1"
          max="8"
          step="1"
          v-model.number="variantCount"
        />
      </div>
      <div class="control control--toggles">
        <label class="toggle">
          <input type="checkbox" v-model="forceVector" />
          nur Vector-Pfad (Sprites ausblenden)
        </label>
        <label class="toggle">
          <input type="checkbox" v-model="showRawAssets" />
          Roh-Sprite-Galerie zeigen
        </label>
      </div>
    </section>

    <section class="showroom__filter">
      <div class="filter__head">
        <strong>Räume</strong>
        <button @click="selectAllKinds">alle</button>
        <button @click="selectNoKinds">nur lobby</button>
      </div>
      <div class="filter__chips">
        <button
          v-for="k in allKinds"
          :key="k"
          :class="['chip', { 'chip--off': selectedKinds.size > 0 && !selectedKinds.has(k) }]"
          @click="toggleKind(k)"
        >
          {{ k }}
        </button>
      </div>
    </section>

    <div ref="host" class="showroom__canvas"></div>

    <section v-if="showRawAssets" class="showroom__raw">
      <h2>Roh-Sprites · {{ assetEntries.length }} Dateien</h2>
      <p class="showroom__raw-hint">
        Direktes PNG auf transparentem Schachbrett-Hintergrund · 1:1 oben, 2× unten.
        Familie · Rolle · Variante steht unter jedem Asset.
      </p>
      <div
        v-for="[family, list] in assetsByFamily"
        :key="family"
        class="raw-family"
      >
        <h3>{{ family }} <span class="muted">({{ list.length }})</span></h3>
        <div class="raw-grid">
          <figure
            v-for="entry in list"
            :key="entry.url"
            class="raw-cell"
          >
            <div class="raw-cell__previews">
              <div class="raw-cell__check raw-cell__check--1x">
                <img :src="entry.url" :alt="`${entry.role}_${entry.variant}`" />
              </div>
              <div class="raw-cell__check raw-cell__check--2x">
                <img :src="entry.url" :alt="`${entry.role}_${entry.variant}`" />
              </div>
            </div>
            <figcaption>
              <strong>{{ entry.role }}</strong>
              <span class="muted">_{{ entry.variant }}</span>
            </figcaption>
          </figure>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.showroom {
  min-height: 100vh;
  background: #0e1118;
  color: #f5f5f0;
  font-family: system-ui, sans-serif;
  padding-bottom: 80px;
}

.showroom__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 32px;
  border-bottom: 1px solid #1c2230;
  background: rgba(10, 14, 28, 0.78);
  backdrop-filter: blur(8px);
  position: sticky;
  top: 0;
  z-index: 10;
}

.showroom__title {
  font-size: 16px;
  font-weight: 600;
  letter-spacing: 0.04em;
}

.showroom__badge {
  display: inline-block;
  padding: 2px 8px;
  margin-right: 10px;
  background: #f5c451;
  color: #0e1118;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.1em;
}

.showroom__back {
  color: #c8d0e0;
  text-decoration: none;
  font-size: 13px;
}
.showroom__back:hover {
  color: #f5c451;
}

.showroom__controls {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 16px 24px;
  padding: 16px 32px;
  border-bottom: 1px solid #1c2230;
}

.control {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.control label {
  font-size: 12px;
  color: #a8b0c0;
}
.control input[type="range"] {
  width: 100%;
  accent-color: #f5c451;
}
.control--toggles {
  gap: 8px;
}
.toggle {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: #c8d0e0;
  cursor: pointer;
}
.toggle input {
  accent-color: #f5c451;
}

.showroom__filter {
  padding: 12px 32px;
  border-bottom: 1px solid #1c2230;
}
.filter__head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 8px;
  font-size: 13px;
}
.filter__head button {
  background: transparent;
  border: 1px solid #1c2230;
  color: #c8d0e0;
  padding: 2px 10px;
  font-size: 11px;
  border-radius: 4px;
  cursor: pointer;
}
.filter__head button:hover {
  border-color: #f5c451;
  color: #f5c451;
}
.filter__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.chip {
  background: #1c2230;
  border: 1px solid transparent;
  color: #c8d0e0;
  padding: 3px 8px;
  font-size: 11px;
  border-radius: 4px;
  cursor: pointer;
  font-family: inherit;
}
.chip:hover {
  border-color: #f5c451;
}
.chip--off {
  opacity: 0.32;
}

.showroom__canvas {
  width: 100%;
  height: 80vh;
  overflow: auto;
  border-bottom: 1px solid #1c2230;
}

.showroom__raw {
  padding: 24px 32px;
}
.showroom__raw h2 {
  font-size: 18px;
  margin: 0 0 4px;
}
.showroom__raw-hint {
  color: #8088a0;
  font-size: 12px;
  margin: 0 0 24px;
}

.raw-family {
  margin-bottom: 32px;
}
.raw-family h3 {
  font-size: 14px;
  color: #f5c451;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  margin: 0 0 12px;
  border-bottom: 1px solid #1c2230;
  padding-bottom: 4px;
}
.muted {
  color: #6a7388;
  font-weight: 400;
}

.raw-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 14px;
}

.raw-cell {
  margin: 0;
  background: #14181f;
  border: 1px solid #1c2230;
  border-radius: 6px;
  padding: 10px;
}

.raw-cell__previews {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  margin-bottom: 8px;
}

/* Pale checkerboard so transparent edges of the PNG are obvious. */
.raw-cell__check {
  background-color: #2a2e36;
  background-image:
    linear-gradient(45deg, #1e222a 25%, transparent 25%),
    linear-gradient(-45deg, #1e222a 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, #1e222a 75%),
    linear-gradient(-45deg, transparent 75%, #1e222a 75%);
  background-size: 12px 12px;
  background-position: 0 0, 0 6px, 6px -6px, -6px 0;
  border-radius: 3px;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 64px;
  overflow: hidden;
  padding: 4px;
}
.raw-cell__check--1x img {
  image-rendering: auto;
  max-width: 100%;
  max-height: 80px;
}
.raw-cell__check--2x img {
  /* nearest-neighbor for the pixel-art-ish aesthetic — reveals jaggies */
  image-rendering: pixelated;
  max-width: 100%;
  max-height: 80px;
  transform: scale(2);
  transform-origin: center;
}

.raw-cell figcaption {
  font-size: 11px;
  color: #c8d0e0;
  text-align: center;
  display: flex;
  justify-content: center;
  gap: 4px;
}
</style>
