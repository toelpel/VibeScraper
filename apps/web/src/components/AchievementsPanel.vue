<script setup lang="ts">
import { ACHIEVEMENTS, MEDAL_META, SCENARIOS } from "@vibescraper/shared";
import { computed, onMounted, onUnmounted } from "vue";
import { loadEarned } from "../lib/achievements.js";
import { loadRecords } from "../lib/records.js";

/**
 * Ruhmeshalle — everything the player has earned across all towers:
 * achievements (grouped) and the best medal per scenario.
 */
const emit = defineEmits<{ close: [] }>();

const earned = loadEarned();
const records = loadRecords();

const groups = computed(() => {
  const map = new Map<string, typeof ACHIEVEMENTS[number][]>();
  for (const a of ACHIEVEMENTS) {
    if (!map.has(a.group)) map.set(a.group, []);
    map.get(a.group)!.push(a);
  }
  return [...map.entries()];
});

const earnedCount = computed(() => ACHIEVEMENTS.filter((a) => earned[a.id] !== undefined).length);
const ratio = computed(() => earnedCount.value / ACHIEVEMENTS.length);

function dateLabel(iso: string | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("de-CH");
}

function onKey(e: KeyboardEvent) {
  if (e.key === "Escape") emit("close");
}
onMounted(() => window.addEventListener("keydown", onKey));
onUnmounted(() => window.removeEventListener("keydown", onKey));
</script>

<template>
  <div class="scrim" @click="emit('close')"></div>
  <div class="hall" role="dialog" aria-label="Ruhmeshalle" @click.stop>
    <header class="hall__head">
      <div class="hall__title">
        <h2>Ruhmeshalle</h2>
        <p>Was du über alle Türme hinweg erreicht hast.</p>
      </div>
      <div class="hall__meter">
        <strong>{{ earnedCount }}<span>/ {{ ACHIEVEMENTS.length }}</span></strong>
        <div class="hall__bar"><i :style="{ width: `${ratio * 100}%` }"></i></div>
      </div>
      <button class="hall__close" title="Schliessen (Esc)" @click="emit('close')">×</button>
    </header>

    <div class="hall__body">
      <section>
        <h3>Szenario-Medaillen</h3>
        <div class="hall__medals">
          <div
            v-for="s in SCENARIOS"
            :key="s.id"
            :class="['medal', { 'medal--earned': records[s.id] }]"
            :title="records[s.id] ? `${records[s.id]!.days.toFixed(1)} Tage · ${records[s.id]!.score} Punkte` : 'Noch nicht gewonnen'"
          >
            <span class="medal__icon">{{ records[s.id] ? MEDAL_META[records[s.id]!.medal].icon : s.icon }}</span>
            <span class="medal__name">{{ s.title }}</span>
          </div>
        </div>
      </section>

      <section v-for="[group, items] in groups" :key="group">
        <h3>{{ group }}</h3>
        <div class="hall__grid">
          <div
            v-for="a in items"
            :key="a.id"
            :class="['ach', { 'ach--earned': earned[a.id] !== undefined }]"
          >
            <span class="ach__icon">{{ a.icon }}</span>
            <div class="ach__text">
              <strong>{{ a.title }}</strong>
              <small>{{ a.blurb }}</small>
            </div>
            <span v-if="earned[a.id]" class="ach__date">{{ dateLabel(earned[a.id]) }}</span>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.hall {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: min(900px, calc(100vw - 32px));
  max-height: calc(100vh - 48px);
  display: flex;
  flex-direction: column;
  background: var(--c-surface-strong);
  border: 1px solid var(--c-hud-border);
  border-radius: 18px;
  box-shadow: 0 30px 60px -20px rgba(0, 0, 0, 0.7);
  z-index: 11;
  overflow: hidden;
  animation: hall-in 420ms var(--ease-out-fancy);
}
@keyframes hall-in {
  from { opacity: 0; transform: translate(-50%, -46%); }
  to { opacity: 1; transform: translate(-50%, -50%); }
}
.hall__head {
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 22px 26px 18px;
  border-bottom: 1px solid var(--gold-line);
}
.hall__title { flex: 1; min-width: 0; }
.hall__title h2 {
  margin: 0;
  font-family: var(--font-display);
  font-size: 24px;
  letter-spacing: 0.08em;
  color: var(--c-accent);
}
.hall__title p { margin: 4px 0 0; font-size: 13px; color: var(--c-text-dim); }
.hall__meter { width: 150px; display: flex; flex-direction: column; gap: 6px; }
.hall__meter strong { font-size: 22px; color: var(--c-accent); font-variant-numeric: tabular-nums; }
.hall__meter span { font-size: 13px; color: var(--c-text-dim); margin-left: 4px; font-weight: 400; }
.hall__bar { height: 5px; border-radius: 3px; background: rgba(255, 255, 255, 0.08); overflow: hidden; }
.hall__bar i { display: block; height: 100%; background: linear-gradient(90deg, var(--c-accent-warm), var(--c-accent)); }
.hall__close {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 1px solid var(--line-mid);
  background: transparent;
  color: var(--c-text-dim);
  font-size: 20px;
  line-height: 1;
}
.hall__close:hover { color: var(--c-text); border-color: var(--gold-line-strong); }
.hall__body { padding: 8px 26px 24px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; }
.hall__body h3 {
  margin: 16px 0 10px;
  font-size: 10px;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: var(--c-accent);
  font-weight: 600;
}
.hall__medals { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 8px; }
.medal {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 12px;
  border-radius: var(--r-md);
  border: 1px solid var(--line-soft);
  background: rgba(255, 255, 255, 0.02);
  color: var(--c-text-mute);
}
.medal__icon { font-size: 20px; filter: grayscale(1) opacity(0.5); }
.medal__name { font-size: 12.5px; }
.medal--earned { border-color: var(--gold-line-strong); background: var(--gold-fill); color: var(--c-text); }
.medal--earned .medal__icon { filter: none; }

.hall__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 8px; }
.ach {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border-radius: var(--r-md);
  border: 1px solid var(--line-soft);
  background: rgba(255, 255, 255, 0.02);
}
.ach__icon {
  flex: none;
  width: 38px;
  height: 38px;
  display: grid;
  place-items: center;
  font-size: 20px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.04);
  filter: grayscale(1) opacity(0.45);
}
.ach__text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.ach__text strong { font-size: 13px; color: var(--c-text-dim); }
.ach__text small { font-size: 11.5px; line-height: 1.35; color: var(--c-text-mute); }
.ach__date { font-size: 10px; color: var(--c-text-dim); font-variant-numeric: tabular-nums; }
.ach--earned { border-color: var(--gold-line-strong); background: var(--gold-fill); }
.ach--earned .ach__icon { filter: none; background: var(--gold-fill-strong); box-shadow: var(--gold-glow-soft); }
.ach--earned .ach__text strong { color: var(--c-accent); }
.ach--earned .ach__text small { color: var(--c-text-dim); }
</style>
