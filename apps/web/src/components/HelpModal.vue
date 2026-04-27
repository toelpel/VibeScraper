<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import { useUiStore } from "../stores/ui.js";

const open = ref(false);
const ui = useUiStore();

function replayTutorial() {
  ui.tutorialReset();
  open.value = false;
}

function onKey(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
  if (e.key === "?" || (e.shiftKey && e.key === "/") || e.key === "h") {
    e.preventDefault();
    open.value = !open.value;
  } else if (e.key === "Escape" && open.value) {
    open.value = false;
  }
}

onMounted(() => window.addEventListener("keydown", onKey));
onUnmounted(() => window.removeEventListener("keydown", onKey));

const keys: Array<[string, string]> = [
  ["Linksklick", "Raum platzieren oder Detail öffnen"],
  ["Rechtsklick", "Raum abreissen (50% Refund)"],
  ["Drag", "Kamera bewegen"],
  ["Mausrad", "Zoomen"],
  ["W A S D", "Pan"],
  ["+ / −", "Zoom"],
  ["0", "Ansicht zurücksetzen"],
  ["Leertaste", "Pause / Weiter"],
  ["1 / 2 / 3", "Geschwindigkeit 1× / 3× / 9×"],
  ["T", "Tech-Tree öffnen / schliessen"],
  ["M", "Stimmungs-Heatmap an / aus"],
  ["Esc", "Bau-Auswahl abbrechen"],
  ["? oder H", "Diese Hilfe"],
];
</script>

<template>
  <button class="help-btn" :title="'Tastenkürzel (?)'" @click="open = !open">?</button>
  <template v-if="open">
    <div class="scrim" @click="open = false"></div>
    <div class="dialog help-dialog" @click.stop>
      <h2>Tastenkürzel</h2>
      <ul class="help-list">
        <li v-for="[k, label] in keys" :key="k">
          <kbd>{{ k }}</kbd>
          <span>{{ label }}</span>
        </li>
      </ul>
      <div class="dialog__actions">
        <button class="menu-btn menu-btn--ghost" @click="replayTutorial">
          Tutorial neu starten
        </button>
        <button class="menu-btn" @click="open = false">schliessen</button>
      </div>
    </div>
  </template>
</template>
