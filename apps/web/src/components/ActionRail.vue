<script setup lang="ts">
/**
 * ActionRail — single unified cluster of HUD toggles in the top-right.
 *
 * Replaces four scattered floating buttons (TenantsPanel toggle, QuestsPanel
 * toggle, AudioToggle, HelpModal toggle) with one tight horizontal pill of
 * icon-buttons. At most one panel is open at a time (`ui.activeTopPanel`),
 * which keeps the corner uncluttered.
 *
 * The actual panel content still lives in TenantsPanel / QuestsPanel /
 * AudioPanel — those components read from `ui.activeTopPanel` and render
 * their dropdown beneath this rail when their slot is active. The rail
 * itself is layout + buttons + visual badges.
 */
import { computed, onMounted, onUnmounted } from "vue";
import { useAudioStore } from "../stores/audio.js";
import { useGameStore } from "../stores/game.js";
import { useUiStore } from "../stores/ui.js";
import Tooltip from "./Tooltip.vue";

const ui = useUiStore();
const audio = useAudioStore();
const game = useGameStore();

const memoryCount = computed(() => (game.state.memories ?? []).length);

import { isQuestComplete, QUESTS } from "@vibescraper/shared";

// Pre-compute small badge values shown on the icons.
const personCount = computed(() => (game.state.persons ?? []).length);
const activeQuestCount = computed(() => {
  const visible = QUESTS.filter((q) => game.state.stars >= q.minStars);
  const completed = new Set(game.state.completedQuests ?? []);
  return visible.filter((q) => !completed.has(q.id)).length;
});
const readyQuestCount = computed(() =>
  QUESTS.filter(
    (q) =>
      game.state.stars >= q.minStars &&
      !(game.state.completedQuests ?? []).includes(q.id) &&
      isQuestComplete(q, game.state),
  ).length,
);

// Right-edge offset depends on whether the build menu is full-width or rail-only.
const rightOffset = computed(() =>
  ui.buildMenuCollapsed ? "calc(var(--rail-w-collapsed) + var(--edge))" : "calc(var(--rail-w) + var(--edge))",
);

function toggle(p: "tenants" | "quests" | "audio" | "help") {
  ui.toggleTopPanel(p);
}

// Esc closes any open panel.
function onKey(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
  if (e.key === "Escape" && ui.activeTopPanel) ui.closeTopPanel();
}
onMounted(() => window.addEventListener("keydown", onKey));
onUnmounted(() => window.removeEventListener("keydown", onKey));
</script>

<template>
  <div class="action-rail" :style="{ right: rightOffset }">
    <!-- Personen -->
    <Tooltip placement="bottom">
      <template #content>
        <strong>Personen</strong>
        <p>Liste aller Bewohner, Gäste und Angestellten — gefiltert nach Rolle, mit Glück und Etagen-Verweis.</p>
      </template>
      <button
        class="action-rail__btn"
        :class="{ 'action-rail__btn--active': ui.activeTopPanel === 'tenants' }"
        @click="toggle('tenants')"
      >
        <span class="action-rail__icon">⚹</span>
        <span class="action-rail__label">Personen</span>
        <span v-if="personCount > 0" class="action-rail__badge">{{ personCount }}</span>
      </button>
    </Tooltip>

    <!-- Ziele -->
    <Tooltip placement="bottom">
      <template #content>
        <strong>Ziele</strong>
        <p v-if="readyQuestCount > 0">{{ readyQuestCount }} {{ readyQuestCount === 1 ? "Ziel ist" : "Ziele sind" }} bereit zum Abschliessen.</p>
        <p v-else>Aktive Quests mit Fortschrittsbalken — bringen Cash und Tech-Punkte.</p>
      </template>
      <button
        class="action-rail__btn"
        :class="{
          'action-rail__btn--active': ui.activeTopPanel === 'quests',
          'action-rail__btn--ready': readyQuestCount > 0,
        }"
        @click="toggle('quests')"
      >
        <span class="action-rail__icon">◇</span>
        <span class="action-rail__label">Ziele</span>
        <span
          v-if="activeQuestCount > 0"
          class="action-rail__badge"
          :class="{ 'action-rail__badge--ready': readyQuestCount > 0 }"
        >{{ readyQuestCount > 0 ? readyQuestCount : activeQuestCount }}</span>
      </button>
    </Tooltip>

    <!-- Audio -->
    <Tooltip placement="bottom">
      <template #content>
        <strong>Audio · Jukebox</strong>
        <p v-if="audio.mode === 'music' && audio.currentTrackTitle">Es spielt: <em>{{ audio.currentTrackTitle }}</em></p>
        <p v-else-if="audio.mode === 'music'">Bibliothek mit ~16 Stücken — auto-pickt anhand Tageszeit & Vibe.</p>
        <p v-else>Musik ist aus.</p>
      </template>
      <button
        class="action-rail__btn"
        :class="{
          'action-rail__btn--active': ui.activeTopPanel === 'audio',
          'action-rail__btn--off': audio.mode === 'off',
        }"
        @click="toggle('audio')"
      >
        <span class="action-rail__icon">{{ audio.mode === 'music' ? '♬' : '🔇' }}</span>
        <span class="action-rail__label">Audio</span>
        <span
          v-if="audio.mode === 'music'"
          class="action-rail__pulse"
          :class="{ 'action-rail__pulse--loading': audio.loading }"
        ></span>
      </button>
    </Tooltip>

    <!-- Erinnerungen -->
    <Tooltip placement="bottom" key-hint="L">
      <template #content>
        <strong>Erinnerungen</strong>
        <p>Foto-Album mit auto-generierten Schnappschüssen (Sterne, Hochzeiten, Quests) und manuellen Aufnahmen aus dem Foto-Modus (<kbd>K</kbd>).</p>
      </template>
      <button
        class="action-rail__btn"
        :class="{ 'action-rail__btn--active': ui.showAlbum }"
        @click="ui.toggleAlbum()"
      >
        <span class="action-rail__icon">◰</span>
        <span class="action-rail__label">Erinnerungen</span>
        <span v-if="memoryCount > 0" class="action-rail__badge">{{ memoryCount }}</span>
      </button>
    </Tooltip>

    <!-- Hilfe -->
    <Tooltip placement="bottom" key-hint="?">
      <template #content>
        <strong>Hilfe</strong>
        <p>Alle Tastenkürzel und das Tutorial neu starten.</p>
      </template>
      <button
        class="action-rail__btn"
        :class="{ 'action-rail__btn--active': ui.activeTopPanel === 'help' }"
        @click="toggle('help')"
      >
        <span class="action-rail__icon">?</span>
        <span class="action-rail__label">Hilfe</span>
      </button>
    </Tooltip>
  </div>
</template>

<style scoped>
.action-rail {
  position: absolute;
  top: var(--edge);
  display: flex;
  align-items: stretch;
  gap: 2px;
  padding: 4px;
  background: var(--surf-1);
  border: 1px solid var(--gold-line);
  border-radius: var(--r-md);
  backdrop-filter: blur(var(--blur-soft));
  -webkit-backdrop-filter: blur(var(--blur-soft));
  box-shadow: var(--shadow-1);
  z-index: 6;
  font-family: var(--font-body);
  user-select: none;
}
.action-rail__btn {
  position: relative;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 12px;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 8px;
  color: var(--c-text-dim);
  font-size: 11px;
  letter-spacing: 0.06em;
  cursor: pointer;
  transition: background 160ms var(--ease-out-fancy),
    color 160ms ease,
    border-color 160ms ease,
    transform 140ms var(--ease-out-fancy);
}
.action-rail__btn:hover {
  background: rgba(245, 196, 81, 0.06);
  color: var(--c-text);
}
.action-rail__btn--active {
  background: var(--gold-fill-strong);
  border-color: var(--gold-line-strong);
  color: var(--c-accent);
  box-shadow: var(--gold-glow-soft);
}
.action-rail__btn--off {
  opacity: 0.6;
}
.action-rail__btn--ready {
  color: var(--c-accent);
}
.action-rail__icon {
  font-size: 14px;
  line-height: 1;
  width: 16px;
  text-align: center;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.4));
}
.action-rail__label {
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.16em;
  font-weight: 500;
}

/* Compact mode for narrow viewports (≤ 1500 px) and 1080p laptops with
   browser zoom: drop the rail down to icon-only buttons so the cluster
   doesn't crowd the centered ClockHud. Labels remain available via the
   button tooltips. */
@media (max-width: 1500px) {
  .action-rail__label {
    display: none;
  }
  .action-rail__btn {
    gap: 4px;
    padding: 7px 9px;
  }
  .action-rail__icon {
    font-size: 15px;
  }
}
.action-rail__badge {
  font-family: var(--font-mono);
  font-size: 10px;
  background: rgba(255, 255, 255, 0.08);
  color: var(--c-text-dim);
  padding: 1px 6px;
  border-radius: var(--r-pill);
  min-width: 16px;
  text-align: center;
  line-height: 1.4;
  font-variant-numeric: tabular-nums;
}
.action-rail__btn--active .action-rail__badge {
  background: var(--gold-fill-strong);
  color: var(--c-accent);
}
.action-rail__badge--ready {
  background: var(--gold-fill-strong);
  color: var(--c-accent);
  animation: badge-pulse 1.6s ease-in-out infinite;
}
@keyframes badge-pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(245, 196, 81, 0); }
  50% { box-shadow: 0 0 0 4px rgba(245, 196, 81, 0.18); }
}
.action-rail__pulse {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--c-accent);
  box-shadow: 0 0 6px var(--c-accent);
  animation: rail-pulse 2.4s ease-in-out infinite;
}
.action-rail__pulse--loading {
  animation: rail-pulse-fast 0.7s ease-in-out infinite;
}
@keyframes rail-pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.5; transform: scale(0.7); }
}
@keyframes rail-pulse-fast {
  0%, 100% { opacity: 0.4; transform: scale(0.7); }
  50% { opacity: 1; transform: scale(1.15); }
}
</style>
