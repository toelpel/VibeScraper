<script setup lang="ts">
import { isWeekend, weekdayLabel } from "@vibescraper/shared";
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
  return {
    day,
    time: `${hh}:${mm}`,
    weekday: weekdayLabel(total),
    weekend: isWeekend(total),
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
    <div class="clock-hud__date">
      <span class="clock-hud__day">
        Tag {{ clockDisplay.day }}
        <span :class="['clock-hud__weekday', { 'clock-hud__weekday--weekend': clockDisplay.weekend }]">
          · {{ clockDisplay.weekday }}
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
</template>
