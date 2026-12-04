<script setup lang="ts">
import { rivalLabel } from "@vibescraper/shared";
import { computed } from "vue";
import { useUiStore } from "../stores/ui.js";

const ui = useUiStore();

const visibleRivals = computed(() =>
  [...ui.rivals].sort((a, b) => b.floors - a.floors),
);

function vibeClass(vibe: string) {
  return `rivals-panel__vibe rivals-panel__vibe--${vibe}`;
}
</script>

<template>
  <button
    class="rivals-panel__toggle"
    :class="{ 'rivals-panel__toggle--on': ui.showRivalsPanel }"
    title="Skyline-Rivalen — Nachbartürme in der Stadt"
    @click="ui.toggleRivalsPanel()"
  >
    🏙 <span>Skyline</span>
  </button>
  <transition name="panel-fade">
    <aside v-if="ui.showRivalsPanel && ui.visualOptions.rivals" class="rivals-panel">
      <header class="rivals-panel__header">
        <h3>Skyline-Rivalen</h3>
        <button class="rivals-panel__close" @click="ui.toggleRivalsPanel()" title="Schliessen">×</button>
      </header>
      <p class="rivals-panel__hint">
        Nachbartürme wachsen mit dir. Ihr Vibe und ihre Höhe verschieben sich,
        je weiter du selbst kommst.
      </p>
      <ul class="rivals-panel__list">
        <li v-for="r in visibleRivals" :key="r.id" class="rivals-panel__item">
          <div class="rivals-panel__name">
            <span :class="vibeClass(r.vibe)" :style="{ background: `#${r.tint.toString(16).padStart(6, '0')}` }"></span>
            <strong>{{ r.name }}</strong>
            <small>{{ rivalLabel(r.vibe) }}</small>
          </div>
          <div class="rivals-panel__bar">
            <div
              class="rivals-panel__fill"
              :style="{
                width: `${Math.round(r.growth * 100)}%`,
                background: `#${r.tint.toString(16).padStart(6, '0')}`,
              }"
            ></div>
          </div>
          <div class="rivals-panel__meta">
            <span>{{ r.floors }} Etagen</span>
            <span>{{ Math.round(r.growth * 100) }}%</span>
          </div>
        </li>
      </ul>
    </aside>
  </transition>
</template>

<style scoped>
/* Toggle lives at the bottom-LEFT, sitting just above the news ticker. The
   expanded panel opens upward from the toggle. We keep this on the left so
   the bottom-right column stays reserved for transient EventsHud/DemandHud. */
.rivals-panel__toggle {
  position: absolute;
  bottom: calc(var(--edge) + 76px);  /* clear the news ticker */
  left: var(--edge);
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 12px;
  background: var(--surf-1);
  border: 1px solid var(--gold-line);
  border-radius: var(--r-md);
  color: var(--c-text-dim);
  font-size: 11px;
  letter-spacing: 0.04em;
  cursor: pointer;
  backdrop-filter: blur(var(--blur-soft));
  -webkit-backdrop-filter: blur(var(--blur-soft));
  box-shadow: var(--shadow-1);
  z-index: 5;
  transition: all 180ms var(--ease-out-fancy);
}
.rivals-panel__toggle:hover {
  border-color: var(--gold-line-strong);
  color: var(--c-text);
}
.rivals-panel__toggle--on {
  background: var(--gold-fill-strong);
  border-color: var(--gold-line-strong);
  color: var(--c-accent);
  box-shadow: var(--gold-glow-soft);
}

.rivals-panel {
  position: absolute;
  bottom: calc(var(--edge) + 124px);
  left: var(--edge);
  width: 280px;
  max-height: min(60vh, 460px);
  overflow-y: auto;
  padding: 14px 16px;
  background: var(--surf-2);
  border: 1px solid var(--gold-line);
  border-radius: var(--r-md);
  backdrop-filter: blur(var(--blur-strong));
  -webkit-backdrop-filter: blur(var(--blur-strong));
  box-shadow: var(--shadow-2);
  z-index: 6;
  pointer-events: auto;
  font-family: var(--font-body);
  color: var(--c-text);
}
.rivals-panel__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
}
.rivals-panel__header h3 {
  margin: 0;
  font-size: 13px;
  letter-spacing: 0.06em;
  font-weight: 600;
  color: #f5c451;
}
.rivals-panel__close {
  background: none;
  border: none;
  color: var(--c-text-dim, #b8b8b0);
  font-size: 18px;
  cursor: pointer;
  line-height: 1;
}
.rivals-panel__close:hover {
  color: #f5c451;
}
.rivals-panel__hint {
  margin: 0 0 12px;
  font-size: 10px;
  color: var(--c-text-dim, #b8b8b0);
  line-height: 1.4;
  opacity: 0.8;
}
.rivals-panel__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.rivals-panel__item {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.rivals-panel__name {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
}
.rivals-panel__name strong {
  font-weight: 500;
  flex: 1;
}
.rivals-panel__name small {
  color: var(--c-text-dim, #b8b8b0);
  font-size: 9px;
  letter-spacing: 0.05em;
  text-transform: uppercase;
}
.rivals-panel__vibe {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 2px;
  box-shadow: 0 0 6px currentColor;
}
.rivals-panel__bar {
  height: 4px;
  background: rgba(255, 255, 255, 0.06);
  border-radius: 2px;
  overflow: hidden;
}
.rivals-panel__fill {
  height: 100%;
  transition: width 600ms cubic-bezier(0.22, 1, 0.36, 1);
  opacity: 0.9;
}
.rivals-panel__meta {
  display: flex;
  justify-content: space-between;
  font-size: 9px;
  color: var(--c-text-dim, #b8b8b0);
  font-family: var(--font-mono, "JetBrains Mono", monospace);
  opacity: 0.7;
}

.panel-fade-enter-active,
.panel-fade-leave-active {
  transition: opacity 280ms ease, transform 280ms cubic-bezier(0.22, 1, 0.36, 1);
}
.panel-fade-enter-from,
.panel-fade-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}
</style>
