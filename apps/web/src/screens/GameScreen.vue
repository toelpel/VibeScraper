<script setup lang="ts">
import { computed, onMounted, onUnmounted, watch } from "vue";
import AudioToggle from "../components/AudioToggle.vue";
import BuildMenu from "../components/BuildMenu.vue";
import ClockHud from "../components/ClockHud.vue";
import DemandHud from "../components/DemandHud.vue";
import EventsHud from "../components/EventsHud.vue";
import HelpModal from "../components/HelpModal.vue";
import Mode3DCanvas from "../components/Mode3DCanvas.vue";
import NewsTicker from "../components/NewsTicker.vue";
import OccupancyHud from "../components/OccupancyHud.vue";
import PersonDetail from "../components/PersonDetail.vue";
import QuestsPanel from "../components/QuestsPanel.vue";
import RivalsPanel from "../components/RivalsPanel.vue";
import RoomDetail from "../components/RoomDetail.vue";
import TechTreePanel from "../components/TechTreePanel.vue";
import TenantsPanel from "../components/TenantsPanel.vue";
import Toasts from "../components/Toasts.vue";
import TowerCanvas from "../components/TowerCanvas.vue";
import TutorialOverlay from "../components/TutorialOverlay.vue";
import VibeIndicator from "../components/VibeIndicator.vue";
import VisualOptionsHud from "../components/VisualOptionsHud.vue";
import { useAudioStore } from "../stores/audio.js";
import { useUiStore } from "../stores/ui.js";
import { api } from "../lib/api.js";
import { useClockStore } from "../stores/clock.js";
import { useGameStore } from "../stores/game.js";
import { useSessionStore } from "../stores/session.js";

import { computeCommute, computeIncomeForTick, computeSynergies, computeTechModifiers, computeVibe, formatCommute, gradeLabel, hourOfDay, isWeekend } from "@vibescraper/shared";

const game = useGameStore();
const session = useSessionStore();
const clock = useClockStore();
const ui = useUiStore();
const audio = useAudioStore();

// Watch for new active fire events; play the alarm SFX once per fire.
const seenFireEventIds = new Set<string>();
watch(
  () => (game.state.events ?? []).filter((e) => e.kind === "fire").map((e) => e.id).join(","),
  () => {
    for (const e of game.state.events ?? []) {
      if (e.kind !== "fire") continue;
      if (seenFireEventIds.has(e.id)) continue;
      seenFireEventIds.add(e.id);
      audio.sfxFire();
    }
  },
);

// Celebration SFX whenever a quest/star is completed (effects store fires too).
let lastStars = game.state.stars;
watch(
  () => game.state.stars,
  (s) => {
    if (s > lastStars) audio.sfxCelebrate();
    lastStars = s;
  },
);
let lastQuestCount = (game.state.completedQuests ?? []).length;
watch(
  () => (game.state.completedQuests ?? []).length,
  (n) => {
    if (n > lastQuestCount) audio.sfxCelebrate();
    lastQuestCount = n;
  },
);
let lastRoomCount = game.state.rooms.length;
watch(
  () => game.state.rooms.length,
  (n) => {
    if (n > lastRoomCount) audio.sfxPlace();
    lastRoomCount = n;
  },
);

// Push game state into the audio engine so the track scorer can adapt
// (morning/day/evening/night, weekend, vibe, stars, active emergencies).
// We snapshot only what the scorer reads, so the watch fires sparingly.
const audioContextHints = computed(() => ({
  hour: hourOfDay(game.state.tick),
  isWeekend: isWeekend(game.state.tick),
  vibe: computeVibe(game.state.rooms).vibe,
  stars: game.state.stars,
  eventKinds: (game.state.events ?? []).map((e) => e.kind),
}));
watch(
  audioContextHints,
  (c) => audio.setContext(c),
  { immediate: true, deep: true },
);

const cashFormatted = computed(() => `$${game.state.cash.toLocaleString("en-US")}`);
const synergies = computed(() => computeSynergies(game.state.rooms));
const techMods = computed(() => computeTechModifiers(game.state.unlockedNodes ?? []));
const incomeFormatted = computed(() => {
  const v = computeIncomeForTick(game.state.rooms, game.state.tick, synergies.value, techMods.value);
  const sign = v >= 0 ? "+" : "−";
  return `${sign}$${Math.abs(v).toLocaleString("en-US")}/min`;
});
const incomePositive = computed(
  () => computeIncomeForTick(game.state.rooms, game.state.tick, synergies.value, techMods.value) >= 0,
);
const commuteStats = computed(() => computeCommute(game.state.rooms, game.state.persons));
const commuteTooltip =
  "Durchschnittliche Pendelzeit (Zuhause → Arbeitsplatz).\n" +
  "Aufzug: 6–16 min/Etage je nach Auslastung.\n" +
  "Treppe: 20 min/Etage. Ohne Schacht: 45 min/Etage.\n" +
  "Fußweg: 3 min/Zelle. Tipp: ein Schacht je ~6 Bewohner:innen.";
const commuteColors: Record<string, string> = {
  excellent: "#9de6a8",
  good: "#bfe6a8",
  ok: "#f5c451",
  bad: "#ff9a6a",
  terrible: "#e8615a",
};

let autosaveTimer: ReturnType<typeof setInterval> | null = null;

import { useBuildStore } from "../stores/build.js";

const build = useBuildStore();

function onGlobalKey(e: KeyboardEvent) {
  // Skip when typing in an input/textarea
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
  if (e.key === " ") {
    e.preventDefault();
    if (clock.speed === 0) clock.resume();
    else clock.pause();
  } else if (e.key === "Escape") {
    build.select(null);
  } else if (e.key === "1") clock.setSpeed(1);
  else if (e.key === "2") clock.setSpeed(3);
  else if (e.key === "3") clock.setSpeed(9);
  else if (e.key === "t" || e.key === "T") {
    e.preventDefault();
    ui.toggleTechTree();
  } else if (e.key === "m" || e.key === "M") {
    e.preventDefault();
    ui.toggleVisualOption("mood");
  }
}

onMounted(() => {
  clock.setSpeed(1);
  window.addEventListener("keydown", onGlobalKey);
  // Bootstrap WebAudio on the first user gesture so the ambient layer kicks in
  // organically without needing the player to click the audio toggle.
  const startAudioOnce = () => {
    audio.ensureStarted();
    window.removeEventListener("pointerdown", startAudioOnce);
    window.removeEventListener("keydown", startAudioOnce);
  };
  window.addEventListener("pointerdown", startAudioOnce, { once: true });
  window.addEventListener("keydown", startAudioOnce, { once: true });
  autosaveTimer = setInterval(() => {
    if (session.activeSaveId != null) {
      void api.updateSave(session.activeSaveId, game.state).catch(() => {});
    }
  }, 20_000);
});

onUnmounted(() => {
  window.removeEventListener("keydown", onGlobalKey);
  if (autosaveTimer) clearInterval(autosaveTimer);
  clock.pause();
});

async function onBack() {
  clock.pause();
  if (session.activeSaveId != null) {
    try {
      await api.updateSave(session.activeSaveId, game.state);
    } catch {
      // ignore — user will lose ≤20s of progress
    }
  }
  session.backToStart();
}
</script>

<template>
  <div class="app-shell">
    <Mode3DCanvas v-if="ui.visualOptions.mode3d" />
    <TowerCanvas v-else />
    <div class="hud">
      <span class="hud__title">
        {{ session.activeSaveName ?? "VibeScraper" }}
      </span>
      <div class="hud__stat">
        <small>Sterne</small>
        <strong class="hud__stars">
          <span
            v-for="n in 5"
            :key="n"
            :class="['hud__star', n <= game.state.stars ? 'hud__star--on' : 'hud__star--off']"
          >★</span>
        </strong>
      </div>
      <div class="hud__stat">
        <small>Kasse</small>
        <strong>{{ cashFormatted }}</strong>
      </div>
      <div class="hud__stat">
        <small>Einnahmen</small>
        <strong :class="incomePositive ? 'hud__stat--good' : 'hud__stat--bad'">
          {{ incomeFormatted }}
        </strong>
      </div>
      <div
        v-if="commuteStats.sampleSize > 0"
        class="hud__stat hud__stat--commute"
        :title="commuteTooltip"
      >
        <small>Pendelzeit</small>
        <div class="hud__stat-row">
          <strong :style="{ color: commuteColors[commuteStats.grade] }">
            {{ formatCommute(commuteStats.averageMinutes) }}
          </strong>
          <span
            class="hud__stat-grade"
            :style="{ color: commuteColors[commuteStats.grade] }"
          >{{ gradeLabel(commuteStats.grade) }}</span>
        </div>
      </div>
      <button
        class="hud__tech"
        :class="{ 'hud__tech--has-points': (game.state.techPoints ?? 0) > 0 }"
        @click="ui.toggleTechTree()"
        title="Tech-Tree öffnen (T)"
      >
        <span class="hud__tech-icon">⚛</span>
        <span class="hud__tech-label">Tech</span>
        <span class="hud__tech-points">{{ game.state.techPoints ?? 0 }}</span>
      </button>
      <button class="hud__back" @click="onBack">⟵ Menü</button>
    </div>
    <ClockHud />
    <AudioToggle />
    <OccupancyHud />
    <VibeIndicator />
    <NewsTicker />
    <EventsHud />
    <DemandHud />
    <VisualOptionsHud />
    <RivalsPanel />
    <Toasts />
    <PersonDetail />
    <RoomDetail />
    <TenantsPanel />
    <QuestsPanel />
    <HelpModal />
    <BuildMenu />
    <TechTreePanel />
    <TutorialOverlay />
  </div>
</template>

<style scoped>
.hud__tech {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  background: rgba(20, 26, 44, 0.6);
  border: 1px solid rgba(245, 196, 81, 0.22);
  color: rgba(245, 245, 240, 0.85);
  border-radius: 10px;
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0.04em;
  cursor: pointer;
  transition: all 200ms cubic-bezier(0.22, 1, 0.36, 1);
  margin-left: 4px;
}
.hud__tech:hover {
  border-color: rgba(245, 196, 81, 0.55);
  color: #f5c451;
  transform: translateY(-1px);
}
.hud__tech-icon {
  font-size: 14px;
  color: #f5c451;
  filter: drop-shadow(0 0 4px rgba(245, 196, 81, 0.4));
}
.hud__tech-label {
  text-transform: uppercase;
  letter-spacing: 0.16em;
  font-size: 10px;
  color: rgba(245, 245, 240, 0.65);
}
.hud__tech-points {
  font-family: var(--font-mono, "JetBrains Mono", monospace);
  font-size: 13px;
  color: #f5c451;
  min-width: 14px;
  text-align: right;
}
.hud__tech--has-points {
  border-color: rgba(245, 196, 81, 0.55);
  box-shadow: 0 0 18px -6px rgba(245, 196, 81, 0.45);
  animation: hud-tech-pulse 2.4s ease-in-out infinite;
}
@keyframes hud-tech-pulse {
  0%, 100% { box-shadow: 0 0 14px -6px rgba(245, 196, 81, 0.35); }
  50% { box-shadow: 0 0 22px -4px rgba(245, 196, 81, 0.55); }
}
</style>
