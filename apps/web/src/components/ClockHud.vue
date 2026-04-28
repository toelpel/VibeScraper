<script setup lang="ts">
import {
  dayOfMonth,
  getHoliday,
  getSeason,
  isWeekend,
  monthOfYear,
  MONTH_LABELS_DE,
  SEASON_ICONS,
  SEASON_LABELS_DE,
  weekdayLabel,
} from "@vibescraper/shared";
import { computed } from "vue";
import { useClockStore, type SimSpeed } from "../stores/clock.js";
import { useGameStore } from "../stores/game.js";

const clock = useClockStore();
const game = useGameStore();

const clockDisplay = computed(() => {
  const total = game.state.tick;
  const day = Math.floor(total / (24 * 60)) + 1;
  const minutes = total % (24 * 60);
  const hh = Math.floor(minutes / 60).toString().padStart(2, "0");
  const mm = (minutes % 60).toString().padStart(2, "0");
  const season = getSeason(total);
  const monthIdx = monthOfYear(total);
  const dom = dayOfMonth(total);
  const holiday = getHoliday(total);
  return {
    day,
    time: `${hh}:${mm}`,
    weekday: weekdayLabel(total),
    weekend: isWeekend(total),
    season,
    seasonLabel: SEASON_LABELS_DE[season],
    seasonIcon: SEASON_ICONS[season],
    monthLabel: MONTH_LABELS_DE[monthIdx] ?? "",
    dom,
    holiday,
  };
});

const speeds: { label: string; value: SimSpeed }[] = [
  { label: "II", value: 0 },
  { label: "1×", value: 1 },
  { label: "3×", value: 3 },
  { label: "9×", value: 9 },
];

function setSpeed(s: SimSpeed) {
  clock.setSpeed(s);
}
</script>

<template>
  <div class="clock-hud">
    <div class="clock-hud__date" :title="`Tag ${clockDisplay.day} · ${clockDisplay.seasonLabel}`">
      <span class="clock-hud__row">
        <span :class="`clock-hud__season-icon clock-hud__season-icon--${clockDisplay.season}`">{{ clockDisplay.seasonIcon }}</span>
        <span class="clock-hud__date-text">
          {{ clockDisplay.monthLabel }} {{ clockDisplay.dom }}
          <span :class="['clock-hud__weekday', { 'clock-hud__weekday--weekend': clockDisplay.weekend }]">· {{ clockDisplay.weekday }}</span>
        </span>
      </span>
      <span class="clock-hud__time">{{ clockDisplay.time }}</span>
    </div>
    <div class="clock-hud__speed">
      <button
        v-for="s in speeds"
        :key="s.value"
        :class="['speed-btn', { 'speed-btn--active': clock.speed === s.value }]"
        @click="setSpeed(s.value)"
      >
        {{ s.label }}
      </button>
    </div>
  </div>
  <!-- Holiday badge floats below the clock so it never grows the main chip's
       height (which would otherwise clip the PulseBar). -->
  <div v-if="clockDisplay.holiday" class="clock-hud-holiday" :title="clockDisplay.holiday.blurb">
    <span class="clock-hud-holiday__emoji">{{ clockDisplay.holiday.emoji }}</span>
    <span class="clock-hud-holiday__label">{{ clockDisplay.holiday.label }}</span>
  </div>
</template>
