<script setup lang="ts">
/**
 * QuestsPanel — dropdown content listing active and completed quests.
 *
 * Visibility is owned by `ui.activeTopPanel === "quests"` (toggled from
 * ActionRail). Anchored under the rail with a right-offset that clears
 * the build menu (collapsed vs. expanded).
 */
import { isQuestComplete, questProgress, questTechReward, QUESTS } from "@vibescraper/shared";
import { computed } from "vue";
import { useGameStore } from "../stores/game.js";
import { useUiStore } from "../stores/ui.js";

const game = useGameStore();
const ui = useUiStore();

const visible = computed(() =>
  QUESTS.filter((q) => game.state.stars >= q.minStars),
);

const buckets = computed(() => {
  const active = [] as typeof QUESTS;
  const done = [] as typeof QUESTS;
  for (const q of visible.value) {
    const completed = (game.state.completedQuests ?? []).includes(q.id);
    if (completed) done.push(q);
    else active.push(q);
  }
  return { active, done };
});

const rightOffset = computed(() =>
  ui.buildMenuCollapsed ? "calc(var(--rail-w-collapsed) + var(--edge))" : "calc(var(--rail-w) + var(--edge))",
);

function progress(qId: string) {
  const q = QUESTS.find((x) => x.id === qId);
  if (!q) return 0;
  return questProgress(q, game.state);
}

/** "$150k" / "$1M" — the same short money format the build menu uses. */
function money(v: number): string {
  return v >= 1_000_000 ? `$${v / 1_000_000}M` : `$${Math.round(v / 1000)}k`;
}

function isDone(qId: string) {
  const q = QUESTS.find((x) => x.id === qId);
  if (!q) return false;
  return isQuestComplete(q, game.state);
}
</script>

<template>
  <Transition name="rail-pop">
    <div
      v-if="ui.activeTopPanel === 'quests'"
      class="quests-panel"
      :style="{ right: rightOffset }"
    >
      <header class="quests-panel__head">
        <small>Offene Ziele</small>
        <button class="quests-panel__close" title="Schliessen (Esc)" @click="ui.closeTopPanel()">×</button>
      </header>

      <div v-if="buckets.active.length === 0 && buckets.done.length === 0" class="quests-panel__empty">
        Noch keine Ziele verfügbar.
      </div>
      <ul v-else class="quests-panel__list">
        <li
          v-for="q in buckets.active"
          :key="q.id"
          :class="['quest-row', { 'quest-row--ready': isDone(q.id) }]"
        >
          <div class="quest-row__head">
            <strong>{{ q.title }}</strong>
            <span class="quest-row__reward" title="Belohnung: Kasse und Tech-Punkte">+{{ money(q.reward) }} · +{{ questTechReward(q.reward) }} TP</span>
          </div>
          <div class="quest-row__blurb">{{ q.blurb }}</div>
          <div class="quest-row__bar">
            <span :style="{ width: `${Math.round(progress(q.id) * 100)}%` }"></span>
          </div>
        </li>
        <li v-if="buckets.done.length > 0" class="quest-row__divider">Erledigt · {{ buckets.done.length }}</li>
        <li v-for="q in buckets.done" :key="q.id" class="quest-row quest-row--done">
          <div class="quest-row__head">
            <strong>{{ q.title }}</strong>
            <span class="quest-row__reward">✓</span>
          </div>
        </li>
      </ul>
    </div>
  </Transition>
</template>

<style scoped>
.quests-panel {
  position: absolute;
  top: 64px;
  width: 340px;
  max-height: min(70vh, 520px);
  overflow: hidden;
  display: flex;
  flex-direction: column;
  background: var(--surf-2);
  border: 1px solid var(--gold-line);
  border-radius: var(--r-md);
  backdrop-filter: blur(var(--blur-strong));
  -webkit-backdrop-filter: blur(var(--blur-strong));
  box-shadow: var(--shadow-2);
  z-index: 6;
}
.quests-panel__head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 14px 8px;
  border-bottom: 1px solid var(--line-soft);
}
.quests-panel__head small {
  font-size: 9px;
  text-transform: uppercase;
  letter-spacing: 0.2em;
  color: var(--c-accent);
  font-weight: 600;
}
.quests-panel__close {
  background: none;
  border: none;
  color: var(--c-text-mute);
  font-size: 18px;
  line-height: 1;
  padding: 0 2px;
  cursor: pointer;
  transition: color 140ms ease;
}
.quests-panel__close:hover { color: var(--c-text); }

.quests-panel__list {
  list-style: none;
  margin: 0;
  /* Fade the bottom edge: a row cut mid-text otherwise looks like a bug. */
  mask-image: linear-gradient(to bottom, #000 calc(100% - 30px), transparent);
  padding: 10px 12px 26px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.quests-panel__empty {
  padding: 28px 12px;
  text-align: center;
  color: var(--c-text-mute);
  font-size: 12px;
}
.rail-pop-enter-active, .rail-pop-leave-active {
  transition: opacity 200ms var(--ease-out-fancy), transform 220ms var(--ease-out-fancy);
}
.rail-pop-enter-from, .rail-pop-leave-to {
  opacity: 0;
  transform: translateY(-6px) scale(0.99);
}
</style>
