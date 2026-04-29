<script setup lang="ts">
/**
 * HelpModal — keybinding reference + tutorial replay.
 *
 * Open state is owned by `ui.activeTopPanel === "help"` so the toggle in the
 * ActionRail and the `?` / `H` keyboard shortcuts route through one source
 * of truth.
 */
import { onMounted, onUnmounted } from "vue";
import { useUiStore } from "../stores/ui.js";

const ui = useUiStore();

function close() {
  if (ui.activeTopPanel === "help") ui.closeTopPanel();
}

function replayTutorial() {
  ui.tutorialReset();
  close();
}

function onKey(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
  if (e.key === "?" || (e.shiftKey && e.key === "/") || e.key === "h" || e.key === "H") {
    e.preventDefault();
    ui.toggleTopPanel("help");
  } else if (e.key === "Escape" && ui.activeTopPanel === "help") {
    close();
  }
}

onMounted(() => window.addEventListener("keydown", onKey));
onUnmounted(() => window.removeEventListener("keydown", onKey));

const keys: Array<[string, string]> = [
  ["Linksklick", "Raum platzieren oder Detail öffnen"],
  ["Rechtsklick", "Raum abreissen (75% Refund)"],
  ["Drag", "Kamera bewegen"],
  ["Mausrad", "Zoomen"],
  ["W A S D", "Pan"],
  ["+ / −", "Zoom"],
  ["0", "Ansicht zurücksetzen"],
  ["Leertaste", "Pause / Weiter"],
  ["1 / 2 / 3", "Geschwindigkeit 1× / 3× / 9×"],
  ["B", "Bau-Menü ein/aus"],
  ["T", "Tech-Tree öffnen / schliessen"],
  ["M", "Stimmungs-Heatmap an / aus"],
  ["Shift + M", "Metropolis-View (Stadt-Panorama)"],
  ["K", "Foto-Modus (Leertaste löst aus)"],
  ["L", "Erinnerungen-Album"],
  ["Esc", "Menü schliessen / Bau abbrechen"],
  ["? oder H", "Diese Hilfe"],
];
</script>

<template>
  <template v-if="ui.activeTopPanel === 'help'">
    <div class="scrim" @click="close"></div>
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
        <button class="menu-btn" @click="close">schliessen</button>
      </div>
    </div>
  </template>
</template>
