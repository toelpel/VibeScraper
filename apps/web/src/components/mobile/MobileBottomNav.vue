<script setup lang="ts">
/**
 * MobileBottomNav — 5-tab nav anchored at the bottom edge.
 *
 * Floating-island shape (rounded, blurred, gold-accent border) that hovers
 * just above the home-indicator safe area. The middle tab "Bauen" is the
 * primary action and gets a gold pill so it pops above the others — this
 * matches the 2026 mobile pattern of one prominent CTA in the bottom bar.
 */
import { computed } from "vue";
import { isQuestComplete, QUESTS } from "@vibescraper/shared";
import { useGameStore } from "../../stores/game.js";
import { useUiStore } from "../../stores/ui.js";

const ui = useUiStore();
const game = useGameStore();

const personCount = computed(() => (game.state.persons ?? []).length);
const techPoints = computed(() => game.state.techPoints ?? 0);
const readyQuestCount = computed(() =>
  QUESTS.filter(
    (q) =>
      game.state.stars >= q.minStars &&
      !(game.state.completedQuests ?? []).includes(q.id) &&
      isQuestComplete(q, game.state),
  ).length,
);

interface Tab {
  key: "build" | "people" | "quests" | "tech" | "more";
  label: string;
  icon: string;
  badge?: () => string | null;
  ready?: () => boolean;
  primary?: boolean;
}

const tabs: Tab[] = [
  { key: "people", label: "Menschen", icon: "👥", badge: () => (personCount.value > 0 ? String(personCount.value) : null) },
  { key: "quests", label: "Ziele", icon: "◇", badge: () => (readyQuestCount.value > 0 ? String(readyQuestCount.value) : null), ready: () => readyQuestCount.value > 0 },
  { key: "build", label: "Bauen", icon: "🏗", primary: true },
  { key: "tech", label: "Tech", icon: "⚛", badge: () => (techPoints.value > 0 ? String(techPoints.value) : null), ready: () => techPoints.value > 0 },
  { key: "more", label: "Mehr", icon: "⋯" },
];

function tap(t: Tab) {
  ui.setMobileTab(t.key);
}
</script>

<template>
  <nav class="mobile-nav" aria-label="Hauptnavigation">
    <button
      v-for="t in tabs"
      :key="t.key"
      class="mobile-nav__btn"
      :class="{
        'mobile-nav__btn--active': ui.mobileTab === t.key,
        'mobile-nav__btn--primary': t.primary,
        'mobile-nav__btn--ready': t.ready?.() ?? false,
      }"
      @click="tap(t)"
    >
      <span class="mobile-nav__icon">{{ t.icon }}</span>
      <span class="mobile-nav__label">{{ t.label }}</span>
      <span v-if="t.badge?.()" class="mobile-nav__badge">{{ t.badge() }}</span>
    </button>
  </nav>
</template>

<style scoped>
.mobile-nav {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  /* Above the sheet (z-40) so the player can swap tabs without first
     closing the active sheet — same pattern as Linear / Apple Maps. */
  z-index: 50;
  display: flex;
  justify-content: center;
  gap: 4px;
  padding: 6px 10px max(env(safe-area-inset-bottom), 10px);
  background: linear-gradient(0deg, rgba(8, 10, 22, 0.92), rgba(8, 10, 22, 0.7) 80%, transparent);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  pointer-events: none;
  user-select: none;
}
.mobile-nav__btn {
  pointer-events: auto;
  position: relative;
  flex: 1 1 0;
  max-width: 90px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 6px 4px 5px;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 14px;
  color: var(--c-text-dim);
  transition: all 180ms var(--ease-out-fancy);
  -webkit-tap-highlight-color: transparent;
}
.mobile-nav__btn:active {
  transform: scale(0.94);
}
.mobile-nav__icon {
  font-size: 22px;
  line-height: 1;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.4));
}
.mobile-nav__label {
  font-size: 10px;
  letter-spacing: 0.06em;
  font-weight: 500;
  margin-top: 1px;
}
.mobile-nav__btn--active {
  color: var(--c-accent);
  background: rgba(245, 196, 81, 0.1);
  border-color: var(--gold-line-strong);
}
.mobile-nav__btn--primary {
  background: linear-gradient(180deg, rgba(245, 196, 81, 0.22), rgba(245, 196, 81, 0.08));
  border-color: rgba(245, 196, 81, 0.45);
  color: var(--c-text);
  box-shadow: var(--gold-glow-soft);
}
.mobile-nav__btn--primary.mobile-nav__btn--active {
  background: linear-gradient(180deg, rgba(245, 196, 81, 0.4), rgba(245, 196, 81, 0.15));
  border-color: var(--c-accent);
  color: var(--c-accent);
}
.mobile-nav__btn--primary .mobile-nav__icon {
  filter: drop-shadow(0 0 8px rgba(245, 196, 81, 0.55));
}
.mobile-nav__btn--ready {
  color: var(--c-accent);
}
.mobile-nav__btn--ready::before {
  content: "";
  position: absolute;
  inset: -1px;
  border-radius: 14px;
  border: 1px solid rgba(245, 196, 81, 0.35);
  animation: nav-ready-pulse 2.4s ease-in-out infinite;
  pointer-events: none;
}
@keyframes nav-ready-pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(245, 196, 81, 0); }
  50% { box-shadow: 0 0 14px -2px rgba(245, 196, 81, 0.5); }
}
.mobile-nav__badge {
  position: absolute;
  top: 2px;
  right: 8px;
  min-width: 16px;
  height: 16px;
  padding: 0 5px;
  border-radius: 999px;
  font-family: var(--font-mono);
  font-size: 9px;
  line-height: 16px;
  text-align: center;
  background: var(--c-accent);
  color: #1c1408;
  font-weight: 700;
}
</style>
