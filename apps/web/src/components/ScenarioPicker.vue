<script setup lang="ts">
import {
  dailyChallenge,
  dailyKey,
  dailySeed,
  describeRules,
  generateChallenge,
  MEDAL_META,
  objectiveProgress,
  createScenarioState,
  SCENARIOS,
  type ScenarioDef,
} from "@vibescraper/shared";
import { computed, onMounted, onUnmounted, ref } from "vue";
import { loadRecords } from "../lib/records.js";

/**
 * Scenario picker — the replay hub on the start screen. Left: the list
 * (daily challenge, random challenge, handcrafted scenarios with the
 * player's best medal). Right: the briefing for the selected one.
 */
const emit = defineEmits<{
  close: [];
  start: [def: ScenarioDef, seed: number];
}>();

const records = loadRecords();
const today = dailyKey();
const daily = dailyChallenge(today);

const randomSeed = ref(Math.floor(Math.random() * 2 ** 31));
const random = computed(() => {
  const def = generateChallenge(randomSeed.value);
  return { ...def, title: `Zufall · ${def.title}` };
});

const selectedId = ref<string>(daily.id);

const entries = computed(() => [
  { def: daily, group: "Heute" },
  { def: random.value, group: "Heute" },
  ...SCENARIOS.map((def) => ({ def, group: "Szenarien" })),
]);

const selected = computed<ScenarioDef>(
  () => entries.value.find((e) => e.def.id === selectedId.value)?.def ?? daily,
);

const isRandom = computed(() => selected.value.id === random.value.id);

function reroll() {
  randomSeed.value = Math.floor(Math.random() * 2 ** 31);
  selectedId.value = random.value.id;
}

/** Objective labels come from the same code the in-game HUD uses. */
const objectiveLabels = computed(() => {
  const preview = createScenarioState(selected.value, 1);
  return selected.value.objectives.map((o) => objectiveProgress(o, preview).label);
});

const ruleChips = computed(() => describeRules(selected.value.rules));

const medals = computed(() => selected.value.medals);

function medalIcon(id: string): string {
  const rec = records[id];
  return rec ? MEDAL_META[rec.medal].icon : "";
}

const medalCount = computed(
  () => SCENARIOS.filter((s) => records[s.id] !== undefined).length,
);

const difficultyLabel = ["", "leicht", "mittel", "schwer"] as const;

function start() {
  const def = selected.value;
  // The daily uses a fixed seed so world events line up for everyone.
  const seed = def.id === daily.id ? dailySeed(today) : Math.floor(Math.random() * 2 ** 31);
  emit("start", def, seed);
}

function onKey(e: KeyboardEvent) {
  if (e.key === "Escape") emit("close");
}
onMounted(() => window.addEventListener("keydown", onKey));
onUnmounted(() => window.removeEventListener("keydown", onKey));
</script>

<template>
  <div class="scrim" @click="emit('close')"></div>
  <div class="picker" role="dialog" aria-label="Szenarien" @click.stop>
    <header class="picker__head">
      <div>
        <h2>Szenarien &amp; Challenges</h2>
        <p>Gleiche Stadt, andere Regeln. Jeder Lauf zählt für die Ruhmeshalle.</p>
      </div>
      <div class="picker__tally" title="Gewonnene Szenarien">
        <strong>{{ medalCount }}</strong><span>/ {{ SCENARIOS.length }}</span>
        <small>Medaillen</small>
      </div>
      <button class="picker__close" title="Schliessen (Esc)" @click="emit('close')">×</button>
    </header>

    <div class="picker__body">
      <ul class="picker__list">
        <template v-for="(entry, i) in entries" :key="entry.def.id">
          <li v-if="i === 0 || entries[i - 1]!.group !== entry.group" class="picker__group">
            {{ entry.group }}
          </li>
          <li>
            <button
              :class="['picker__item', { 'picker__item--active': entry.def.id === selectedId }]"
              @click="selectedId = entry.def.id"
            >
              <span class="picker__icon">{{ entry.def.icon }}</span>
              <span class="picker__text">
                <strong>{{ entry.def.title }}</strong>
                <small>{{ entry.def.tagline }}</small>
              </span>
              <span v-if="medalIcon(entry.def.id)" class="picker__medal">{{ medalIcon(entry.def.id) }}</span>
            </button>
          </li>
        </template>
      </ul>

      <section class="brief">
        <div class="brief__title">
          <span class="brief__icon">{{ selected.icon }}</span>
          <div>
            <h3>{{ selected.title }}</h3>
            <small>
              <template v-if="selected.id === daily.id">{{ today }} · für alle gleich</template>
              <template v-else>Schwierigkeit: {{ difficultyLabel[selected.difficulty] }}</template>
            </small>
          </div>
          <button v-if="isRandom" class="brief__reroll" @click="reroll">🎲 neu würfeln</button>
        </div>

        <p v-for="(para, i) in selected.intro" :key="i" class="brief__para">{{ para }}</p>

        <h4>Ziele</h4>
        <ul class="brief__goals">
          <li v-for="label in objectiveLabels" :key="label">{{ label }}</li>
        </ul>

        <h4>Regeln</h4>
        <div class="brief__chips">
          <span v-for="chip in ruleChips" :key="chip.label" class="brief__chip">
            <i>{{ chip.icon }}</i>{{ chip.label }}
          </span>
          <span v-if="ruleChips.length === 0" class="brief__chip">Sandbox-Regeln</span>
        </div>

        <h4>Medaillen</h4>
        <div class="brief__medals">
          <span>🥇 ≤ {{ medals.goldDays }} Tage</span>
          <span>🥈 ≤ {{ medals.silverDays }} Tage</span>
          <span>🥉 geschafft</span>
        </div>

        <div v-if="records[selected.id]" class="brief__best">
          Bestleistung: {{ MEDAL_META[records[selected.id]!.medal].icon }}
          {{ records[selected.id]!.days.toFixed(1) }} Tage ·
          {{ records[selected.id]!.score.toLocaleString("en-US") }} Punkte
        </div>

        <div class="brief__actions">
          <button class="menu-btn" @click="emit('close')">zurück</button>
          <button class="menu-btn menu-btn__primary" @click="start">starten</button>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.picker {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: min(980px, calc(100vw - 32px));
  max-height: calc(100vh - 48px);
  display: flex;
  flex-direction: column;
  background: var(--c-surface-strong);
  border: 1px solid var(--c-hud-border);
  border-radius: 18px;
  box-shadow: 0 30px 60px -20px rgba(0, 0, 0, 0.7);
  z-index: 11;
  animation: picker-in 420ms var(--ease-out-fancy);
  overflow: hidden;
}
@keyframes picker-in {
  from { opacity: 0; transform: translate(-50%, -46%); }
  to { opacity: 1; transform: translate(-50%, -50%); }
}
.picker__head {
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 22px 26px 18px;
  border-bottom: 1px solid var(--gold-line);
}
.picker__head > div:first-child { flex: 1; min-width: 0; }
.picker__head h2 {
  margin: 0;
  font-family: var(--font-display);
  font-size: 24px;
  letter-spacing: 0.08em;
  color: var(--c-accent);
}
.picker__head p {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--c-text-dim);
}
.picker__tally {
  display: grid;
  grid-template-columns: auto auto;
  align-items: baseline;
  column-gap: 4px;
  font-variant-numeric: tabular-nums;
  color: var(--c-text-dim);
}
.picker__tally strong { font-size: 24px; color: var(--c-accent); }
.picker__tally small {
  grid-column: 1 / -1;
  font-size: 10px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
}
.picker__close {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 1px solid var(--line-mid);
  background: transparent;
  color: var(--c-text-dim);
  font-size: 20px;
  line-height: 1;
}
.picker__close:hover { color: var(--c-text); border-color: var(--gold-line-strong); }

.picker__body {
  display: grid;
  grid-template-columns: minmax(260px, 340px) 1fr;
  min-height: 0;
  flex: 1;
}
.picker__list {
  list-style: none;
  margin: 0;
  padding: 12px;
  overflow-y: auto;
  border-right: 1px solid var(--line-soft);
  /* Fade the last row so a clipped item reads as "scroll for more". */
  mask-image: linear-gradient(to bottom, #000 calc(100% - 36px), transparent);
  padding-bottom: 28px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.picker__group {
  padding: 10px 10px 4px;
  font-size: 10px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--c-text-mute);
}
.picker__item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border-radius: var(--r-md);
  border: 1px solid transparent;
  background: transparent;
  color: var(--c-text);
  text-align: left;
  transition: background 180ms ease, border-color 180ms ease;
}
.picker__item:hover { background: rgba(255, 255, 255, 0.04); }
.picker__item--active {
  background: var(--gold-fill);
  border-color: var(--gold-line-strong);
}
.picker__icon { font-size: 24px; width: 30px; text-align: center; flex: none; }
.picker__text { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
.picker__text strong { font-size: 14px; font-weight: 600; }
.picker__text small {
  font-size: 11.5px;
  color: var(--c-text-dim);
  line-height: 1.35;
}
.picker__medal { font-size: 20px; flex: none; }

.brief {
  padding: 22px 26px 22px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.brief__title { display: flex; align-items: center; gap: 14px; }
.brief__icon { font-size: 40px; }
.brief__title h3 {
  margin: 0;
  font-family: var(--font-display);
  font-size: 22px;
  letter-spacing: 0.04em;
  color: var(--c-text);
}
.brief__title small {
  font-size: 11px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--c-text-dim);
}
.brief__title > div { flex: 1; min-width: 0; }
.brief__reroll {
  padding: 8px 12px;
  border-radius: var(--r-pill);
  border: 1px solid var(--gold-line-strong);
  background: var(--gold-fill);
  color: var(--c-accent);
  font-size: 12px;
}
.brief__reroll:hover { background: var(--gold-fill-strong); }
.brief__para {
  margin: 0;
  font-size: 14px;
  line-height: 1.6;
  color: #d9d9d2;
  max-width: 62ch;
}
.brief h4 {
  margin: 10px 0 0;
  font-size: 10px;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: var(--c-accent);
  font-weight: 600;
}
.brief__goals {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.brief__goals li {
  font-size: 14px;
  padding-left: 22px;
  position: relative;
}
.brief__goals li::before {
  content: "◇";
  position: absolute;
  left: 2px;
  color: var(--c-accent);
}
.brief__chips, .brief__medals { display: flex; flex-wrap: wrap; gap: 8px; }
.brief__chip, .brief__medals span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-radius: var(--r-pill);
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid var(--line-mid);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.brief__chip i { font-style: normal; }
.brief__best {
  margin-top: 4px;
  font-size: 13px;
  color: var(--c-good);
  font-variant-numeric: tabular-nums;
}
.brief__actions {
  margin-top: auto;
  padding-top: 16px;
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}
.brief__actions .menu-btn { min-width: 120px; padding: 12px 18px; }

@media (max-width: 760px) {
  .picker { max-height: calc(100vh - 16px); }
  .picker__head { padding: 14px 16px 12px; gap: 12px; }
  .picker__head h2 { font-size: 17px; }
  .picker__head p { display: none; }
  .picker__list { mask-image: none; padding-bottom: 12px; }
  .brief { padding: 16px; }
  .brief__title h3 { font-size: 18px; }
  .brief__icon { font-size: 30px; }
  .picker__body { grid-template-columns: 1fr; overflow-y: auto; }
  .picker__list {
    flex-direction: row;
    overflow-x: auto;
    border-right: none;
    border-bottom: 1px solid var(--line-soft);
  }
  .picker__list li { flex: none; }
  .picker__group { display: none; }
  .picker__item { width: 220px; }
  .brief { overflow: visible; }
}
</style>
