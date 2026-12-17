<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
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
import ScenarioHud from "../components/ScenarioHud.vue";
import ScenarioResultModal from "../components/ScenarioResultModal.vue";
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
import { saveDb as api, ConflictError } from "../lib/save-db.js";
import { useClockStore } from "../stores/clock.js";
import { useGameStore } from "../stores/game.js";
import { useSessionStore } from "../stores/session.js";

import {
  computeTowerScore,
  computeVibe,
  createScenarioState,
  dailySeed,
  getAchievement,
  getHoliday,
  QUESTS,
  hourOfDay,
  isWeekend,
  scenarioDaysElapsed,
  scenarioMedal,
  resolveScenarioDef,
} from "@vibescraper/shared";
import { submitRecord } from "../lib/records.js";
import { isTypingTarget, setModalOpen } from "../lib/modal.js";
import { syncAchievements } from "../lib/achievements.js";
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

// Achievements: re-check once per sim-hour and on every structural change.
// `syncAchievements` returns only what is new, so each one toasts once —
// ever, across all towers. Capped per pass: loading a mature tower into a
// fresh browser would otherwise bury the HUD under a dozen toasts.
watch(
  () =>
    `${Math.floor(game.state.tick / 60)}|${game.state.rooms.length}|${game.state.stars}|${(game.state.unlockedNodes ?? []).length}`,
  () => {
    const fresh = syncAchievements(game.state);
    if (fresh.length === 0) return;
    for (const id of fresh.slice(0, 3)) {
      const a = getAchievement(id);
      if (!a) continue;
      toasts.push({ kind: "celebrate", title: `Erfolg: ${a.title}`, message: a.blurb, icon: a.icon }, 6500);
    }
    if (fresh.length > 3) {
      toasts.push(
        { kind: "celebrate", title: `+${fresh.length - 3} weitere Erfolge`, message: "Alle in der Ruhmeshalle im Hauptmenü.", icon: "🏆" },
        6500,
      );
    }
    fx.celebrate();
  },
);

// Scenario verdict: the game store flips `scenario.status` exactly once.
// Loading an already-decided save never passes through "running" while this
// screen is mounted, so the modal only opens for a verdict reached in play.
const scenarioResultVisible = ref(false);
const scenarioNewRecord = ref(false);
watch(
  () => game.state.scenario?.status,
  (now, prev) => {
    if (prev !== "running" || (now !== "won" && now !== "lost")) return;
    const sc = game.state.scenario!;
    scenarioNewRecord.value = false;
    if (now === "won") {
      const medal = scenarioMedal(sc);
      if (medal) {
        scenarioNewRecord.value = submitRecord(sc.id, {
          medal,
          days: scenarioDaysElapsed(sc, game.state.tick),
          score: computeTowerScore(game.state).total,
          at: new Date().toISOString(),
        });
      }
      void photo.autoMemory({
        title: `${sc.title} · geschafft`,
        blurb: "Alle Szenario-Ziele erreicht.",
        pinned: true,
      });
    }
    clock.pause();
    scenarioResultVisible.value = true;
  },
);
function closeScenarioResult() {
  scenarioResultVisible.value = false;
  clock.resume();
}
/**
 * Start the same scenario again as a fresh tower. The finished run stays in
 * the saves list untouched; the retry is a new save with a new seed (the
 * daily keeps its fixed seed, so it stays comparable).
 */
async function retryScenario() {
  const sc = game.state.scenario;
  if (!sc) return;
  const def = resolveScenarioDef(sc.id);
  if (!def) {
    toasts.push({ kind: "warn", title: "Szenario nicht gefunden", message: "Starte es bitte aus dem Hauptmenü neu.", icon: "⚠" });
    return;
  }
  const dailyMatch = /^daily-(\d{4}-\d{2}-\d{2})$/.exec(sc.id);
  const seed = dailyMatch ? dailySeed(dailyMatch[1]) : Math.floor(Math.random() * 2 ** 31);
  const fresh = createScenarioState(def, seed);
  try {
    // Flush the decided run first so its verdict is not lost.
    if (session.activeSaveId != null) {
      const res = await api.updateSave(session.activeSaveId, game.state);
      session.setEtag(res.etag ?? null);
    }
    const created = await api.createSave(def.title, fresh);
    scenarioResultVisible.value = false;
    game.loadState(fresh);
    ui.resetEndgameAck();
    session.enterGame(created.id, def.title, created.etag ?? null);
    lastSavedSignature = "";
    clock.setSpeed(1);
  } catch (e) {
    toasts.push({ kind: "warn", title: "Neustart fehlgeschlagen", message: e instanceof Error ? e.message : "Server nicht erreichbar", icon: "⚠" });
  }
}

/** Leave from the result modal: flush the verdict to the server first. */
async function leaveToMenu() {
  scenarioResultVisible.value = false;
  if (session.activeSaveId != null) {
    try {
      const res = await api.updateSave(session.activeSaveId, game.state);
      session.setEtag(res.etag ?? null);
    } catch {
      /* ignore: the autosave already holds everything but the last seconds */
    }
  }
  session.backToStart();
}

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
        blurb: "Der Tower hat seine erste Hochzeit gefeiert.",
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
          title: `Ziel · ${QUESTS.find((q) => q.id === newest)?.title ?? newest}`,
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

// A modal overlay is in front of the game — game shortcuts go inert (see
// lib/modal.ts). The tutorial counts: its card explains the very keys the
// player would otherwise be firing blind underneath it.
const TUTORIAL_STEPS = 4;

// The sim holds still while the tutorial talks: the clock (and the rent)
// used to run on behind the cards, so a careful reader started the game
// hours into the first day.
let speedBeforeTutorial: typeof clock.speed | null = null;
watch(
  () => ui.tutorialStep >= 0 && ui.tutorialStep < TUTORIAL_STEPS,
  (active) => {
    if (active) {
      if (speedBeforeTutorial === null) speedBeforeTutorial = clock.speed || 1;
      clock.setSpeed(0);
    } else if (speedBeforeTutorial !== null) {
      clock.setSpeed(speedBeforeTutorial);
      speedBeforeTutorial = null;
    }
  },
);

const modalOpen = computed(
  () =>
    ui.showTechTree ||
    ui.activeTopPanel === "help" ||
    ui.endgameVisible ||
    scenarioResultVisible.value ||
    (ui.tutorialStep >= 0 && ui.tutorialStep < TUTORIAL_STEPS),
);
watch(modalOpen, (open) => setModalOpen(open), { immediate: true });
onUnmounted(() => setModalOpen(false));

// Snapshot in the CAPTURE phase. The overlays close themselves on Esc in
// their own (earlier-registered) bubble listeners, so by the time
// `onGlobalKey` runs the tree is already gone and `modalOpen` reads false —
// which is exactly how Esc used to fall through to "cancel build".
let modalAtKeydown = false;
function snapshotModal() {
  modalAtKeydown = modalOpen.value;
}
onMounted(() => window.addEventListener("keydown", snapshotModal, true));
onUnmounted(() => window.removeEventListener("keydown", snapshotModal, true));

function onGlobalKey(e: KeyboardEvent) {
  if (isTypingTarget(e)) return;
  // Photo mode is K-only — leave Space + Esc for PhotoMode's own handler so
  // they only act on the photo overlay when it's active.
  if (ui.photoModeActive) return;
  if (modalAtKeydown || modalOpen.value) {
    // The overlays close themselves on Esc (TechTreePanel, HelpModal). The
    // one thing Esc must NOT do here is fall through to "cancel build" —
    // closing the tech tree used to drop the room the player had selected.
    // T still toggles the tree so the key that opened it also closes it.
    if ((e.key === "t" || e.key === "T") && ui.showTechTree) {
      e.preventDefault();
      ui.toggleTechTree();
    }
    // Space on a still-focused HUD button *behind* the modal would click it
    // (the build tile last clicked toggles its selection off). Buttons
    // inside the modal keep their native Space activation.
    if (e.key === " ") {
      const el = e.target as HTMLElement | null;
      if (!el?.closest?.(".tech-tree, .dialog, .tutorial-card, [role='dialog']")) e.preventDefault();
    }
    return;
  }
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
  if (ui.tutorialStep >= 0 && ui.tutorialStep < TUTORIAL_STEPS) {
    speedBeforeTutorial = 1;
    clock.setSpeed(0);
  } else {
    clock.setSpeed(1);
  }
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
  // Saves are local now, so a write is cheap — also save the moment the tab
  // is hidden or the (desktop) window closes, instead of losing up to 20 s.
  document.addEventListener("visibilitychange", saveWhenHidden);
  window.addEventListener("pagehide", saveOnExit);
});

function saveWhenHidden() {
  if (document.visibilityState === "hidden") saveOnExit();
}

/** Synchronous write for hide/close — the async autosave would not finish. */
function saveOnExit() {
  if (session.activeSaveId == null) return;
  const sig = autosaveSignature();
  if (sig === lastSavedSignature) return;
  try {
    const rev = api.flushOnExit(session.activeSaveId, game.state);
    if (rev) {
      session.setEtag(rev);
      lastSavedSignature = sig;
    }
  } catch {
    // The page is going away; nothing useful to do with the error.
  }
}

/**
 * Cheap dirty-check signature. The autosave loop skips the network round-trip
 * entirely when this hasn't changed since the last successful write —
 * `tick + cash + rooms.length + persons.length + events.length` covers every
 * meaningful state mutation (placement, demolition, sim progress, move-ins,
 * events) without needing to JSON-stringify the whole tree.
 */
function autosaveSignature(): string {
  const s = game.state;
  return `${s.tick}|${s.cash}|${s.rooms.length}|${(s.persons ?? []).length}|${(s.events ?? []).length}|${(s.unlockedNodes ?? []).length}|${(s.completedQuests ?? []).length}|${s.scenario?.status ?? ""}`;
}

let lastSavedSignature = "";
// Mutex against overlapping autosaves. setInterval doesn't await our async
// handler, and the hide/close hooks can fire mid-write; two writes with the
// same revision would race and the loser would be refused as a conflict even
// though the user only has one tab.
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
      // Adopt the slot's current revision so the next tick can retry. Don't
      // halt and don't toast — overlapping autosaves from this same tab
      // are the only realistic cause and the next attempt will succeed.
      if (e.currentEtag) session.setEtag(e.currentEtag);
    }
    // Other errors (storage briefly unavailable) — silently retry next tick.
  } finally {
    autosaveInFlight = false;
  }
}

onUnmounted(() => {
  window.removeEventListener("keydown", onGlobalKey);
  if (autosaveTimer) clearInterval(autosaveTimer);
  document.removeEventListener("visibilitychange", saveWhenHidden);
  window.removeEventListener("pagehide", saveOnExit);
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
    <ScenarioHud />
    <EndgameModal v-if="ui.endgameVisible" />
    <ScenarioResultModal
      v-if="scenarioResultVisible && game.state.scenario"
      :new-record="scenarioNewRecord"
      @close="closeScenarioResult"
      @menu="leaveToMenu"
      @retry="retryScenario"
    />
    <PhotoMode />
    <AlbumPanel />
  </div>
</template>

