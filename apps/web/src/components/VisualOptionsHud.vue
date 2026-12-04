<script setup lang="ts">
/**
 * VisualOptionsHud — the "Ansicht" button at the bottom centre.
 *
 * These are set-and-forget render toggles, so they no longer occupy a
 * permanent seven-button strip of jargon ("Dichte-LOD", "Tiefe") under the
 * tower. One quiet button opens a popover where each option is a labelled
 * switch with a sentence saying what it does.
 */
import { onMounted, onUnmounted, ref } from "vue";
import { useUiStore } from "../stores/ui.js";

const ui = useUiStore();
const open = ref(false);
const root = ref<HTMLElement | null>(null);

interface Toggle {
  key: "rivals" | "shadows" | "depth" | "rivalLabels" | "mood" | "facadeFx" | "densityMode";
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
    title: "Analyse",
    items: [
      { key: "mood", label: "Stimmungs-Karte", icon: "♥", hint: "Färbt Räume nach dem Glück der Bewohner (M)" },
      { key: "densityMode", label: "Übersicht beim Auszoomen", icon: "≡", hint: "Zeigt Räume weit herausgezoomt als Farbbalken je Kategorie" },
    ],
  },
  {
    title: "Stadt",
    items: [
      { key: "rivals", label: "Rivalen-Türme", icon: "🏙", hint: "Rivalen wachsen im Hintergrund mit" },
      { key: "rivalLabels", label: "Namen der Rivalen", icon: "🏷", hint: "Namensschilder über den Rivalen" },
    ],
  },
  {
    title: "Grafik",
    items: [
      { key: "depth", label: "Raumtiefe", icon: "▦", hint: "Plastische Räume mit Innendetails" },
      { key: "shadows", label: "Schatten", icon: "◐", hint: "Schattenwurf nach Sonnenstand" },
      { key: "facadeFx", label: "Fassaden-Schmuck", icon: "✧", hint: "Leuchtreklame, Banner und Turmkrone" },
    ],
  },
];

const activeCount = () => groups.flatMap((g) => g.items).filter((t) => ui.visualOptions[t.key]).length;

function onDocPointer(e: PointerEvent) {
  if (open.value && root.value && !root.value.contains(e.target as Node)) open.value = false;
}
function onKey(e: KeyboardEvent) {
  if (e.key === "Escape") open.value = false;
}
onMounted(() => {
  document.addEventListener("pointerdown", onDocPointer);
  window.addEventListener("keydown", onKey);
});
onUnmounted(() => {
  document.removeEventListener("pointerdown", onDocPointer);
  window.removeEventListener("keydown", onKey);
});
</script>

<template>
  <div ref="root" class="visual-opts">
    <Transition name="vo-pop">
      <div v-if="open" class="visual-opts__panel" role="dialog" aria-label="Ansicht">
        <section v-for="g in groups" :key="g.title" class="visual-opts__group">
          <h4>{{ g.title }}</h4>
          <button
            v-for="t in g.items"
            :key="t.key"
            class="visual-opts__row"
            role="switch"
            :aria-checked="ui.visualOptions[t.key]"
            @click="ui.toggleVisualOption(t.key)"
          >
            <span class="visual-opts__icon">{{ t.icon }}</span>
            <span class="visual-opts__text">
              <strong>{{ t.label }}</strong>
              <small>{{ t.hint }}</small>
            </span>
            <span :class="['visual-opts__switch', { 'visual-opts__switch--on': ui.visualOptions[t.key] }]"><i></i></span>
          </button>
        </section>
      </div>
    </Transition>
    <button
      :class="['visual-opts__toggle', { 'visual-opts__toggle--open': open }]"
      title="Ansicht und Grafik-Optionen"
      @click="open = !open"
    >
      <span class="visual-opts__eye">◉</span>
      <span>Ansicht</span>
      <span class="visual-opts__count">{{ activeCount() }}</span>
    </button>
  </div>
</template>

<style scoped>
.visual-opts {
  position: absolute;
  bottom: var(--edge);
  left: 50%;
  transform: translateX(-50%);
  z-index: 6;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  pointer-events: none;
  font-family: var(--font-body);
}
.visual-opts > * { pointer-events: auto; }
.visual-opts__toggle {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  border-radius: var(--r-pill);
  background: var(--surf-1);
  border: 1px solid var(--gold-line);
  color: var(--c-text-dim);
  font-size: 11px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  backdrop-filter: blur(var(--blur-soft));
  -webkit-backdrop-filter: blur(var(--blur-soft));
  box-shadow: var(--shadow-1);
  cursor: pointer;
  transition: all 180ms var(--ease-out-fancy);
}
.visual-opts__toggle:hover,
.visual-opts__toggle--open {
  color: var(--c-accent);
  border-color: var(--gold-line-strong);
  box-shadow: var(--shadow-1), var(--gold-glow-soft);
}
.visual-opts__eye { font-size: 12px; }
.visual-opts__count {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: var(--r-pill);
  background: rgba(255, 255, 255, 0.07);
  font-variant-numeric: tabular-nums;
  letter-spacing: 0;
}
.visual-opts__panel {
  width: 320px;
  padding: 10px 10px 8px;
  border-radius: var(--r-lg);
  background: var(--surf-3);
  border: 1px solid var(--gold-line-strong);
  backdrop-filter: blur(var(--blur-strong));
  -webkit-backdrop-filter: blur(var(--blur-strong));
  box-shadow: var(--shadow-3);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.visual-opts__group { display: flex; flex-direction: column; gap: 2px; }
.visual-opts__group h4 {
  margin: 4px 8px 2px;
  font-size: 9px;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  color: var(--c-accent);
  font-weight: 600;
}
.visual-opts__row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 8px;
  border-radius: var(--r-sm);
  border: 1px solid transparent;
  background: transparent;
  color: var(--c-text);
  text-align: left;
  cursor: pointer;
  transition: background 150ms ease, border-color 150ms ease;
}
.visual-opts__row:hover { background: rgba(255, 255, 255, 0.05); border-color: var(--line-soft); }
.visual-opts__icon { width: 18px; text-align: center; font-size: 13px; color: var(--c-text-dim); }
.visual-opts__text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.visual-opts__text strong { font-size: 12.5px; font-weight: 600; }
.visual-opts__text small { font-size: 10.5px; line-height: 1.3; color: var(--c-text-dim); }
.visual-opts__switch {
  flex: none;
  width: 30px;
  height: 17px;
  border-radius: var(--r-pill);
  background: rgba(255, 255, 255, 0.12);
  position: relative;
  transition: background 180ms ease;
}
.visual-opts__switch i {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: #d8d8d0;
  transition: transform 200ms var(--ease-out-fancy), background 180ms ease;
}
.visual-opts__switch--on { background: rgba(245, 196, 81, 0.45); }
.visual-opts__switch--on i { transform: translateX(13px); background: var(--c-accent); }

.vo-pop-enter-active, .vo-pop-leave-active {
  transition: opacity 180ms ease, transform 220ms var(--ease-out-fancy);
}
.vo-pop-enter-from, .vo-pop-leave-to { opacity: 0; transform: translateY(8px); }
</style>
