<script setup lang="ts">
import { computeCommute, formatCommute, gradeLabel } from "@vibescraper/shared";
import { computed } from "vue";
import { useGameStore } from "../stores/game.js";

const game = useGameStore();

const stats = computed(() =>
  computeCommute(game.state.rooms, game.state.persons),
);

const gradeColor: Record<string, string> = {
  excellent: "#9de6a8",
  good: "#bfe6a8",
  ok: "#f5c451",
  bad: "#ff9a6a",
  terrible: "#e8615a",
};

const color = computed(() => gradeColor[stats.value.grade] ?? "var(--c-text-dim)");
const label = computed(() => gradeLabel(stats.value.grade));

const tooltip =
  "Durchschnittliche Pendelzeit von Zuhause zur Arbeit.\n" +
  "• Aufzug: 6 min/Etage (entspannt) bis 16 min (überlastet).\n" +
  "• Treppe: 20 min/Etage. Ohne Schacht: 45 min/Etage.\n" +
  "• Fußweg: 3 min pro Zelle horizontal.\n" +
  "Tipp: Ein Aufzugsschacht je ~6 Bewohner:innen, oder mehrere parallele Schächte gegen den Stoßzeit-Stau.";
</script>

<template>
  <div
    v-if="stats.sampleSize > 0"
    class="commute-hud"
    :title="tooltip"
  >
    <small>Pendelzeit</small>
    <div class="commute-hud__row">
      <strong :style="{ color }">{{ formatCommute(stats.averageMinutes) }}</strong>
      <span class="commute-hud__grade" :style="{ color }">{{ label }}</span>
    </div>
  </div>
</template>

<style scoped>
.commute-hud {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.commute-hud__row {
  display: flex;
  align-items: baseline;
  gap: 6px;
}
.commute-hud__grade {
  font-size: 10px;
  letter-spacing: 0.04em;
  text-transform: lowercase;
  opacity: 0.85;
}
</style>
