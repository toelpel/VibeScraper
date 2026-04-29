<script setup lang="ts">
import { computed, onMounted, onUnmounted, watch } from "vue";
import ActionRail from "../components/ActionRail.vue";
import AlbumPanel from "../components/AlbumPanel.vue";
import AudioToggle from "../components/AudioToggle.vue";
import BuildMenu from "../components/BuildMenu.vue";
import ClockHud from "../components/ClockHud.vue";
import EndgameModal from "../components/EndgameModal.vue";
import EventsHud from "../components/EventsHud.vue";
import HelpModal from "../components/HelpModal.vue";
import MiniStackMap from "../components/MiniStackMap.vue";
import NewsTicker from "../components/NewsTicker.vue";
import PersonDetail from "../components/PersonDetail.vue";
import PhotoMode from "../components/PhotoMode.vue";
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
import DemandBar from "../components/DemandBar.vue";
import MobileShell from "../components/mobile/MobileShell.vue";
import { useViewport } from "../composables/use-viewport.js";
import { useAudioStore } from "../stores/audio.js";
import { usePhotoStore } from "../stores/photo.js";
import { useUiStore } from "../stores/ui.js";
import { api, ConflictError } from "../lib/api.js";
import { useClockStore } from "../stores/clock.js";
import { useGameStore } from "../stores/game.js";
import { useSessionStore } from "../stores/session.js";

import { computeVibe, getHoliday, hourOfDay, isWeekend } from "@vibescraper/shared";
import { useEffectsStore } from "../stores/effects.js";
import { useToastStore } from "../stores/toasts.js";

const game = useGameStore();
const session = useSessionStore();
const clock = useClockStore();
const ui = useUiStore();
const audio = useAudioStore();
const fx = useEffectsStore();
const toasts = useToastStore();
const photo = usePhotoStore();
const { isMobile } = useViewport();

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
      // Auto-pin the wedding moment to the album.
      void photo.autoMemory({
        title: "Hochzeit · vollendet",
        blurb: "Der Turm hat seine erste Hochzeit gefeiert.",
        pinned: true,
      });
    }
  },
  { immediate: false },
);

// Auto-memory: snap a moment when the star tier ticks up. Pinned because
// these are run-defining beats.
watch(
  () => game.state.stars,
  (now, prev) => {
    if (now > prev) {
      void photo.autoMemory({
        title: `${now}★ erreicht`,
        blurb: "Sterntier-Aufstieg",
        pinned: true,
      });
    }
  },
);

// Auto-memory: snap a moment for each completed quest. Not pinned —
// quests are frequent enough that they shouldn't crowd the album.
watch(
  () => game.state.completedQuests?.length ?? 0,
  (now, prev) => {
    if (now > prev) {
      const newest = game.state.completedQuests?.[now - 1];
      if (newest) {
        void photo.autoMemory({
          title: `Quest · ${newest}`,
          blurb: "Auftrag erfüllt",
        });
      }
    }
  },
);

// Holiday detection — fire a toast + (for fireworks-worthy days) a sky-show
// the moment a calendar day starts. We sample at the start-of-day boundary
// (tick % 1440 === 0) so the player gets one announcement per holiday.
const lastHolidayId = { value: "" as string };
watch(
  () => game.state.tick,
  (tick) => {
    if (tick % 60 !== 0) return; // sample hourly to keep this cheap
    const holiday = getHoliday(tick);
    const id = holiday ? `${holiday.id}@${Math.floor(tick / 1440)}` : "";
    if (id === lastHolidayId.value) return;
    lastHolidayId.value = id;
    if (holiday) {
      toasts.push({
        kind: "celebrate",
        title: holiday.label,
        message: holiday.blurb,
        icon: holiday.emoji,
      });
      if (holiday.id === "year-end" || holiday.id === "new-year" || holiday.id === "midsummer") {
        fx.celebrateBig(8000);
      }
    }
  },
);

let autosaveTimer: ReturnType<typeof setInterval> | null = null;

import { useBuildStore } from "../stores/build.js";

const build = useBuildStore();

function onGlobalKey(e: KeyboardEvent) {
  // Skip when typing in an input/textarea
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
  // Photo mode is K-only — leave Space + Esc for PhotoMode's own handler so
  // they only act on the photo overlay when it's active.
  if (ui.photoModeActive) return;
  if (e.key === " ") {
    e.preventDefault();
    if (clock.speed === 0) clock.resume();
    else clock.pause();
  } else if (e.key === "Escape") {
    if (ui.showAlbum) ui.closeAlbum();
    else if (ui.activeTopPanel) ui.closeTopPanel();
    else build.select(null);
  } else if (e.key === "1") clock.setSpeed(1);
  else if (e.key === "2") clock.setSpeed(3);
  else if (e.key === "3") clock.setSpeed(9);
  else if (e.key === "t" || e.key === "T") {
    e.preventDefault();
    ui.toggleTechTree();
  } else if ((e.key === "m" || e.key === "M") && !e.shiftKey) {
    // Bare M toggles mood-heatmap; Shift+M is handled inside the Pixi scene
    // (Metropolis-View) and must not also toggle mood here.
    e.preventDefault();
    ui.toggleVisualOption("mood");
  } else if (e.key === "l" || e.key === "L") {
    e.preventDefault();
    ui.toggleAlbum();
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
    void runAutosave();
  }, 20_000);
});

/**
 * Cheap dirty-check signature. The autosave loop skips the network round-trip
 * entirely when this hasn't changed since the last successful write —
 * `tick + cash + rooms.length + persons.length + events.length` covers every
 * meaningful state mutation (placement, demolition, sim progress, move-ins,
 * events) without needing to JSON-stringify the whole tree.
 */
function autosaveSignature(): string {
  const s = game.state;
  return `${s.tick}|${s.cash}|${s.rooms.length}|${(s.persons ?? []).length}|${(s.events ?? []).length}|${(s.unlockedNodes ?? []).length}|${(s.completedQuests ?? []).length}`;
}

let lastSavedSignature = "";
// Mutex against overlapping autosaves. setInterval doesn't await our async
// handler, so if a PUT runs longer than the interval (large save state, slow
// DB, sleepy laptop) two requests would race with the same If-Match — the
// loser would 412 even though the user only has one tab.
let autosaveInFlight = false;

async function runAutosave() {
  if (session.activeSaveId == null) return;
  if (autosaveInFlight) return;
  const sig = autosaveSignature();
  if (sig === lastSavedSignature) return;
  autosaveInFlight = true;
  try {
    const res = await api.updateSave(session.activeSaveId, game.state, {
      etag: session.activeSaveEtag,
    });
    session.setEtag(res.etag ?? null);
    lastSavedSignature = sig;
  } catch (e) {
    if (e instanceof ConflictError) {
      // Adopt the server's current etag so the next tick can retry. Don't
      // halt and don't toast — overlapping autosaves from this same tab
      // are the only realistic cause and the next attempt will succeed.
      if (e.currentEtag) session.setEtag(e.currentEtag);
    }
    // Other errors (network blip, 5xx) — silently retry next tick.
  } finally {
    autosaveInFlight = false;
  }
}

onUnmounted(() => {
  window.removeEventListener("keydown", onGlobalKey);
  if (autosaveTimer) clearInterval(autosaveTimer);
  clock.pause();
});
</script>

<template>
  <div :class="['app-shell', { 'app-shell--build-collapsed': ui.buildMenuCollapsed, 'app-shell--mobile': isMobile }]">
    <TowerCanvas />

    <!-- Mobile chrome: top bar + bottom-tab nav + sheets. Hides desktop
         chrome via the `body.is-mobile` class set by MobileShell. -->
    <MobileShell v-if="isMobile" />

    <!-- Desktop chrome — hidden on mobile -->
    <template v-else>
      <StatusBar />
      <ClockHud />
      <PulseBar />
      <ActionRail />
      <TenantsPanel />
      <QuestsPanel />
      <AudioToggle />
      <BuildMenu />
      <MiniStackMap />
      <NewsTicker />
      <div class="bottom-right-stack">
        <EventsHud />
        <DemandBar />
        <DemandHud />
      </div>
      <VisualOptionsHud />
      <RivalsPanel />
    </template>

    <!-- Shared overlays (work on both desktop and mobile) -->
    <Toasts />
    <PersonDetail />
    <RoomDetail />
    <HelpModal />
    <!-- Desktop tech-tree only — mobile gets its own MobileTechSheet via MobileShell. -->
    <TechTreePanel v-if="!isMobile" />
    <TutorialOverlay />
    <EndgameModal v-if="ui.endgameVisible" />
    <PhotoMode />
    <AlbumPanel />
  </div>
</template>

