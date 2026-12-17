<script setup lang="ts">
/**
 * StatusBar — top-left status banner showing tower identity + finances.
 *
 * One unified chip with: Title · Stars · Cash · Income · Tech · Menu.
 * Replaces the previous inline `.hud` block in GameScreen.vue and removes
 * the duplicated commute time (which now lives in PulseBar).
 */
import {
  computeEventModifiers,
  applyScenarioIncome,
  STAR_GATES,
  TECH_BRANCH_META,
  TECH_NODES,
  totalOccupancyFromState,
  computeIncomeForTick,
  computeRoomFill,
  computeSynergies,
  computeTechModifiers,
} from "@vibescraper/shared";
import { computed } from "vue";
import { ROOM_DISPLAY } from "../data/room-display.js";
import { saveDb as api } from "../lib/save-db.js";
import { useClockStore } from "../stores/clock.js";
import { useGameStore } from "../stores/game.js";
import { useSessionStore } from "../stores/session.js";
import { useUiStore } from "../stores/ui.js";
import Tooltip from "./Tooltip.vue";

const game = useGameStore();
const session = useSessionStore();
const clock = useClockStore();
const ui = useUiStore();

/**
 * What the next star still needs — the same gate `evaluateProgression`
 * checks, so the tooltip can never promise something the sim won't honour.
 */
const nextGate = computed(() => STAR_GATES.find((g) => g.stars === game.state.stars + 1) ?? null);
const peopleNow = computed(() => totalOccupancyFromState(game.state).people);
const gateRatio = computed(() => {
  const gate = nextGate.value;
  if (!gate) return 1;
  const kinds = new Set(game.state.rooms.map((r) => r.kind));
  const parts = [Math.min(1, peopleNow.value / gate.peopleMin), ...gate.requiresKinds.map((k) => (kinds.has(k) ? 1 : 0))];
  return parts.reduce((a, b) => a + b, 0) / parts.length;
});
const starTitle = computed(() => {
  const gate = nextGate.value;
  if (!gate) return "5 von 5 Sternen";
  const kinds = new Set(game.state.rooms.map((r) => r.kind));
  const rooms = gate.requiresKinds
    .map((k) => `${ROOM_DISPLAY[k]?.label ?? k} ${kinds.has(k) ? "✓" : "fehlt"}`)
    .join(" · ");
  return `${gate.stars}★: ${Math.min(peopleNow.value, gate.peopleMin)}/${gate.peopleMin} Menschen · ${rooms}`;
});

const cashFormatted = computed(() => `$${game.state.cash.toLocaleString("en-US")}`);
const synergies = computed(() => computeSynergies(game.state.rooms));
const techMods = computed(() => computeTechModifiers(game.state.unlockedNodes ?? []));
const eventMods = computed(() =>
  computeEventModifiers(game.state.events ?? [], game.state.tick),
);
const incomeNet = computed(() =>
  applyScenarioIncome(
    computeIncomeForTick(
      game.state.rooms,
      game.state.tick,
      synergies.value,
      techMods.value,
      eventMods.value,
      computeRoomFill(game.state),
    ),
    game.state.scenario?.rules,
  ),
);
const incomeFormatted = computed(() => {
  const v = incomeNet.value;
  const sign = v >= 0 ? "+" : "−";
  return `${sign}$${Math.abs(v).toLocaleString("en-US")}/min`;
});
const incomePositive = computed(() => incomeNet.value >= 0);
const techPoints = computed(() => game.state.techPoints ?? 0);

async function onBack() {
  clock.pause();
  if (session.activeSaveId != null) {
    try {
      // Final flush before leaving. We deliberately skip If-Match here: the
      // user has explicitly chosen to leave the game, so taking their copy
      // is the right behavior even if another tab raced ahead.
      const res = await api.updateSave(session.activeSaveId, game.state);
      session.setEtag(res.etag ?? null);
    } catch {
      /* ignore: user keeps ≤20s of progress */
    }
  }
  session.backToStart();
}

function onBackup() {
  const payload = {
    name: session.activeSaveName ?? "tower",
    state: game.state,
    exportedAt: new Date().toISOString(),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const safeName = (session.activeSaveName ?? "tower").replace(/[^a-z0-9-_]+/gi, "_");
  const stamp = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `${safeName}-${stamp}.vibescraper.json`;
  a.click();
  URL.revokeObjectURL(url);
}
</script>

<template>
  <header class="status-bar">
    <div class="status-bar__brand">
      <span class="status-bar__title">{{ session.activeSaveName ?? "VibeScraper" }}</span>
      <strong class="status-bar__stars" :title="starTitle">
        <span
          v-for="n in 5"
          :key="n"
          :class="['status-bar__star', n <= game.state.stars ? 'status-bar__star--on' : 'status-bar__star--off']"
        >★</span>
        <!-- Progress toward the next star, visible without hovering. -->
        <span v-if="nextGate" class="status-bar__gate" aria-hidden="true">
          <i :style="{ width: `${gateRatio * 100}%` }"></i>
        </span>
      </strong>
    </div>

    <div class="status-bar__divider"></div>

    <div class="status-bar__stat">
      <small>Kasse</small>
      <strong class="status-bar__cash">{{ cashFormatted }}</strong>
    </div>

    <div class="status-bar__stat">
      <small>Bilanz</small>
      <strong :class="['status-bar__income', incomePositive ? 'status-bar__income--good' : 'status-bar__income--bad']">
        {{ incomeFormatted }}
      </strong>
    </div>

    <div class="status-bar__divider"></div>

    <Tooltip placement="bottom" key-hint="T">
      <template #content>
        <strong>Tech-Tree</strong>
        <p v-if="techPoints > 0"><b style="color: var(--c-accent)">{{ techPoints }} TP verfügbar</b> — neue Räume und Boni freischalten.</p>
        <p v-else>{{ TECH_NODES.length }} Knoten in {{ Object.keys(TECH_BRANCH_META).length }} Zweigen. Tech-Punkte verdienst du mit Zielen und Stern-Aufstiegen.</p>
      </template>
      <button
        class="status-bar__tech"
        :class="{ 'status-bar__tech--has-points': techPoints > 0 }"
        @click="ui.toggleTechTree()"
      >
        <span class="status-bar__tech-icon">⚛</span>
        <span class="status-bar__tech-label">Tech</span>
        <span class="status-bar__tech-points">{{ techPoints }}</span>
      </button>
    </Tooltip>

    <Tooltip placement="bottom" text="Lädt eine JSON-Sicherung des aktuellen Towers herunter (Backup für Browser-Wechsel)">
      <button class="status-bar__menu" @click="onBackup">
        <span>⤓</span>
        <span class="status-bar__menu-label">Backup</span>
      </button>
    </Tooltip>

    <Tooltip placement="bottom" text="Speichert und kehrt zum Hauptmenü zurück">
      <button class="status-bar__menu" @click="onBack">
        <span>⟵</span>
        <span class="status-bar__menu-label">Menü</span>
      </button>
    </Tooltip>
  </header>
</template>

<style scoped>
.status-bar__stars { position: relative; padding-bottom: 5px; }
.status-bar__gate {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2px;
  border-radius: 1px;
  background: rgba(255, 255, 255, 0.1);
  overflow: hidden;
}
.status-bar__gate i {
  display: block;
  height: 100%;
  background: var(--c-accent);
  transition: width 600ms var(--ease-out-fancy);
}

.status-bar {
  position: absolute;
  top: var(--edge);
  left: var(--edge);
  display: flex;
  align-items: stretch;
  gap: 0;
  padding: 6px;
  background: var(--surf-1);
  border: 1px solid var(--gold-line);
  border-radius: var(--r-md);
  backdrop-filter: blur(var(--blur-soft));
  -webkit-backdrop-filter: blur(var(--blur-soft));
  box-shadow: var(--shadow-1);
  font-variant-numeric: tabular-nums;
  user-select: none;
  z-index: 5;
}
.status-bar__brand {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 3px;
  padding: 4px 14px 4px 12px;
}
.status-bar__title {
  font-family: var(--font-display);
  letter-spacing: 0.18em;
  font-size: 12px;
  color: var(--c-accent);
  text-shadow: 0 0 14px rgba(245, 196, 81, 0.18);
  line-height: 1;
  max-width: 190px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.status-bar__stars {
  letter-spacing: 0.1em;
  font-size: 12px;
  line-height: 1;
}
.status-bar__star--on {
  color: var(--c-accent);
  text-shadow: 0 0 6px rgba(245, 196, 81, 0.55);
}
.status-bar__star--off { color: rgba(255, 255, 255, 0.18); }

.status-bar__divider {
  width: 1px;
  background: var(--line-soft);
  margin: 6px 0;
}
.status-bar__stat {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 1px;
  padding: 4px 16px;
  line-height: 1.05;
}
.status-bar__stat small {
  font-size: 9px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--c-text-mute);
}
.status-bar__stat strong {
  font-size: 14px;
  font-family: var(--font-mono);
  letter-spacing: 0.02em;
}
.status-bar__income--good { color: var(--c-good); }
.status-bar__income--bad { color: var(--c-danger); }

.status-bar__tech {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 12px;
  margin: 4px 4px 4px 0;
  background: transparent;
  border: 1px solid var(--gold-line);
  color: var(--c-text);
  border-radius: var(--r-sm);
  font-size: 11px;
  letter-spacing: 0.05em;
  cursor: pointer;
  transition: all 180ms var(--ease-out-fancy);
}
.status-bar__tech:hover {
  background: var(--gold-fill);
  border-color: var(--gold-line-strong);
}
.status-bar__tech-icon {
  font-size: 13px;
  color: var(--c-accent);
  filter: drop-shadow(0 0 4px rgba(245, 196, 81, 0.4));
}
.status-bar__tech-label {
  font-size: 9px;
  text-transform: uppercase;
  letter-spacing: 0.18em;
  color: var(--c-text-mute);
}
.status-bar__tech-points {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--c-accent);
  min-width: 14px;
  text-align: right;
}
.status-bar__tech--has-points {
  border-color: var(--gold-line-strong);
  background: var(--gold-fill);
  box-shadow: var(--gold-glow-soft);
  animation: tech-pulse 2.4s ease-in-out infinite;
}
@keyframes tech-pulse {
  0%, 100% { box-shadow: 0 0 14px -6px rgba(245, 196, 81, 0.35); }
  50% { box-shadow: 0 0 22px -4px rgba(245, 196, 81, 0.55); }
}

.status-bar__menu {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 12px;
  margin: 4px 0;
  background: transparent;
  border: 1px solid transparent;
  color: var(--c-text-mute);
  border-radius: var(--r-sm);
  font-size: 11px;
  letter-spacing: 0.06em;
  cursor: pointer;
  transition: all 180ms var(--ease-out-fancy);
}
.status-bar__menu:hover {
  color: var(--c-text);
  background: rgba(255, 255, 255, 0.05);
}
.status-bar__menu-label {
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.18em;
}
@media (max-width: 1500px) {
  .status-bar__title { max-width: 130px; }
  .status-bar__stat { padding: 4px 10px; }
  .status-bar__menu-label { display: none; }
  .status-bar__menu { padding: 0 9px; }
}
</style>
