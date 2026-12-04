<script setup lang="ts">
import {
  computeTowerScore,
  MEDAL_META,
  objectiveProgress,
  scenarioDaysElapsed,
  scenarioMedal,
} from "@vibescraper/shared";
import { computed } from "vue";
import { useGameStore } from "../stores/game.js";

/**
 * Shown once when a scenario is decided. A win gets the medal, the epilogue
 * and the tower score; a loss gets an honest "which goals were open" list.
 * Either way the tower stays playable — a decided scenario just stops
 * counting.
 */
const props = defineProps<{ newRecord: boolean }>();
const emit = defineEmits<{ close: []; menu: []; retry: [] }>();

const game = useGameStore();
const scenario = computed(() => game.state.scenario!);
const won = computed(() => scenario.value.status === "won");
const medal = computed(() => scenarioMedal(scenario.value));
const days = computed(() => scenarioDaysElapsed(scenario.value, game.state.tick));
const score = computed(() => computeTowerScore(game.state));
const goals = computed(() => scenario.value.objectives.map((o) => objectiveProgress(o, game.state)));

const nextMedalHint = computed(() => {
  if (!won.value || medal.value === "gold") return null;
  const sc = scenario.value;
  return medal.value === "silver"
    ? `Gold gibt es bis Tag ${sc.medals.goldDays}.`
    : `Silber gibt es bis Tag ${sc.medals.silverDays}.`;
});
void props;
</script>

<template>
  <div class="result__overlay">
    <div :class="['result', won ? 'result--won' : 'result--lost']">
      <div class="result__crest">{{ won && medal ? MEDAL_META[medal].icon : "⏳" }}</div>
      <small class="result__kicker">{{ scenario.icon }} {{ scenario.title }}</small>
      <h1>{{ won ? (medal ? `${MEDAL_META[medal].label}-Medaille` : "Geschafft") : "Zeit abgelaufen" }}</h1>
      <p v-if="won && scenario.epilogue" class="result__text">{{ scenario.epilogue }}</p>
      <p v-else-if="!won" class="result__text">
        Der Stichtag ist verstrichen. Der Tower steht noch — bau weiter, oder versuch es mit frischem Beton noch einmal.
      </p>

      <ul class="result__goals">
        <li v-for="g in goals" :key="g.label" :class="{ 'is-done': g.done }">
          <span>{{ g.done ? "✓" : "✗" }}</span>{{ g.label }}<em>{{ g.readout }}</em>
        </li>
      </ul>

      <div class="result__stats">
        <div><small>Dauer</small><strong>{{ days.toFixed(1) }} Tage</strong></div>
        <div><small>Tower-Score</small><strong>{{ score.total.toLocaleString("en-US") }}</strong></div>
        <div><small>Note</small><strong class="result__grade">{{ score.grade }}</strong></div>
      </div>

      <p v-if="newRecord" class="result__record">★ Neue Bestleistung in der Ruhmeshalle</p>
      <p v-if="nextMedalHint" class="result__hint">{{ nextMedalHint }}</p>

      <div class="result__actions">
        <button class="menu-btn" @click="emit('menu')">zum Menü</button>
        <button class="menu-btn" @click="emit('retry')">{{ won ? "nochmal · schneller" : "nochmal versuchen" }}</button>
        <button class="menu-btn menu-btn__primary" @click="emit('close')">weiterbauen</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.result__overlay {
  position: absolute;
  inset: 0;
  z-index: 60;
  display: grid;
  place-items: center;
  padding: 16px;
  background: radial-gradient(ellipse at center, rgba(10, 14, 28, 0.55), rgba(0, 0, 0, 0.8));
  backdrop-filter: blur(3px);
  animation: result-fade 400ms ease both;
}
@keyframes result-fade { from { opacity: 0; } to { opacity: 1; } }
.result {
  width: min(520px, 100%);
  max-height: 100%;
  overflow-y: auto;
  padding: 30px 30px 24px;
  border-radius: 20px;
  background: var(--c-surface-strong);
  border: 1px solid var(--gold-line-strong);
  box-shadow: var(--shadow-3), var(--gold-glow-strong);
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  animation: result-rise 600ms var(--ease-out-fancy) both;
}
.result--lost { border-color: rgba(232, 97, 90, 0.45); box-shadow: var(--shadow-3); }
@keyframes result-rise {
  from { opacity: 0; transform: translateY(24px) scale(0.97); }
  to { opacity: 1; transform: none; }
}
.result__crest {
  font-size: 64px;
  line-height: 1;
  filter: drop-shadow(0 6px 18px rgba(245, 196, 81, 0.45));
  animation: crest-pop 900ms var(--ease-out-fancy) 200ms both;
}
@keyframes crest-pop {
  from { transform: scale(0.3) rotate(-18deg); opacity: 0; }
  to { transform: none; opacity: 1; }
}
.result__kicker {
  font-size: 11px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--c-text-dim);
}
.result h1 {
  margin: 0;
  font-family: var(--font-display);
  font-size: 30px;
  letter-spacing: 0.06em;
  color: var(--c-accent);
}
.result--lost h1 { color: var(--c-warn); }
.result__text { margin: 0; font-size: 14px; line-height: 1.6; color: #d9d9d2; max-width: 44ch; }
.result__goals {
  list-style: none;
  margin: 6px 0 0;
  padding: 0;
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 6px;
  text-align: left;
}
.result__goals li {
  display: flex;
  gap: 8px;
  align-items: baseline;
  font-size: 13px;
  padding: 7px 10px;
  border-radius: var(--r-sm);
  background: rgba(255, 255, 255, 0.04);
  color: var(--c-warn);
}
.result__goals li.is-done { color: var(--c-good); }
.result__goals em {
  margin-left: auto;
  font-style: normal;
  font-size: 12px;
  color: var(--c-text-dim);
  font-variant-numeric: tabular-nums;
}
.result__stats {
  width: 100%;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin-top: 6px;
}
.result__stats div {
  padding: 10px 6px;
  border-radius: var(--r-md);
  border: 1px solid var(--line-soft);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.result__stats small {
  font-size: 10px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--c-text-dim);
}
.result__stats strong { font-size: 18px; font-variant-numeric: tabular-nums; }
.result__grade { color: var(--c-accent); font-family: var(--font-display); }
.result__record { margin: 4px 0 0; font-size: 13px; color: var(--c-accent); }
.result__hint { margin: 0; font-size: 12px; color: var(--c-text-dim); }
.result__actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; margin-top: 12px; }
.result__actions { flex-wrap: nowrap; }
.result__actions .menu-btn { min-width: 0; padding: 11px 12px; align-items: center; font-size: 11.5px; letter-spacing: 0.06em; white-space: nowrap; }
</style>
