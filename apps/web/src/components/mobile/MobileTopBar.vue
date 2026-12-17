<script setup lang="ts">
/**
 * MobileTopBar — slim, single-line status header for mobile.
 *
 * Replaces the desktop StatusBar + ClockHud + PulseBar trio with one tight
 * row at the top of the screen:
 *   [ ⟵ ]  Cash · ±Income          ⏱ HH:MM   ⏸ ▶ ▶▶ ▶▶▶
 *
 * Tower name, tech-points, vital signs, and tutorial reset live in the
 * "Mehr" sheet to keep the bar uncluttered.
 */
import {
  computeEventModifiers,
  applyScenarioIncome,
  computeIncomeForTick,
  computeRoomFill,
  computeSynergies,
  computeTechModifiers,
} from "@vibescraper/shared";
import { computed } from "vue";
import { saveDb as api } from "../../lib/save-db.js";
import { useClockStore, type SimSpeed } from "../../stores/clock.js";
import { useGameStore } from "../../stores/game.js";
import { useSessionStore } from "../../stores/session.js";

const game = useGameStore();
const session = useSessionStore();
const clock = useClockStore();

const cashShort = computed(() => formatShortMoney(game.state.cash));
const synergies = computed(() => computeSynergies(game.state.rooms));
const techMods = computed(() => computeTechModifiers(game.state.unlockedNodes ?? []));
const eventMods = computed(() =>
  computeEventModifiers(game.state.events ?? [], game.state.tick),
);
const incomeNet = computed(() =>
  applyScenarioIncome(
    computeIncomeForTick(
      game.state.rooms,
      game.state.tick,
      synergies.value,
      techMods.value,
      eventMods.value,
      computeRoomFill(game.state),
    ),
    game.state.scenario?.rules,
  ),
);
const incomeDisplay = computed(() => {
  const v = incomeNet.value;
  const sign = v >= 0 ? "+" : "−";
  return `${sign}${formatShortMoney(Math.abs(v))}/min`;
});
const incomePositive = computed(() => incomeNet.value >= 0);

const time = computed(() => {
  const total = game.state.tick;
  const minutes = total % (24 * 60);
  const hh = Math.floor(minutes / 60).toString().padStart(2, "0");
  const mm = (minutes % 60).toString().padStart(2, "0");
  return `${hh}:${mm}`;
});

const speeds: { label: string; value: SimSpeed; aria: string }[] = [
  { label: "II", value: 0, aria: "Pause" },
  { label: "1×", value: 1, aria: "Normal" },
  { label: "3×", value: 3, aria: "Schnell" },
  { label: "9×", value: 9, aria: "Sehr schnell" },
];

function formatShortMoney(v: number): string {
  const sign = v < 0 ? "-" : "";
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(abs >= 10_000_000 ? 1 : 2)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  return `${sign}$${abs}`;
}

async function onBack() {
  clock.pause();
  if (session.activeSaveId != null) {
    try { await api.updateSave(session.activeSaveId, game.state); } catch { /* ignore */ }
  }
  session.backToStart();
}
</script>

<template>
  <header class="mobile-top">
    <button class="mobile-top__back" aria-label="Zurück zum Hauptmenü" @click="onBack">⟵</button>

    <div class="mobile-top__money">
      <strong class="mobile-top__cash">{{ cashShort }}</strong>
      <span :class="['mobile-top__income', incomePositive ? 'mobile-top__income--good' : 'mobile-top__income--bad']">{{ incomeDisplay }}</span>
    </div>

    <div class="mobile-top__time">
      <span class="mobile-top__clock">{{ time }}</span>
    </div>

    <div class="mobile-top__speeds" role="group" aria-label="Spielgeschwindigkeit">
      <button
        v-for="s in speeds"
        :key="s.value"
        :class="['mobile-top__speed', { 'mobile-top__speed--active': clock.speed === s.value }]"
        :aria-label="s.aria"
        @click="clock.setSpeed(s.value)"
      >{{ s.label }}</button>
    </div>
  </header>
</template>

<style scoped>
.mobile-top {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 12;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: max(env(safe-area-inset-top), 6px) 10px 8px;
  background: linear-gradient(180deg, rgba(8, 10, 22, 0.92), rgba(8, 10, 22, 0.7) 80%, transparent);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  font-variant-numeric: tabular-nums;
  font-family: var(--font-body);
  user-select: none;
  pointer-events: none;
}
.mobile-top > * { pointer-events: auto; }

.mobile-top__back {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid var(--line-soft);
  color: var(--c-text);
  font-size: 16px;
  flex-shrink: 0;
  transition: background 160ms ease, border-color 160ms ease;
}
.mobile-top__back:active {
  background: rgba(245, 196, 81, 0.12);
  border-color: var(--gold-line-strong);
}

.mobile-top__money {
  display: flex;
  flex-direction: column;
  gap: 1px;
  line-height: 1.05;
  flex: 1 1 auto;
  min-width: 0;
}
.mobile-top__cash {
  font-family: var(--font-mono);
  font-size: 14px;
  letter-spacing: 0.02em;
}
.mobile-top__income {
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.02em;
}
.mobile-top__income--good { color: var(--c-good); }
.mobile-top__income--bad { color: var(--c-danger); }

.mobile-top__time {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
  line-height: 1.05;
}
.mobile-top__clock {
  font-family: var(--font-mono);
  font-size: 14px;
  color: var(--c-accent);
  letter-spacing: 0.04em;
}

.mobile-top__speeds {
  display: flex;
  gap: 2px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid var(--line-soft);
  border-radius: 10px;
  padding: 2px;
  flex-shrink: 0;
}
.mobile-top__speed {
  min-width: 28px;
  height: 28px;
  padding: 0 6px;
  border-radius: 7px;
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--c-text-dim);
  background: transparent;
  transition: all 140ms ease;
}
.mobile-top__speed--active {
  background: var(--gold-fill-strong);
  color: var(--c-accent);
  box-shadow: var(--gold-glow-soft);
}
</style>
