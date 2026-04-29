<script setup lang="ts">
/**
 * MobileShell — mobile-only chrome layer that sits over the canvas.
 *
 * Renders:
 *   • MobileTopBar (always visible)
 *   • MobileBottomNav (always visible)
 *   • Build-cancel chip (above bottom-nav while a kind is selected)
 *   • Active sheet (Build / People / Quests / More)
 *   • TechTreePanel — already a fullscreen modal, opens via the Tech tab
 *
 * The desktop chrome components (StatusBar, ClockHud, ActionRail, BuildMenu,
 * MiniStackMap, VisualOptionsHud, etc.) get hidden via the `body.is-mobile`
 * class set on mount (see main.css media-query block).
 */
import { onMounted, onUnmounted } from "vue";
import { useBuildStore } from "../../stores/build.js";
import { useUiStore } from "../../stores/ui.js";
import { ROOM_DISPLAY, ROOM_ICON } from "../../data/room-display.js";
import MobileBottomNav from "./MobileBottomNav.vue";
import MobileBuildSheet from "./MobileBuildSheet.vue";
import MobileMoreSheet from "./MobileMoreSheet.vue";
import MobilePeopleSheet from "./MobilePeopleSheet.vue";
import MobileQuestsSheet from "./MobileQuestsSheet.vue";
import MobileTechSheet from "./MobileTechSheet.vue";
import MobileTopBar from "./MobileTopBar.vue";

const ui = useUiStore();
const build = useBuildStore();

onMounted(() => {
  document.body.classList.add("is-mobile");
});
onUnmounted(() => {
  document.body.classList.remove("is-mobile");
});

function close() {
  ui.closeMobileTab();
  // The desktop tech-tree modal can also open directly via the HUD `T`
  // shortcut or research-tooltip. On mobile we treat that as "open the
  // Tech sheet" so there's only one tech UI in play.
  if (ui.showTechTree) ui.closeTechTree();
}

// If something opens the desktop tech-tree on mobile (e.g. tapping a locked
// room in the build sheet calls `ui.openTechTree()`), redirect to the mobile
// sheet instead of letting the desktop modal render. We keep the desktop
// flag in sync so the existing call-sites don't need to know about the tab.
import { watch } from "vue";
watch(
  () => ui.showTechTree,
  (open) => {
    if (!open) return;
    ui.closeTechTree();
    // Only open the sheet if it wasn't already showing — don't toggle off.
    if (ui.mobileTab !== "tech") ui.setMobileTab("tech");
  },
);
</script>

<template>
  <MobileTopBar />

  <!-- Build-cancel floating chip — visible while a build kind is selected -->
  <Transition name="build-chip">
    <div v-if="build.selected" class="build-chip">
      <span class="build-chip__icon">{{ ROOM_ICON[build.selected] }}</span>
      <span class="build-chip__label">{{ ROOM_DISPLAY[build.selected]?.label ?? build.selected }} · platzieren</span>
      <button class="build-chip__cancel" aria-label="Bauen abbrechen" @click="build.select(null)">×</button>
    </div>
  </Transition>

  <MobileBottomNav />

  <MobileBuildSheet :open="ui.mobileTab === 'build'" @close="close" />
  <MobilePeopleSheet :open="ui.mobileTab === 'people'" @close="close" />
  <MobileQuestsSheet :open="ui.mobileTab === 'quests'" @close="close" />
  <MobileTechSheet :open="ui.mobileTab === 'tech'" @close="close" />
  <MobileMoreSheet :open="ui.mobileTab === 'more'" @close="close" />
</template>

<style scoped>
.build-chip {
  position: fixed;
  left: 50%;
  bottom: calc(76px + max(env(safe-area-inset-bottom), 10px));
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 6px 8px 14px;
  background: var(--surf-3);
  border: 1px solid var(--gold-line-strong);
  border-radius: 999px;
  z-index: 11;
  box-shadow: var(--gold-glow-strong), var(--shadow-2);
  font-size: 12px;
  letter-spacing: 0.04em;
  color: var(--c-text);
  user-select: none;
}
.build-chip__icon {
  font-size: 18px;
  line-height: 1;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.5));
}
.build-chip__label { white-space: nowrap; }
.build-chip__cancel {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: rgba(232, 97, 90, 0.18);
  color: var(--c-danger);
  font-size: 18px;
  line-height: 1;
  display: flex;
  align-items: center;
  justify-content: center;
}
.build-chip__cancel:active {
  background: rgba(232, 97, 90, 0.32);
}
.build-chip-enter-active,
.build-chip-leave-active {
  transition: transform 280ms var(--ease-out-fancy), opacity 240ms ease;
}
.build-chip-enter-from,
.build-chip-leave-to {
  opacity: 0;
  transform: translateX(-50%) translateY(20px);
}
</style>
