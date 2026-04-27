<script setup lang="ts">
import { describeEventEffect, isEventActive, type WorldEvent } from "@vibescraper/shared";
import { computed } from "vue";
import { useGameStore } from "../stores/game.js";

const game = useGameStore();
const active = computed(() =>
  (game.state.events ?? []).filter((e) => isEventActive(e, game.state.tick)),
);

function remainingMin(e: WorldEvent) {
  return Math.max(0, e.startTick + e.durationMin - game.state.tick);
}

function progress(e: WorldEvent): number {
  const elapsed = game.state.tick - e.startTick;
  return Math.max(0, Math.min(1, elapsed / e.durationMin));
}

function severityClass(e: WorldEvent): string {
  if (e.severity === "positive") return "events-hud__chip--good";
  if (e.severity === "negative") return "events-hud__chip--bad";
  return "events-hud__chip--neutral";
}

function effectChips(e: WorldEvent) {
  return describeEventEffect(e);
}

function formatRemaining(min: number): string {
  if (min >= 60) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return m === 0 ? `${h}h` : `${h}h ${m}m`;
  }
  return `${min}m`;
}
</script>

<template>
  <div v-if="active.length > 0" class="events-hud">
    <div
      v-for="e in active"
      :key="e.id"
      class="events-hud__chip"
      :class="severityClass(e)"
      :title="e.blurb"
    >
      <div class="events-hud__row">
        <span class="events-hud__icon">{{ e.icon }}</span>
        <div class="events-hud__main">
          <div class="events-hud__head">
            <span class="events-hud__title">{{ e.title }}</span>
            <span class="events-hud__time">{{ formatRemaining(remainingMin(e)) }}</span>
          </div>
          <div class="events-hud__effects">
            <span
              v-for="(eff, i) in effectChips(e)"
              :key="i"
              class="events-hud__effect"
              :class="{
                'events-hud__effect--good': eff.sign === 1,
                'events-hud__effect--bad': eff.sign === -1,
              }"
            >{{ eff.label }}</span>
          </div>
        </div>
      </div>
      <div class="events-hud__progress">
        <div
          class="events-hud__progress-bar"
          :style="{ width: `${(1 - progress(e)) * 100}%` }"
        ></div>
      </div>
    </div>
  </div>
</template>
