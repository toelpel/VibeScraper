<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import MenuAudioToggle from "../components/MenuAudioToggle.vue";
import NewTowerDialog from "../components/NewTowerDialog.vue";
import RecoverDialog from "../components/RecoverDialog.vue";
import RecoveryCodeDialog from "../components/RecoveryCodeDialog.vue";
import SavesPanel from "../components/SavesPanel.vue";
import ScenarioPicker from "../components/ScenarioPicker.vue";
import AchievementsPanel from "../components/AchievementsPanel.vue";
import { loadEarned } from "../lib/achievements.js";
import { loadRecords } from "../lib/records.js";
import StartScreenBg from "../components/StartScreenBg.vue";
import { api, ApiError } from "../lib/api.js";
import { useAudioStore } from "../stores/audio.js";
import { useGameStore } from "../stores/game.js";
import { useSessionStore } from "../stores/session.js";
import { useUiStore } from "../stores/ui.js";
import {
  ACHIEVEMENTS,
  createFounderState,
  createInitialState,
  createScenarioState,
  dailyKey,
  FOUNDERS,
  type GameState,
  type ScenarioDef,
} from "@vibescraper/shared";

const session = useSessionStore();
const game = useGameStore();
const audio = useAudioStore();
const ui = useUiStore();

// Switch the audio engine into the menu pool while we're on this screen,
// so the StartScreen draws from the cinematic title themes — and bootstrap
// on the first user interaction so the SoundFont starts loading early.
audio.setCategory("menu");

function startAudioOnce() {
  audio.ensureStarted();
  window.removeEventListener("pointerdown", startAudioOnce);
  window.removeEventListener("keydown", startAudioOnce);
}

onMounted(() => {
  audio.setCategory("menu");
  if (!audio.started) {
    window.addEventListener("pointerdown", startAudioOnce, { once: true });
    window.addEventListener("keydown", startAudioOnce, { once: true });
  }
});

onUnmounted(() => {
  window.removeEventListener("pointerdown", startAudioOnce);
  window.removeEventListener("keydown", startAudioOnce);
});

const showSaves = ref(false);
const showNewTower = ref(false);
const showScenarios = ref(false);
const showHall = ref(false);
/** Read once per visit to the menu — the screen remounts after every run. */
const earnedCount = Object.keys(loadEarned()).length;
const dailyDone = loadRecords()[`daily-${dailyKey()}`] !== undefined;
const showRecover = ref(false);
const recoveryCode = ref<string | null>(null);
/** Pending entry-into-game once the user has dismissed the recovery dialog. */
let pendingEnter: { id: number; name: string; etag: string | null } | null = null;
const toast = ref<string | null>(null);
let toastTimer: ReturnType<typeof setTimeout> | null = null;

function say(msg: string) {
  toast.value = msg;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.value = null), 2600);
}

/**
 * Try to mint a recovery code for the current player. Silent when the player
 * is already registered (409) — we never resurface the code after the first
 * showing because we only have its hash. Surfaced inline as a modal because
 * losing the only copy of localStorage means losing the tower.
 */
async function maybeOfferRecoveryCode() {
  try {
    const me = await api.player.me();
    if (me.hasRecoveryCode) return;
    const res = await api.player.register();
    recoveryCode.value = res.recoveryCode;
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) return;
    // Non-fatal — the player can still play; the code can be regenerated
    // later via a future settings panel. We just log and move on.
    console.warn("recovery code registration failed:", e);
  }
}

function createTower(name: string, seed: number, founderId: string) {
  const founder = FOUNDERS.find((f) => f.id === founderId);
  return enterNewTower(name, founder ? createFounderState(founder, seed) : createInitialState(seed));
}

/** Scenario runs are ordinary saves — the rules travel inside the state. */
function startScenario(def: ScenarioDef, seed: number) {
  return enterNewTower(def.title, createScenarioState(def, seed));
}

async function enterNewTower(name: string, state: GameState) {
  try {
    const res = await api.createSave(name, state);
    game.loadState(state);
    // Each freshly-built tower restarts the onboarding tutorial — even for
    // returning players who dismissed it on a previous tower. Loading an
    // existing save (loadSave) intentionally does NOT trigger this so a
    // veteran isn't bothered when continuing their main tower.
    // … except scenario runs: whoever picks a challenge is past onboarding,
    // and the tutorial card would sit on top of the scenario HUD.
    if (state.scenario && state.scenario.objectives.length > 0) ui.tutorialFinish();
    else ui.tutorialReset();
    ui.resetEndgameAck();
    showNewTower.value = false;
    showScenarios.value = false;
    // Defer entering the game until the player has dismissed the recovery
    // dialog (if any) — the StartScreen needs to stay mounted while the
    // modal is open since it owns the modal.
    await maybeOfferRecoveryCode();
    if (recoveryCode.value) {
      pendingEnter = { id: res.id, name, etag: res.etag ?? null };
    } else {
      session.enterGame(res.id, name, res.etag ?? null);
    }
  } catch (e) {
    say(e instanceof Error ? e.message : "Fehler beim Erstellen");
  }
}

function dismissRecoveryDialog() {
  recoveryCode.value = null;
  if (pendingEnter) {
    session.enterGame(pendingEnter.id, pendingEnter.name, pendingEnter.etag);
    pendingEnter = null;
  }
}

async function onRecovered(_playerId: string) {
  showRecover.value = false;
  say("Willkommen zurück — Türme übernommen.");
  // Refresh the saves list against the new identity so the panel doesn't
  // show the empty state from the previous browser-local UUID.
  if (showSaves.value) {
    const { useSavesStore } = await import("../stores/saves.js");
    await useSavesStore().refresh();
  }
}

async function loadSave(id: number, name: string) {
  try {
    const full = await api.getSave(id);
    game.loadState(full.state);
    // If the save is already completed, suppress the endgame modal so it
    // doesn't pop the moment the player returns to a finished tower. They
    // can still throw a fresh wedding from the cathedral to see it again.
    ui.resetEndgameAck();
    session.enterGame(id, name, full.etag ?? null);
    showSaves.value = false;
  } catch (e) {
    say(e instanceof Error ? e.message : "Fehler beim Laden");
  }
}

function onImport() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { name?: string; state?: unknown };
      const name = typeof parsed.name === "string" ? parsed.name : file.name.replace(/\.json$/i, "");
      const res = await api.createSave(name, parsed.state as never);
      say(`Import ok — "${name}"`);
      if (showSaves.value) {
        const { useSavesStore } = await import("../stores/saves.js");
        await useSavesStore().refresh();
      }
      void res;
    } catch (e) {
      say(e instanceof Error ? e.message : "Import fehlgeschlagen");
    }
  };
  input.click();
}
</script>

<template>
  <section class="start">
    <StartScreenBg />
    <MenuAudioToggle />

    <div class="start__logo">
      <h1>VIBESCRAPER</h1>
      <div class="start__sub">dein Imperium in der Vertikalen</div>
    </div>

    <nav class="start__menu" role="menu">
      <div class="start__menu-main">
      <button class="menu-btn menu-btn__primary" @click="showNewTower = true">
        Neuer Tower
        <small>von null beginnen</small>
      </button>
      <button class="menu-btn menu-btn__challenge" @click="showScenarios = true">
        Szenarien
        <small>{{ dailyDone ? "Tages-Lauf ✓ geschafft" : "Tages-Lauf wartet" }}</small>
      </button>
      <button class="menu-btn" @click="showSaves = true">
        Laden
        <small>gespeicherte Türme</small>
      </button>
      <button class="menu-btn" @click="showHall = true">
        Ruhmeshalle
        <small>{{ earnedCount }} / {{ ACHIEVEMENTS.length }} Erfolge</small>
      </button>
      </div>
      <div class="start__menu-util">
        <button class="menu-link" @click="onImport">JSON-Save importieren</button>
        <span aria-hidden="true">·</span>
        <button class="menu-link" @click="showRecover = true">Recovery-Code eingeben</button>
      </div>
    </nav>

    <div class="start__version">v0.1</div>

    <SavesPanel
      v-if="showSaves"
      @close="showSaves = false"
      @load="loadSave"
      @toast="say"
    />

    <NewTowerDialog
      v-if="showNewTower"
      @close="showNewTower = false"
      @create="createTower"
    />

    <ScenarioPicker
      v-if="showScenarios"
      @close="showScenarios = false"
      @start="startScenario"
    />

    <AchievementsPanel v-if="showHall" @close="showHall = false" />

    <RecoverDialog
      v-if="showRecover"
      @close="showRecover = false"
      @recovered="onRecovered"
    />

    <RecoveryCodeDialog
      v-if="recoveryCode"
      :code="recoveryCode"
      @close="dismissRecoveryDialog"
    />

    <div v-if="toast" class="toast">{{ toast }}</div>
  </section>
</template>
