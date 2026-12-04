<script setup lang="ts">
/**
 * HelpModal — keybinding reference + tutorial replay.
 *
 * Open state is owned by `ui.activeTopPanel === "help"` so the toggle in the
 * ActionRail and the `?` / `H` keyboard shortcuts route through one source
 * of truth.
 */
import { DEMOLITION_REFUND_RATIO } from "@vibescraper/shared";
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

const refundPct = Math.round(DEMOLITION_REFUND_RATIO * 100);

const groups: Array<{ title: string; keys: Array<[string, string]> }> = [
  {
    title: "Bauen",
    keys: [
      ["Linksklick", "Raum platzieren — ohne Auswahl: Raum-Details öffnen"],
      ["Klicken + Ziehen", "Im Baumodus: Reihe oder Spalte desselben Raums"],
      ["Rechtsklick auf Raum", `Sofort abreissen (${refundPct} % der Baukosten zurück)`],
      ["B", "Bau-Menü ein / aus"],
      ["Esc", "Bauauswahl abbrechen / Fenster schliessen"],
    ],
  },
  {
    title: "Kamera",
    keys: [
      ["Ziehen", "Kamera bewegen (ohne Bauauswahl: links; immer: Mitte oder rechts auf freier Fläche)"],
      ["W A S D / Pfeile", "Kamera bewegen"],
      ["Mausrad, + / −", "Zoomen"],
      ["0", "Ganzen Tower einpassen"],
      ["Shift + M", "Stadt-Panorama"],
    ],
  },
  {
    title: "Spiel",
    keys: [
      ["Leertaste", "Pause / Weiter"],
      ["1 / 2 / 3", "Tempo 1× / 3× / 9×"],
      ["T", "Tech-Tree — Enter erforscht den gewählten Knoten"],
      ["M", "Stimmungs-Karte an / aus"],
      ["K", "Foto-Modus (Leertaste löst aus)"],
      ["L", "Erinnerungen"],
      ["? oder H", "Diese Hilfe"],
    ],
  },
];
</script>

<template>
  <template v-if="ui.activeTopPanel === 'help'">
    <div class="scrim" @click="close"></div>
    <div class="dialog help-dialog" @click.stop>
      <h2>Tastenkürzel</h2>
      <template v-for="g in groups" :key="g.title">
        <h3 class="help-group">{{ g.title }}</h3>
        <ul class="help-list">
          <li v-for="[k, label] in g.keys" :key="k">
            <kbd>{{ k }}</kbd>
            <span>{{ label }}</span>
          </li>
        </ul>
      </template>
      <div class="dialog__actions">
        <button class="menu-btn menu-btn--ghost" @click="replayTutorial">
          Tutorial neu starten
        </button>
        <button class="menu-btn" @click="close">schliessen</button>
      </div>
    </div>
  </template>
</template>

<style scoped>
.help-dialog { width: clamp(360px, 44vw, 520px); max-height: calc(100vh - 32px); overflow-y: auto; }
.help-group {
  margin: 8px 0 -4px;
  font-size: 10px;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: var(--c-accent);
  font-weight: 600;
}
</style>
