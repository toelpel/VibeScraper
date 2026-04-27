<script setup lang="ts">
import { isEventActive } from "@vibescraper/shared";
import { computed } from "vue";
import { useGameStore } from "../stores/game.js";

const game = useGameStore();
const active = computed(() =>
  (game.state.events ?? []).filter((e) => isEventActive(e, game.state.tick)),
);

function remainingMin(e: { startTick: number; durationMin: number }) {
  return Math.max(0, e.startTick + e.durationMin - game.state.tick);
}
</script>

<template>
  <div v-if="active.length > 0" class="events-hud">
    <div
      v-for="e in active"
      :key="e.id"
      class="events-hud__chip"
      :title="e.blurb"
    >
      <span class="events-hud__icon">{{ e.icon }}</span>
      <span class="events-hud__title">{{ e.title }}</span>
      <span class="events-hud__time">{{ remainingMin(e) }}m</span>
    </div>
  </div>
</template>
