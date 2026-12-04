<script setup lang="ts">
import { computeDemand, type DemandItem } from "@vibescraper/shared";
import { computed, ref } from "vue";
import { useBuildStore } from "../stores/build.js";
import { useGameStore } from "../stores/game.js";
import { useUiStore } from "../stores/ui.js";
import { ROOM_DISPLAY } from "../data/room-display.js";

const game = useGameStore();
const build = useBuildStore();
const ui = useUiStore();
const expanded = ref(true);
// One card by default: the list used to cover a third of the tower. The
// most urgent hint is the one worth the space; the rest is a click away.
const showAll = ref(false);
const visibleDemands = computed(() => (showAll.value ? demands.value : demands.value.slice(0, 1)));

const demands = computed<DemandItem[]>(() => computeDemand(game.state));
const topDemand = computed(() => demands.value[0] ?? null);

function pickDemand(d: DemandItem) {
  if (d.suggestedRoomKind) {
    build.select(d.suggestedRoomKind);
  } else if (d.techNodeId) {
    // The room that would help is still locked — send the player to the
    // tech tree instead of selecting something they cannot place.
    ui.openTechTree();
  }
}

function cardTitle(d: DemandItem): string {
  if (d.suggestedRoomKind) return `Klick wählt «${ROOM_DISPLAY[d.suggestedRoomKind]?.label ?? d.suggestedRoomKind}» zum Bauen`;
  if (d.techNodeId) return "Klick öffnet den Tech-Tree";
  return "";
}

function priorityBadge(p: number): string {
  if (p >= 90) return "demand-hud__priority--urgent";
  if (p >= 70) return "demand-hud__priority--high";
  if (p >= 50) return "demand-hud__priority--medium";
  return "demand-hud__priority--low";
}
</script>

<template>
  <div v-if="demands.length > 0" class="demand-hud">
    <button
      class="demand-hud__head"
      :title="expanded ? 'Einklappen' : 'Aufklappen'"
      @click="expanded = !expanded"
    >
      <span class="demand-hud__head-icon">💡</span>
      <span class="demand-hud__head-label">Tipps</span>
      <span class="demand-hud__head-count">{{ demands.length }}</span>
      <span v-if="topDemand && !expanded" class="demand-hud__head-preview">
        · {{ topDemand.icon }} {{ topDemand.title }}
      </span>
      <span class="demand-hud__head-chevron">{{ expanded ? "▾" : "▸" }}</span>
    </button>
    <transition name="demand-fade">
      <ul v-if="expanded" class="demand-hud__list">
        <li
          v-for="d in visibleDemands"
          :key="d.id"
          class="demand-hud__card"
          :class="[priorityBadge(d.priority), { 'demand-hud__card--clickable': !!d.suggestedRoomKind || !!d.techNodeId }]"
          :title="cardTitle(d)"
          @click="pickDemand(d)"
        >
          <div class="demand-hud__card-icon">{{ d.icon }}</div>
          <div class="demand-hud__card-body">
            <div class="demand-hud__card-title">{{ d.title }}</div>
            <div class="demand-hud__card-text">{{ d.body }}</div>
            <div v-if="d.expectedGain" class="demand-hud__card-gain">
              ⇢ {{ d.expectedGain }}
            </div>
          </div>
        </li>
        <li v-if="demands.length > 1" class="demand-hud__more">
          <button @click="showAll = !showAll">
            {{ showAll ? "weniger zeigen" : `+${demands.length - 1} weitere Tipps` }}
          </button>
        </li>
      </ul>
    </transition>
  </div>
</template>

<style scoped>
.demand-hud__more { list-style: none; display: flex; justify-content: flex-end; }
.demand-hud__more button {
  padding: 3px 10px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line-mid);
  background: var(--surf-2);
  color: var(--c-text-dim);
  font-size: 10.5px;
  letter-spacing: 0.06em;
}
.demand-hud__more button:hover { color: var(--c-accent); border-color: var(--gold-line-strong); }

.demand-hud {
  /* Hosted inside `.bottom-right-stack` (GameScreen.vue), which owns the
     absolute positioning and stacks DemandHud + EventsHud as one column. */
  width: 280px;
  pointer-events: auto;
  font-family: var(--font-body);
  /* Head sits at the visual bottom; the list expands upward when opened. */
  display: flex;
  flex-direction: column-reverse;
  gap: 6px;
}
.demand-hud__head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  width: 100%;
  background: var(--surf-1);
  border: 1px solid var(--gold-line);
  border-radius: var(--r-md);
  color: var(--c-text);
  font-size: 11px;
  cursor: pointer;
  backdrop-filter: blur(var(--blur-soft));
  -webkit-backdrop-filter: blur(var(--blur-soft));
  box-shadow: var(--shadow-1);
  transition: all 150ms ease;
  text-align: left;
}
.demand-hud__head:hover {
  border-color: var(--gold-line-strong);
}
.demand-hud__head-icon {
  font-size: 14px;
}
.demand-hud__head-label {
  font-weight: 600;
  letter-spacing: 0.04em;
}
.demand-hud__head-count {
  background: var(--gold-fill-strong);
  color: var(--c-accent);
  padding: 1px 7px;
  border-radius: var(--r-pill);
  font-size: 10px;
  font-family: var(--font-mono);
}
.demand-hud__head-preview {
  font-size: 10px;
  color: var(--c-text-dim, #b8b8b0);
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.demand-hud__head-chevron {
  margin-left: auto;
  color: var(--c-text-dim, #b8b8b0);
  font-size: 10px;
}
.demand-hud__list {
  list-style: none;
  margin: 0 0 6px;
  padding: 8px;
  background: var(--surf-2);
  border: 1px solid var(--gold-line);
  border-radius: var(--r-md);
  backdrop-filter: blur(var(--blur-strong));
  -webkit-backdrop-filter: blur(var(--blur-strong));
  box-shadow: var(--shadow-2);
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 50vh;
  overflow-y: auto;
}
.demand-hud__card {
  display: flex;
  gap: 10px;
  padding: 8px 10px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.06);
  border-left-width: 3px;
  border-radius: 6px;
  cursor: default;
  transition: all 150ms ease;
}
.demand-hud__card--clickable {
  cursor: pointer;
}
.demand-hud__card--clickable:hover {
  background: rgba(245, 196, 81, 0.08);
  border-color: rgba(245, 196, 81, 0.4);
}
.demand-hud__card-icon {
  font-size: 18px;
  flex-shrink: 0;
  width: 20px;
  text-align: center;
}
.demand-hud__card-body {
  flex: 1;
  min-width: 0;
}
.demand-hud__card-title {
  font-size: 11px;
  font-weight: 600;
  color: #f5f5f0;
  margin-bottom: 2px;
}
.demand-hud__card-text {
  font-size: 10px;
  color: var(--c-text-dim, #b8b8b0);
  line-height: 1.35;
}
.demand-hud__card-gain {
  font-size: 9px;
  color: #9de6a8;
  font-family: var(--font-mono, "JetBrains Mono", monospace);
  margin-top: 4px;
  letter-spacing: 0.04em;
}
.demand-hud__priority--urgent { border-left-color: #e8615a; }
.demand-hud__priority--high { border-left-color: #ff9d6a; }
.demand-hud__priority--medium { border-left-color: #f5c451; }
.demand-hud__priority--low { border-left-color: #6fa8d6; }

.demand-fade-enter-active,
.demand-fade-leave-active {
  transition: opacity 200ms ease, transform 200ms cubic-bezier(0.22, 1, 0.36, 1);
}
.demand-fade-enter-from,
.demand-fade-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
</style>
