<script setup lang="ts">
/**
 * VisualOptionsHud — bottom-center "world appearance" toolbar.
 *
 * One unified horizontal pill grouping every render toggle the player has:
 *   • Welt: Rivalen, Namen
 *   • Detail: Tiefe, Schatten, Stimmung
 * Dividers separate the groups visually so the row doesn't read as one
 * undifferentiated wall of buttons.
 */
import { useUiStore } from "../stores/ui.js";

const ui = useUiStore();

interface Toggle {
  key: "rivals" | "shadows" | "depth" | "rivalLabels" | "mood" | "facadeFx" | "mascot" | "densityMode";
  label: string;
  icon: string;
  hint: string;
  variant?: "red" | "gold" | "purple";
}

interface ToggleGroup {
  title: string;
  items: Toggle[];
}

const groups: ToggleGroup[] = [
  {
    title: "Ansicht",
    items: [
      { key: "densityMode", label: "Dichte-LOD", icon: "≡", hint: "Beim weiten Auszoomen Räume als kompakte Kategorie-Balken zeichnen (versteckt die Mini-Karte automatisch)", variant: "purple" },
    ],
  },
  {
    title: "Welt",
    items: [
      { key: "rivals", label: "Rivalen", icon: "🏙", hint: "Nachbartürme im Hintergrund mit eigenem Wachstum" },
      { key: "rivalLabels", label: "Namen", icon: "🏷", hint: "Namensschilder über Rivalen-Türmen" },
    ],
  },
  {
    title: "Detail",
    items: [
      { key: "depth", label: "Tiefe", icon: "▦", hint: "Iso-Tiefe + Innenraum-Details + Sonnenkante" },
      { key: "shadows", label: "Schatten", icon: "◐", hint: "Geworfene Raum-Schatten je nach Sonnenstand" },
      { key: "mood", label: "Stimmung", icon: "♥", hint: "Stimmungs-Heatmap nach Bewohner-Zufriedenheit (M)", variant: "red" },
      { key: "facadeFx", label: "Fassade", icon: "✧", hint: "Marquee, Banner und Vibe-spezifische Krone je nach Stern-Tier", variant: "gold" },
      { key: "mascot", label: "Maskottchen", icon: "👷", hint: "Animierte:r Architekt:in unten rechts, reagiert auf Events" },
    ],
  },
];

function btnClass(t: Toggle) {
  return {
    "visual-opts__btn--on": ui.visualOptions[t.key],
    [`visual-opts__btn--${t.variant ?? ""}`]: !!t.variant && ui.visualOptions[t.key],
  };
}
</script>

<template>
  <div class="visual-opts">
    <template v-for="(g, gi) in groups" :key="g.title">
      <div v-if="gi > 0" class="visual-opts__divider"></div>
      <div class="visual-opts__group" :data-group="g.title">
        <button
          v-for="t in g.items"
          :key="t.key"
          class="visual-opts__btn"
          :class="btnClass(t)"
          :title="t.hint"
          @click="ui.toggleVisualOption(t.key)"
        >
          <span class="visual-opts__icon">{{ t.icon }}</span>
          <span class="visual-opts__label">{{ t.label }}</span>
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.visual-opts {
  position: absolute;
  bottom: var(--edge);
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 6px;
  background: var(--surf-1);
  border: 1px solid var(--gold-line);
  border-radius: var(--r-md);
  backdrop-filter: blur(var(--blur-soft));
  -webkit-backdrop-filter: blur(var(--blur-soft));
  box-shadow: var(--shadow-1);
  z-index: 5;
  pointer-events: auto;
  font-family: var(--font-body);
}
.visual-opts__group {
  display: flex;
  gap: 2px;
}
.visual-opts__divider {
  width: 1px;
  height: 18px;
  background: var(--line-soft);
  margin: 0 4px;
}
.visual-opts__btn {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 11px;
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--r-sm);
  color: var(--c-text-dim);
  font-size: 11px;
  letter-spacing: 0.04em;
  cursor: pointer;
  transition: all 160ms var(--ease-out-fancy);
}
.visual-opts__btn:hover {
  background: var(--gold-fill);
  border-color: var(--gold-line);
  color: var(--c-text);
}
.visual-opts__btn--on {
  background: var(--gold-fill-strong);
  border-color: var(--gold-line-strong);
  color: var(--c-accent);
  box-shadow: var(--gold-glow-soft);
}
.visual-opts__btn--red {
  background: rgba(200, 80, 80, 0.18);
  border-color: rgba(255, 138, 138, 0.55);
  color: #ffb0a8;
  box-shadow: 0 0 14px -4px rgba(255, 122, 122, 0.42);
}
.visual-opts__btn--gold {
  background: rgba(245, 196, 81, 0.16);
  border-color: rgba(255, 220, 130, 0.6);
  color: #ffe6a0;
  box-shadow: 0 0 14px -4px rgba(245, 196, 81, 0.55);
}
.visual-opts__btn--purple {
  background: rgba(168, 132, 232, 0.18);
  border-color: rgba(196, 168, 232, 0.6);
  color: #d6c4ff;
  box-shadow: 0 0 14px -4px rgba(196, 168, 232, 0.55);
}
.visual-opts__icon {
  font-size: 12px;
  width: 14px;
  text-align: center;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.4));
}
.visual-opts__label {
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
</style>
