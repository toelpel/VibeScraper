<script setup lang="ts">
import { computeVibe, VIBE_META } from "@vibescraper/shared";
import { computed } from "vue";
import { useGameStore } from "../stores/game.js";

const game = useGameStore();
const reading = computed(() => computeVibe(game.state.rooms));
const meta = computed(() => VIBE_META[reading.value.vibe]);
const bar = computed(() => {
  const entries = Object.entries(reading.value.scores).filter(([k]) => k !== "neutral");
  const total = entries.reduce((s, [, v]) => s + v, 0);
  return total === 0
    ? []
    : entries.map(([k, v]) => ({
        key: k,
        ratio: v / total,
        color: VIBE_META[k as keyof typeof VIBE_META].color,
      }));
});
</script>

<template>
  <div class="vibe-indicator" :title="meta.blurb">
    <div class="vibe-indicator__head">
      <small>Charakter</small>
      <strong :style="{ color: meta.color }">{{ meta.label }}</strong>
    </div>
    <div class="vibe-indicator__bar">
      <span
        v-for="seg in bar"
        :key="seg.key"
        :style="{ flex: seg.ratio, background: seg.color }"
      ></span>
      <span v-if="bar.length === 0" class="vibe-indicator__empty"></span>
    </div>
  </div>
</template>
