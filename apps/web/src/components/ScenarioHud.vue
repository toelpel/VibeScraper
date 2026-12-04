<script setup lang="ts">
import {
  describeRules,
  objectiveProgress,
  scenarioDaysElapsed,
  scenarioDaysLeft,
} from "@vibescraper/shared";
import { computed, ref, watch } from "vue";
import { useViewport } from "../composables/use-viewport.js";
import { useGameStore } from "../stores/game.js";

/**
 * In-game scenario tracker: objectives with live progress, the deadline and
 * the active rule chips. Only rendered for towers that carry a scenario.
 * Collapses to a single chip so it never fights the tower for space.
 */
const game = useGameStore();
const { isMobile } = useViewport();

const scenario = computed(() => game.state.scenario ?? null);
// Phones start collapsed — the chip alone already shows goals done + days left.
const collapsed = ref(false);
// `isMobile` settles after mount, so a plain initial value would miss it.
watch(isMobile, (mobile) => { if (mobile) collapsed.value = true; }, { immediate: true });
/** Founder towers carry rules but no goals — they get a quieter chip. */
const hasGoals = computed(() => (scenario.value?.objectives.length ?? 0) > 0);

const goals = computed(() =>
  scenario.value ? scenario.value.objectives.map((o) => objectiveProgress(o, game.state)) : [],
);
const doneCount = computed(() => goals.value.filter((g) => g.done).length);

const daysLeft = computed(() =>
  scenario.value ? scenarioDaysLeft(scenario.value, game.state.tick) : null,
);
const day = computed(() =>
  scenario.value ? Math.floor(scenarioDaysElapsed(scenario.value, game.state.tick)) + 1 : 0,
);
const timeRatio = computed(() => {
  const sc = scenario.value;
  if (!sc || sc.rules.timeLimitDays === undefined || daysLeft.value === null) return 0;
  return Math.max(0, Math.min(1, 1 - daysLeft.value / sc.rules.timeLimitDays));
});
const urgent = computed(() => daysLeft.value !== null && daysLeft.value <= 3);

const timeLabel = computed(() => {
  const left = daysLeft.value;
  if (left === null) return `Tag ${day.value}`;
  if (left <= 0) return "abgelaufen";
  if (left < 1) return `noch ${Math.max(1, Math.round(left * 24))} h`;
  return `noch ${Math.ceil(left)} Tage`;
});

/** Which medal the run would earn if it ended right now. */
const pace = computed(() => {
  const sc = scenario.value;
  if (!sc) return "";
  const elapsed = scenarioDaysElapsed(sc, game.state.tick);
  if (elapsed <= sc.medals.goldDays) return `🥇 bis Tag ${sc.medals.goldDays}`;
  if (elapsed <= sc.medals.silverDays) return `🥈 bis Tag ${sc.medals.silverDays}`;
  return "🥉 in Reichweite";
});

const chips = computed(() =>
  scenario.value
    ? describeRules(scenario.value.rules).filter((c) => c.icon !== "⏳" && c.icon !== "💰" && c.icon !== "⚛")
    : [],
);

const statusLabel = computed(() => {
  if (scenario.value?.status === "won") return "gewonnen";
  if (scenario.value?.status === "lost") return "gescheitert";
  return null;
});
</script>

<template>
  <aside
    v-if="scenario"
    :class="[
      'scn',
      { 'scn--collapsed': collapsed, 'scn--mobile': isMobile, 'scn--urgent': urgent && !statusLabel },
    ]"
  >
    <button class="scn__head" :title="collapsed ? 'Ziele einblenden' : 'Ziele ausblenden'" @click="collapsed = !collapsed">
      <span class="scn__icon">{{ scenario.icon }}</span>
      <span class="scn__title">{{ scenario.title }}</span>
      <template v-if="hasGoals">
        <span class="scn__count">{{ doneCount }}/{{ goals.length }}</span>
        <span class="scn__time">{{ statusLabel ?? timeLabel }}</span>
      </template>
    </button>

    <div v-if="!collapsed" class="scn__body">
      <div v-if="scenario.rules.timeLimitDays !== undefined && !statusLabel" class="scn__clock">
        <div class="scn__clock-bar"><i :style="{ width: `${timeRatio * 100}%` }"></i></div>
        <small>Tag {{ day }} von {{ scenario.rules.timeLimitDays }} · {{ pace }}</small>
      </div>
      <small v-else-if="hasGoals && !statusLabel" class="scn__pace">Tag {{ day }} · {{ pace }}</small>

      <ul v-if="hasGoals" class="scn__goals">
        <li v-for="g in goals" :key="g.label" :class="{ 'scn__goal--done': g.done }">
          <span class="scn__check">{{ g.done ? "✓" : "" }}</span>
          <div class="scn__goal-main">
            <div class="scn__goal-row">
              <span>{{ g.label }}</span>
              <em>{{ g.readout }}</em>
            </div>
            <div class="scn__bar"><i :style="{ width: `${g.ratio * 100}%` }"></i></div>
          </div>
        </li>
      </ul>

      <div v-if="chips.length" class="scn__chips">
        <span v-for="c in chips" :key="c.label"><i>{{ c.icon }}</i>{{ c.label }}</span>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.scn {
  position: absolute;
  left: calc(var(--edge) + 78px);
  top: 150px;
  width: 300px;
  z-index: 5;
  background: var(--c-hud-bg);
  border: 1px solid var(--gold-line-strong);
  border-radius: var(--r-lg);
  backdrop-filter: blur(var(--blur-soft));
  box-shadow: var(--shadow-2);
  overflow: hidden;
  animation: scn-in 600ms var(--ease-out-fancy) both;
}
@keyframes scn-in {
  from { opacity: 0; transform: translateY(-8px); }
  to { opacity: 1; transform: none; }
}
.scn--collapsed { width: auto; max-width: 300px; border-color: var(--gold-line); }
.scn--mobile {
  left: 8px;
  /* Below the mobile top bar and the demand strip. */
  top: calc(env(safe-area-inset-top, 0px) + 128px);
  width: min(300px, calc(100vw - 16px));
  z-index: 4;
}
.scn--mobile.scn--collapsed { width: auto; max-width: calc(100vw - 16px); }
.scn--mobile.scn--collapsed .scn__title { flex: 0 1 auto; }
.scn--urgent { border-color: rgba(232, 97, 90, 0.7); }

.scn__head {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 12px;
  background: linear-gradient(180deg, rgba(245, 196, 81, 0.12), rgba(245, 196, 81, 0.02));
  border: none;
  color: var(--c-text);
  text-align: left;
}
.scn__icon { font-size: 16px; }
.scn__title {
  flex: 1;
  min-width: 0;
  font-size: 12.5px;
  font-weight: 600;
  letter-spacing: 0.03em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.scn__count {
  font-size: 11px;
  padding: 2px 7px;
  border-radius: var(--r-pill);
  background: var(--gold-fill-strong);
  color: var(--c-accent);
  font-variant-numeric: tabular-nums;
}
.scn__time {
  font-size: 11px;
  color: var(--c-text-dim);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.scn--urgent .scn__time { color: var(--c-danger); font-weight: 600; }

.scn__body { padding: 10px 12px 12px; display: flex; flex-direction: column; gap: 10px; }
.scn__clock small, .scn__pace {
  font-size: 10.5px;
  color: var(--c-text-dim);
  letter-spacing: 0.04em;
  font-variant-numeric: tabular-nums;
}
.scn__clock-bar, .scn__bar {
  height: 4px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
}
.scn__clock-bar { margin-bottom: 4px; }
.scn__clock-bar i {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, #7dc5ff, var(--c-accent) 60%, var(--c-danger));
  background-size: 300px 100%;
  transition: width 600ms linear;
}
.scn__goals { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 9px; }
.scn__goals li { display: flex; gap: 8px; align-items: flex-start; }
.scn__check {
  flex: none;
  width: 16px;
  height: 16px;
  margin-top: 1px;
  border-radius: 5px;
  border: 1px solid var(--gold-line-strong);
  display: grid;
  place-items: center;
  font-size: 11px;
  color: #10131f;
}
.scn__goal--done .scn__check { background: var(--c-good); border-color: var(--c-good); }
.scn__goal-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.scn__goal-row { display: flex; justify-content: space-between; gap: 8px; font-size: 12.5px; }
.scn__goal-row em {
  font-style: normal;
  font-size: 11px;
  color: var(--c-text-dim);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.scn__goal--done .scn__goal-row span { color: var(--c-good); }
.scn__bar i {
  display: block;
  height: 100%;
  background: var(--c-accent);
  border-radius: 2px;
  transition: width 500ms var(--ease-out-fancy);
}
.scn__goal--done .scn__bar i { background: var(--c-good); }
.scn__chips { display: flex; flex-wrap: wrap; gap: 5px; }
.scn__chips span {
  display: inline-flex;
  gap: 4px;
  align-items: center;
  font-size: 10.5px;
  padding: 3px 7px;
  border-radius: var(--r-pill);
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid var(--line-soft);
  color: var(--c-text-dim);
}
.scn__chips i { font-style: normal; }
</style>
