<script setup lang="ts">
import { useUiStore } from "../stores/ui.js";

const ui = useUiStore();

interface Toggle {
  key: "rivals" | "shadows" | "depth" | "rivalLabels" | "mode3d" | "mood";
  label: string;
  icon: string;
  hint: string;
}

interface ToggleGroup {
  title: string;
  items: Toggle[];
}

const groups: ToggleGroup[] = [
  {
    title: "Ansicht",
    items: [
      { key: "mode3d", label: "3D", icon: "◇", hint: "Drehbarer 3D-Modus (Three.js) — Maus ziehen zum rotieren" },
    ],
  },
  {
    title: "Welt",
    items: [
      { key: "rivals", label: "Rivalen", icon: "🏙", hint: "Nachbartürme im Hintergrund mit eigenem Wachstum" },
      { key: "rivalLabels", label: "Namen", icon: "🏷", hint: "Namensschilder über Rivalen-Türmen (nur 2D)" },
    ],
  },
  {
    title: "Detail",
    items: [
      { key: "depth", label: "Tiefe", icon: "▦", hint: "Iso-Tiefe + Innenraum-Details + Sonnenkante (nur 2D)" },
      { key: "shadows", label: "Schatten", icon: "◐", hint: "Geworfene Raum-Schatten je nach Sonnenstand (nur 2D)" },
      { key: "mood", label: "Stimmung", icon: "♥", hint: "Stimmungs-Heatmap nach Bewohner-Zufriedenheit (M)" },
    ],
  },
];
</script>

<template>
  <div class="visual-opts">
    <div v-for="g in groups" :key="g.title" class="visual-opts__group">
      <span class="visual-opts__group-title">{{ g.title }}</span>
      <div class="visual-opts__group-items">
        <button
          v-for="t in g.items"
          :key="t.key"
          class="visual-opts__btn"
          :class="{
            'visual-opts__btn--on': ui.visualOptions[t.key],
            'visual-opts__btn--3d': t.key === 'mode3d' && ui.visualOptions.mode3d,
            'visual-opts__btn--mood': t.key === 'mood' && ui.visualOptions.mood,
          }"
          :title="t.hint"
          @click="ui.toggleVisualOption(t.key)"
        >
          <span class="visual-opts__icon">{{ t.icon }}</span>
          <span class="visual-opts__label">{{ t.label }}</span>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.visual-opts {
  position: absolute;
  bottom: 92px;
  left: 16px;
  display: flex;
  flex-direction: row;
  gap: 14px;
  align-items: flex-end;
  z-index: 5;
  pointer-events: auto;
}
.visual-opts__group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.visual-opts__group-title {
  font-size: 9px;
  letter-spacing: 0.18em;
  font-weight: 600;
  color: var(--c-text-dim, #8a8a90);
  text-transform: uppercase;
  padding-left: 4px;
  opacity: 0.7;
}
.visual-opts__group-items {
  display: flex;
  flex-direction: row;
  gap: 6px;
}
.visual-opts__btn {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  background: rgba(10, 14, 28, 0.78);
  border: 1px solid rgba(245, 196, 81, 0.16);
  border-radius: 999px;
  color: var(--c-text-dim, #b8b8b0);
  font-size: 11px;
  font-family: var(--font-ui, "Inter", sans-serif);
  letter-spacing: 0.04em;
  cursor: pointer;
  backdrop-filter: blur(6px);
  transition: all 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.visual-opts__btn:hover {
  border-color: rgba(245, 196, 81, 0.38);
  color: #f5f5f0;
}
.visual-opts__btn--on {
  background: rgba(38, 30, 12, 0.82);
  border-color: rgba(245, 196, 81, 0.55);
  color: #f5c451;
  box-shadow: 0 0 12px rgba(245, 196, 81, 0.18) inset;
}
.visual-opts__btn--3d {
  background: rgba(40, 18, 56, 0.85);
  border-color: rgba(180, 128, 255, 0.6);
  color: #d6b4ff;
  box-shadow: 0 0 18px rgba(180, 128, 255, 0.25) inset;
}
.visual-opts__btn--mood {
  background: rgba(56, 24, 30, 0.85);
  border-color: rgba(255, 138, 138, 0.55);
  color: #ffb0a8;
  box-shadow: 0 0 18px rgba(255, 122, 122, 0.22) inset;
}
.visual-opts__sep {
  width: 1px;
  height: 22px;
  margin: 0 4px;
  background: rgba(245, 196, 81, 0.22);
  align-self: center;
}
.visual-opts__icon {
  font-size: 12px;
  width: 14px;
  text-align: center;
}
.visual-opts__label {
  flex: 1;
}
</style>
