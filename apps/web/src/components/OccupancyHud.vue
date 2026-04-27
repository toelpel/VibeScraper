<script setup lang="ts">
import { totalOccupancy } from "@vibescraper/shared";
import { computed } from "vue";
import { useGameStore } from "../stores/game.js";

const game = useGameStore();

const occ = computed(() =>
  totalOccupancy(game.state.rooms, game.state.tick, game.state.stars),
);
</script>

<template>
  <div class="occupancy-hud" title="Besucher / Kapazität aktuell">
    <small>Menschen</small>
    <strong>{{ occ.people }}<span class="sep">/</span>{{ occ.capacity }}</strong>
    <div class="occupancy-hud__bar">
      <span :style="{ width: `${Math.min(100, occ.ratio * 100)}%` }"></span>
    </div>
  </div>
</template>
