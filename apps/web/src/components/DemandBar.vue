<script setup lang="ts">
/**
 * DemandBar — RCI-style category-pressure HUD.
 *
 * Two layouts share the same data:
 *   • desktop (default): vertical stack with a per-category bidirectional bar.
 *     Bars grow LEFT (cool blue) when over-supplied and RIGHT (warm) when
 *     more rooms are needed. Same density as the existing right-stack chips.
 *   • mobile (`mode="horizontal"`): 4 cells in a single row. Each cell shows
 *     icon + short label + a vertical-ish indicator + status. Fits easily
 *     below MobileTopBar without crowding the canvas.
 *
 * Clicking a row/cell with non-trivial demand pre-selects a buildable room
 * from that category — the best one the player has unlocked.
 */
import {
  computeDemandPressure,
  isRoomUnlocked,
  type DemandPressureItem,
  type RoomKind,
} from "@vibescraper/shared";
import { computed } from "vue";
import { useBuildStore } from "../stores/build.js";
import { useGameStore } from "../stores/game.js";
import { ROOM_DISPLAY } from "../data/room-display.js";

const props = withDefaults(
  defineProps<{ mode?: "desktop" | "horizontal" }>(),
  { mode: "desktop" },
);

const game = useGameStore();
const build = useBuildStore();

const items = computed<DemandPressureItem[]>(() => computeDemandPressure(game.state));

/** Pick the first suggested room kind that's actually unlocked for the player. */
function pickBuildable(item: DemandPressureItem): RoomKind | null {
  const unlocked = game.state.unlockedNodes ?? [];
  for (const k of item.suggested) {
    if (isRoomUnlocked(unlocked, k)) return k;
  }
  return item.suggested[0] ?? null;
}

function onClick(item: DemandPressureItem) {
  if (item.pressure < 25) return;
  const k = pickBuildable(item);
  if (k) build.select(k);
}

function levelLabel(level: DemandPressureItem["level"]): string {
  switch (level) {
    case "urgent": return "Dringend";
    case "demand": return "Bedarf";
    case "balanced": return "Stabil";
    case "surplus": return "Überfluss";
  }
}

function suggestionLabel(item: DemandPressureItem): string {
  const k = pickBuildable(item);
  if (!k) return "—";
  return ROOM_DISPLAY[k]?.label ?? k;
}
</script>

<template>
  <!-- ────────────── DESKTOP / vertical layout ────────────── -->
  <section
    v-if="props.mode === 'desktop'"
    class="demand-bar"
    aria-label="Bedarf nach Kategorie"
  >
    <header class="demand-bar__head">
      <span class="demand-bar__head-icon">📊</span>
      <span class="demand-bar__head-label">Bedarf · Bauliche Anforderungen</span>
    </header>
    <ul class="demand-bar__list">
      <li
        v-for="item in items"
        :key="item.category"
        :class="[
          'demand-bar__row',
          `demand-bar__row--${item.level}`,
          { 'demand-bar__row--clickable': item.pressure >= 25 },
        ]"
        :style="{ '--cat-color': item.color }"
        :title="`${item.label}: ${item.detail}\n→ ${suggestionLabel(item)} bauen`"
        @click="onClick(item)"
      >
        <span class="demand-bar__icon" aria-hidden="true">{{ item.icon }}</span>
        <span class="demand-bar__label">{{ item.label }}</span>
        <div
          class="demand-bar__track"
          role="meter"
          :aria-valuemin="-100"
          :aria-valuemax="100"
          :aria-valuenow="item.pressure"
          :aria-label="`${item.label}: ${levelLabel(item.level)}`"
        >
          <div class="demand-bar__zero" aria-hidden="true"></div>
          <div
            v-if="item.pressure < 0"
            class="demand-bar__fill demand-bar__fill--neg"
            :style="{ width: `${Math.min(50, item.magnitude / 2)}%` }"
          ></div>
          <div
            v-else
            class="demand-bar__fill demand-bar__fill--pos"
            :style="{ width: `${Math.min(50, item.magnitude / 2)}%` }"
          ></div>
        </div>
        <span :class="['demand-bar__status', `demand-bar__status--${item.level}`]">
          {{ levelLabel(item.level) }}
        </span>
      </li>
    </ul>
  </section>

  <!-- ────────────── MOBILE / horizontal strip ────────────── -->
  <section v-else class="demand-strip" aria-label="Bedarf nach Kategorie">
    <button
      v-for="item in items"
      :key="item.category"
      :class="[
        'demand-strip__cell',
        `demand-strip__cell--${item.level}`,
        { 'demand-strip__cell--clickable': item.pressure >= 25 },
      ]"
      :style="{ '--cat-color': item.color }"
      :title="`${item.label}: ${item.detail}`"
      @click="onClick(item)"
    >
      <div class="demand-strip__top">
        <span class="demand-strip__icon" aria-hidden="true">{{ item.icon }}</span>
        <span class="demand-strip__label">{{ item.label }}</span>
      </div>
      <div
        class="demand-strip__track"
        role="meter"
        :aria-valuemin="-100"
        :aria-valuemax="100"
        :aria-valuenow="item.pressure"
        :aria-label="`${item.label}: ${levelLabel(item.level)}`"
      >
        <div class="demand-strip__zero" aria-hidden="true"></div>
        <div
          v-if="item.pressure < 0"
          class="demand-strip__fill demand-strip__fill--neg"
          :style="{ width: `${Math.min(50, item.magnitude / 2)}%` }"
        ></div>
        <div
          v-else
          class="demand-strip__fill demand-strip__fill--pos"
          :style="{ width: `${Math.min(50, item.magnitude / 2)}%` }"
        ></div>
      </div>
      <div :class="['demand-strip__status', `demand-strip__status--${item.level}`]">
        {{ levelLabel(item.level) }}
      </div>
    </button>
  </section>
</template>

<style scoped>
/* Compact desktop layout: a 2×2 grid of icon + label + bar. The verbose
   header and the per-row status word made this panel a 150px block parked
   on top of the tower; the bar colour already says "urgent" or "surplus",
   and the tooltip carries the detail. */
.demand-bar .demand-bar__head { display: none; }
.demand-bar .demand-bar__list {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px 8px;
}
.demand-bar .demand-bar__row {
  grid-template-columns: 16px 46px 1fr auto;
  gap: 5px;
  padding: 3px 4px;
}
/* The word only where it asks for action; "stabil"/"Überfluss" stay silent. */
.demand-bar .demand-bar__status { display: none; font-size: 8px; letter-spacing: 0.04em; min-width: 0; text-align: right; }
.demand-bar .demand-bar__status--urgent,
.demand-bar .demand-bar__status--demand { display: block; }
.demand-bar .demand-bar__track { height: 8px; }

/* ────────────── Desktop / vertical ────────────── */
.demand-bar {
  pointer-events: auto;
  font-family: var(--font-body);
  background: var(--surf-1);
  border: 1px solid var(--gold-line);
  border-radius: var(--r-md);
  backdrop-filter: blur(var(--blur-soft));
  -webkit-backdrop-filter: blur(var(--blur-soft));
  box-shadow: var(--shadow-1);
  padding: 8px 10px;
  width: 280px;
  user-select: none;
}

.demand-bar__head {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--c-text-dim);
  padding-bottom: 6px;
  margin-bottom: 6px;
  border-bottom: 1px solid rgba(245, 196, 81, 0.10);
}
.demand-bar__head-icon { font-size: 12px; }

.demand-bar__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.demand-bar__row {
  display: grid;
  grid-template-columns: 18px 60px 1fr 64px;
  align-items: center;
  gap: 8px;
  padding: 4px 6px;
  border-radius: 6px;
  transition: background 140ms ease, transform 140ms ease;
  cursor: default;
}
.demand-bar__row--clickable { cursor: pointer; }
.demand-bar__row--clickable:hover { background: rgba(245, 196, 81, 0.06); }
.demand-bar__row--clickable:active { transform: translateY(1px); }

.demand-bar__icon {
  font-size: 14px;
  text-align: center;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.4));
}
.demand-bar__label {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.03em;
  color: var(--c-text);
}

.demand-bar__track {
  position: relative;
  height: 12px;
  background: rgba(255, 255, 255, 0.04);
  border-radius: 4px;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.06);
}
.demand-bar__zero {
  position: absolute;
  top: 1px;
  bottom: 1px;
  left: 50%;
  width: 1px;
  background: rgba(245, 196, 81, 0.45);
  transform: translateX(-0.5px);
  z-index: 1;
}
.demand-bar__fill {
  position: absolute;
  top: 0;
  bottom: 0;
  border-radius: 3px;
  transition: width 380ms cubic-bezier(0.22, 1, 0.36, 1);
}
.demand-bar__fill--neg {
  right: 50%;
  background: linear-gradient(90deg, rgba(111, 168, 214, 0.5), rgba(111, 168, 214, 0.85));
  box-shadow: inset 0 0 6px rgba(111, 168, 214, 0.3);
}
.demand-bar__fill--pos {
  left: 50%;
  background: linear-gradient(90deg, var(--cat-color, #f5c451) 0%, color-mix(in srgb, var(--cat-color, #f5c451) 60%, white 0%) 100%);
  box-shadow: inset 0 0 6px rgba(255, 255, 255, 0.18);
}
.demand-bar__row--urgent .demand-bar__fill--pos {
  background: linear-gradient(90deg, #ff9d6a 0%, #e8615a 100%);
  box-shadow: 0 0 6px rgba(232, 97, 90, 0.45), inset 0 0 6px rgba(255, 255, 255, 0.18);
  animation: demand-pulse 1.6s ease-in-out infinite;
}

@keyframes demand-pulse {
  0%, 100% { filter: brightness(1); }
  50% { filter: brightness(1.3); }
}

.demand-bar__status {
  font-family: var(--font-mono, "JetBrains Mono", monospace);
  font-size: 9px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  text-align: right;
  color: var(--c-text-dim);
}
.demand-bar__status--urgent { color: #ff9d6a; font-weight: 700; }
.demand-bar__status--demand { color: #f5c451; }
.demand-bar__status--balanced { color: var(--c-good); }
.demand-bar__status--surplus { color: #6fa8d6; }

/* ────────────── Mobile / horizontal strip ────────────── */
.demand-strip {
  pointer-events: auto;
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
  padding: 6px;
  background: var(--surf-1);
  border: 1px solid var(--gold-line);
  border-radius: 12px;
  backdrop-filter: blur(var(--blur-soft));
  -webkit-backdrop-filter: blur(var(--blur-soft));
  box-shadow: var(--shadow-1);
  font-family: var(--font-body);
  user-select: none;
}
.demand-strip__cell {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 4px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.06);
  border-left: 3px solid rgba(255, 255, 255, 0.08);
  border-radius: 8px;
  text-align: left;
  color: inherit;
  cursor: default;
  transition: background 140ms ease, transform 140ms ease;
  min-width: 0;
}
.demand-strip__cell--clickable { cursor: pointer; }
.demand-strip__cell--clickable:active {
  background: rgba(245, 196, 81, 0.08);
  transform: translateY(1px);
}
.demand-strip__cell--urgent { border-left-color: #e8615a; }
.demand-strip__cell--demand { border-left-color: #f5c451; }
.demand-strip__cell--balanced { border-left-color: #9de6a8; }
.demand-strip__cell--surplus { border-left-color: #6fa8d6; }

.demand-strip__top {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}
.demand-strip__icon {
  font-size: 12px;
  flex-shrink: 0;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.4));
}
.demand-strip__label {
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--c-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.demand-strip__track {
  position: relative;
  height: 8px;
  background: rgba(255, 255, 255, 0.04);
  border-radius: 3px;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.06);
}
.demand-strip__zero {
  position: absolute;
  top: 1px;
  bottom: 1px;
  left: 50%;
  width: 1px;
  background: rgba(245, 196, 81, 0.5);
  transform: translateX(-0.5px);
  z-index: 1;
}
.demand-strip__fill {
  position: absolute;
  top: 0;
  bottom: 0;
  border-radius: 2px;
  transition: width 380ms cubic-bezier(0.22, 1, 0.36, 1);
}
.demand-strip__fill--neg {
  right: 50%;
  background: linear-gradient(90deg, rgba(111, 168, 214, 0.5), rgba(111, 168, 214, 0.9));
}
.demand-strip__fill--pos {
  left: 50%;
  background: linear-gradient(90deg, var(--cat-color, #f5c451) 0%, color-mix(in srgb, var(--cat-color, #f5c451) 65%, white 0%) 100%);
}
.demand-strip__cell--urgent .demand-strip__fill--pos {
  background: linear-gradient(90deg, #ff9d6a 0%, #e8615a 100%);
  box-shadow: 0 0 6px rgba(232, 97, 90, 0.45);
  animation: demand-pulse 1.6s ease-in-out infinite;
}

.demand-strip__status {
  font-family: var(--font-mono, "JetBrains Mono", monospace);
  font-size: 8px;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--c-text-dim);
  text-align: right;
}
.demand-strip__status--urgent { color: #ff9d6a; font-weight: 700; }
.demand-strip__status--demand { color: #f5c451; }
.demand-strip__status--balanced { color: var(--c-good); }
.demand-strip__status--surplus { color: #6fa8d6; }

/* Tighter still on very narrow phones */
@media (max-width: 380px) {
  .demand-strip__label { font-size: 9px; }
  .demand-strip__status { font-size: 7px; }
  .demand-strip__cell { padding: 5px 3px; }
}
</style>
