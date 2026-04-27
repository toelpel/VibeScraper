<script setup lang="ts">
import { computed, onMounted, onUnmounted, watch } from "vue";
import ActionRail from "../components/ActionRail.vue";
import AudioToggle from "../components/AudioToggle.vue";
import BuildMenu from "../components/BuildMenu.vue";
import ClockHud from "../components/ClockHud.vue";
import EndgameModal from "../components/EndgameModal.vue";
import EventsHud from "../components/EventsHud.vue";
import HelpModal from "../components/HelpModal.vue";
import Mode3DCanvas from "../components/Mode3DCanvas.vue";
import NewsTicker from "../components/NewsTicker.vue";
import PersonDetail from "../components/PersonDetail.vue";
import PulseBar from "../components/PulseBar.vue";
import QuestsPanel from "../components/QuestsPanel.vue";
import RivalsPanel from "../components/RivalsPanel.vue";
import RoomDetail from "../components/RoomDetail.vue";
import StatusBar from "../components/StatusBar.vue";
import TechTreePanel from "../components/TechTreePanel.vue";
import TenantsPanel from "../components/TenantsPanel.vue";
import Toasts from "../components/Toasts.vue";
import TowerCanvas from "../components/TowerCanvas.vue";
import TutorialOverlay from "../components/TutorialOverlay.vue";
import VisualOptionsHud from "../components/VisualOptionsHud.vue";
import DemandHud from "../components/DemandHud.vue";
import { useAudioStore } from "../stores/audio.js";
import { useUiStore } from "../stores/ui.js";
import { api } from "../lib/api.js";
import { useClockStore } from "../stores/clock.js";
import { useGameStore } from "../stores/game.js";
import { useSessionStore } from "../stores/session.js";

import { computeVibe, hourOfDay, isWeekend } from "@vibescraper/shared";

const game = useGameStore();
const session = useSessionStore();
const clock = useClockStore();
const ui = useUiStore();
const audio = useAudioStore();

// Push game state into the audio engine so the track scorer can adapt
// (morning/day/evening/night, weekend, vibe, stars, active emergencies).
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

// Win-state: open the endgame modal exactly once when the player's first
// wedding completes (state.completedAt flips from null to a tick value).
// Loading a save that's already completed shouldn't re-open the modal —
// `resetEndgameAck` is called on save load, and we only show when it's still
// null and `completedAt` is set.
watch(
  () => game.state.completedAt,
  (now, prev) => {
    if (now != null && prev == null) {
      ui.showEndgame();
    }
  },
  { immediate: false },
);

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
    if (ui.activeTopPanel) ui.closeTopPanel();
    else build.select(null);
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
  // Switch the audio engine into the in-game pool (adaptive) — if it's
  // already playing a menu theme, it'll crossfade.
  audio.setCategory("game");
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
</script>

<template>
  <div :class="['app-shell', { 'app-shell--build-collapsed': ui.buildMenuCollapsed }]">
    <Mode3DCanvas v-if="ui.visualOptions.mode3d" />
    <TowerCanvas v-else />

    <!-- Top-left: tower identity + finances -->
    <StatusBar />

    <!-- Top-center: clock + speed -->
    <ClockHud />

    <!-- Top-center under clock: vital-signs strip (Menschen · Charakter · Pendelzeit) -->
    <PulseBar />

    <!-- Top-right (offset to clear build menu): unified action rail with dropdowns -->
    <ActionRail />
    <TenantsPanel />
    <QuestsPanel />
    <AudioToggle />

    <!-- Right edge: build menu (always-visible rail or expanded panel) -->
    <BuildMenu />

    <!-- Bottom area -->
    <NewsTicker />
    <EventsHud />
    <DemandHud />
    <VisualOptionsHud />
    <RivalsPanel />

    <!-- Floating panels & modals -->
    <Toasts />
    <PersonDetail />
    <RoomDetail />
    <HelpModal />
    <TechTreePanel />
    <TutorialOverlay />
    <EndgameModal v-if="ui.endgameVisible" />
  </div>
</template>

