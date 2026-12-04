<script setup lang="ts">
/**
 * PulseBar — unified "vital signs" strip for the tower.
 *
 * Replaces three separate floating chips (OccupancyHud, CommuteHud,
 * VibeIndicator) with a single horizontal pill anchored under the clock.
 * Each cell is laid out as a bar-with-label so the player can scan all
 * three vitals in one fixation.
 */
import {
  computeCommute,
  computeVibe,
  formatCommute,
  gradeLabel,
  totalOccupancyFromState,
  VIBE_META,
} from "@vibescraper/shared";
import { computed } from "vue";
import { useElevatorStore } from "../stores/elevator.js";
import { useGameStore } from "../stores/game.js";
import { useOccupancyStore } from "../stores/occupancy.js";

const game = useGameStore();
const elevator = useElevatorStore();
const occupancyStore = useOccupancyStore();

// Capacity stays from the static room sum; the headcount comes from the
// live person-sim so it matches the avatars on screen instead of the old
// `persons.length + diurnal-wave` mash-up.
const occ = computed(() => {
  const base = totalOccupancyFromState(game.state);
  const people = occupancyStore.towerHeadcount;
  const ratio = base.capacity === 0 ? 0 : people / base.capacity;
  return { people, capacity: base.capacity, ratio };
});
const commute = computed(() =>
  // Pass the live per-shaft queue depth so the chip reflects real-time
  // congestion (overloaded shafts, freshly-recovered cabs) instead of
  // staying smug at the static `towerPopulation/shafts` estimate.
  computeCommute(game.state.rooms, game.state.persons, {
    queueByShaft: elevator.queueByShaft,
  }),
);
const vibeReading = computed(() => computeVibe(game.state.rooms));
const vibeMeta = computed(() => VIBE_META[vibeReading.value.vibe]);

const vibeBar = computed(() => {
  const entries = Object.entries(vibeReading.value.scores).filter(([k]) => k !== "neutral");
  const total = entries.reduce((s, [, v]) => s + v, 0);
  return total === 0
    ? []
    : entries
        .filter(([, v]) => v > 0)
        .map(([k, v]) => ({
          key: k,
          ratio: v / total,
          color: VIBE_META[k as keyof typeof VIBE_META].color,
        }));
});

const gradeColor: Record<string, string> = {
  excellent: "#9de6a8",
  good: "#bfe6a8",
  ok: "#f5c451",
  bad: "#ff9a6a",
  terrible: "#e8615a",
};
const commuteColor = computed(() =>
  commute.value.sampleSize > 0 ? gradeColor[commute.value.grade] ?? "var(--c-text)" : "var(--c-text-mute)",
);

const occupancyTooltip =
  "Wer in diesem Moment im Tower ist / Plätze insgesamt. Für die Sterne zählen alle Bewohner, Angestellten und Besucher — siehe Fortschritt unter den Sternen.";
const vibeTooltip = computed(() => vibeMeta.value.blurb);
const commuteTooltip =
  "Durchschnittlicher Arbeitsweg der Bewohner.\n" +
  "Unter 30 min macht glücklich, ab 60 min kostet es Glück.";
</script>

<template>
  <div class="pulse-bar">
    <!-- Menschen / Kapazität -->
    <div class="pulse-bar__cell" :title="occupancyTooltip">
      <div class="pulse-bar__row">
        <span class="pulse-bar__label">Anwesend</span>
        <span class="pulse-bar__value">
          {{ occ.people }}<span class="pulse-bar__sep">/</span>{{ occ.capacity }}
        </span>
      </div>
      <div class="pulse-bar__bar">
        <span class="pulse-bar__bar-fill pulse-bar__bar-fill--occ" :style="{ width: `${Math.min(100, occ.ratio * 100)}%` }"></span>
      </div>
    </div>

    <div class="pulse-bar__divider"></div>

    <!-- Charakter / Vibe -->
    <div class="pulse-bar__cell" :title="vibeTooltip">
      <div class="pulse-bar__row">
        <span class="pulse-bar__label">Charakter</span>
        <span class="pulse-bar__value pulse-bar__value--vibe" :style="{ color: vibeMeta.color }">
          {{ vibeMeta.label }}
        </span>
      </div>
      <div class="pulse-bar__bar pulse-bar__bar--multi">
        <span
          v-for="seg in vibeBar"
          :key="seg.key"
          class="pulse-bar__bar-seg"
          :style="{ flex: seg.ratio, background: seg.color }"
        ></span>
        <span v-if="vibeBar.length === 0" class="pulse-bar__bar-empty"></span>
      </div>
    </div>

    <div class="pulse-bar__divider"></div>

    <!-- Pendelzeit -->
    <div class="pulse-bar__cell" :title="commuteTooltip">
      <div class="pulse-bar__row">
        <span class="pulse-bar__label">Pendelzeit</span>
        <span class="pulse-bar__value" :style="{ color: commuteColor }">
          <template v-if="commute.sampleSize > 0">
            {{ formatCommute(commute.averageMinutes) }}
            <span class="pulse-bar__grade">· {{ gradeLabel(commute.grade) }}</span>
          </template>
          <template v-else>—</template>
        </span>
      </div>
      <div class="pulse-bar__bar">
        <span
          v-if="commute.sampleSize > 0"
          class="pulse-bar__bar-fill"
          :style="{ width: `${Math.min(100, (1 - Math.min(commute.averageMinutes / 60, 1)) * 100)}%`, background: commuteColor }"
        ></span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pulse-bar {
  position: absolute;
  /* Row 2 of the top HUD, right of the ClockHud — both hang off the same
     divide line (play-area centre − 90 px), see .clock-hud in main.css. */
  top: var(--hud-row2-top, 78px);
  left: calc(50% - var(--right-rail-offset) / 2 - 88px);
  min-height: 60px;
  align-items: center;
  display: flex;
  align-items: stretch;
  gap: 0;
  padding: 8px 4px;
  background: var(--surf-1);
  border: 1px solid var(--gold-line);
  border-radius: var(--r-md);
  backdrop-filter: blur(var(--blur-soft));
  -webkit-backdrop-filter: blur(var(--blur-soft));
  box-shadow: var(--shadow-1);
  z-index: 5;
  font-variant-numeric: tabular-nums;
  user-select: none;
}
.pulse-bar__cell {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 124px;
  padding: 2px 14px;
  cursor: help;
}
.pulse-bar__divider {
  width: 1px;
  background: var(--line-soft);
  margin: 4px 0;
}
.pulse-bar__row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  line-height: 1.05;
}
.pulse-bar__label {
  font-size: 9px;
  text-transform: uppercase;
  letter-spacing: 0.18em;
  color: var(--c-text-mute);
}
.pulse-bar__value {
  font-family: var(--font-mono);
  font-size: 13px;
  letter-spacing: 0.02em;
  color: var(--c-text);
}
.pulse-bar__value--vibe {
  font-family: var(--font-body);
  font-weight: 600;
  letter-spacing: 0.04em;
  font-size: 12px;
}
.pulse-bar__sep {
  opacity: 0.4;
  margin: 0 2px;
}
.pulse-bar__grade {
  font-family: var(--font-body);
  font-size: 9px;
  letter-spacing: 0.04em;
  text-transform: lowercase;
  margin-left: 2px;
  opacity: 0.85;
}
.pulse-bar__bar {
  display: flex;
  height: 3px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.06);
  overflow: hidden;
}
.pulse-bar__bar--multi {
  background: rgba(255, 255, 255, 0.04);
}
.pulse-bar__bar-fill {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, var(--c-good), var(--c-accent));
  transition: width 480ms var(--ease-out-fancy), background 220ms ease;
}
.pulse-bar__bar-fill--occ {
  background: linear-gradient(90deg, var(--c-good), var(--c-accent));
}
.pulse-bar__bar-seg {
  transition: flex 480ms var(--ease-out-fancy);
  min-width: 1px;
  opacity: 0.85;
}
.pulse-bar__bar-empty {
  flex: 1;
  background: rgba(255, 255, 255, 0.04);
}
</style>
