<script setup lang="ts">
import { isQuestComplete, questProgress, QUESTS } from "@vibescraper/shared";
import { computed, ref } from "vue";
import { useGameStore } from "../stores/game.js";

const game = useGameStore();
const open = ref(false);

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

const activeCount = computed(() => buckets.value.active.length);

function progress(qId: string) {
  const q = QUESTS.find((x) => x.id === qId);
  if (!q) return 0;
  return questProgress(q, game.state);
}

function isDone(qId: string) {
  const q = QUESTS.find((x) => x.id === qId);
  if (!q) return false;
  return isQuestComplete(q, game.state);
}
</script>

<template>
  <div class="quests-panel">
    <button class="quests-panel__toggle" @click="open = !open">
      <span class="quests-panel__icon">◇</span>
      <span>Ziele</span>
      <span class="quests-panel__count">{{ activeCount }}</span>
    </button>
    <div v-if="open" class="quests-panel__dropdown">
      <header>
        <small>Offene Ziele</small>
        <button class="panel__close" @click="open = false">×</button>
      </header>
      <div v-if="buckets.active.length === 0 && buckets.done.length === 0" class="quests-panel__empty">
        Noch keine Ziele verfügbar.
      </div>
      <ul v-else>
        <li
          v-for="q in buckets.active"
          :key="q.id"
          :class="['quest-row', { 'quest-row--ready': isDone(q.id) }]"
        >
          <div class="quest-row__head">
            <strong>{{ q.title }}</strong>
            <span class="quest-row__reward">+${{ (q.reward / 1000).toFixed(0) }}k</span>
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
  </div>
</template>
