<script setup lang="ts">
/**
 * MobileQuestsSheet — active and completed quests with progress bars.
 */
import { isQuestComplete, questProgress, QUESTS } from "@vibescraper/shared";
import { computed } from "vue";
import { useGameStore } from "../../stores/game.js";
import MobileSheet from "./MobileSheet.vue";

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ (e: "close"): void }>();

const game = useGameStore();

const visible = computed(() => QUESTS.filter((q) => game.state.stars >= q.minStars));
const buckets = computed(() => {
  const active = [] as typeof QUESTS;
  const done = [] as typeof QUESTS;
  for (const q of visible.value) {
    if ((game.state.completedQuests ?? []).includes(q.id)) done.push(q);
    else active.push(q);
  }
  return { active, done };
});

function progress(qId: string) {
  const q = QUESTS.find((x) => x.id === qId);
  return q ? questProgress(q, game.state) : 0;
}
function isReady(qId: string) {
  const q = QUESTS.find((x) => x.id === qId);
  return q ? isQuestComplete(q, game.state) : false;
}
</script>

<template>
  <MobileSheet :open="props.open" tall title="Ziele" :subtitle="`${buckets.active.length} aktiv · ${buckets.done.length} erledigt`" @close="emit('close')">
    <div v-if="buckets.active.length === 0 && buckets.done.length === 0" class="quests-empty">
      Noch keine Quests verfügbar — baue ein paar Räume, dann erscheinen sie hier.
    </div>

    <ul v-else class="quests-list">
      <li v-for="q in buckets.active" :key="q.id" :class="['quest-card', { 'quest-card--ready': isReady(q.id) }]">
        <div class="quest-card__head">
          <strong>{{ q.title }}</strong>
          <span class="quest-card__reward">+${{ (q.reward / 1000).toFixed(0) }}k</span>
        </div>
        <p class="quest-card__blurb">{{ q.blurb }}</p>
        <div class="quest-card__bar">
          <span :style="{ width: `${Math.round(progress(q.id) * 100)}%` }"></span>
        </div>
      </li>
      <li v-if="buckets.done.length > 0" class="quests-divider">Erledigt · {{ buckets.done.length }}</li>
      <li v-for="q in buckets.done" :key="q.id" class="quest-card quest-card--done">
        <div class="quest-card__head"><strong>{{ q.title }}</strong></div>
      </li>
    </ul>
  </MobileSheet>
</template>

<style scoped>
.quests-list { list-style: none; margin: 0; padding: 0 0 16px; display: flex; flex-direction: column; gap: 8px; }
.quest-card {
  padding: 12px 14px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid var(--line-soft);
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.quest-card--ready {
  border-color: rgba(245, 196, 81, 0.5);
  background: rgba(245, 196, 81, 0.07);
  animation: quest-ready 1.4s ease-in-out infinite alternate;
}
@keyframes quest-ready {
  from { box-shadow: 0 0 0 rgba(245, 196, 81, 0); }
  to { box-shadow: 0 0 18px -4px rgba(245, 196, 81, 0.45); }
}
.quest-card--done {
  opacity: 0.5;
  border-style: dashed;
}
.quest-card__head { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
.quest-card__head strong { font-size: 14px; }
.quest-card__reward { font-family: var(--font-mono); font-size: 12px; color: var(--c-accent); }
.quest-card__blurb { margin: 0; font-size: 12px; color: var(--c-text-dim); line-height: 1.4; }
.quest-card__bar {
  height: 4px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.06);
  overflow: hidden;
  margin-top: 2px;
}
.quest-card__bar span {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, #9de6a8, #f5c451);
  transition: width 500ms var(--ease-out-fancy);
}
.quests-divider {
  list-style: none;
  font-size: 10px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--c-text-dim);
  margin: 12px 4px 4px;
  text-align: center;
}
.quests-empty {
  text-align: center;
  padding: 40px 16px;
  color: var(--c-text-dim);
  font-size: 13px;
  line-height: 1.5;
}
</style>
