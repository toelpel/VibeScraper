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
import { onMounted, onUnmounted, ref, watch } from "vue";
import type { RoomKind } from "@vibescraper/shared";
import { useBuildStore } from "../../stores/build.js";
import { useUiStore } from "../../stores/ui.js";
import { ROOM_DISPLAY, ROOM_ICON } from "../../data/room-display.js";
import DemandBar from "../DemandBar.vue";
import MobileBottomNav from "./MobileBottomNav.vue";
import MobileBuildSheet from "./MobileBuildSheet.vue";
import MobileMoreSheet from "./MobileMoreSheet.vue";
import MobilePeopleSheet from "./MobilePeopleSheet.vue";
import MobileQuestsSheet from "./MobileQuestsSheet.vue";
import MobileTechSheet from "./MobileTechSheet.vue";
import MobileTopBar from "./MobileTopBar.vue";
import RoomPreview from "./RoomPreview.vue";

const ui = useUiStore();
const build = useBuildStore();

onMounted(() => {
  document.body.classList.add("is-mobile");
});
onUnmounted(() => {
  document.body.classList.remove("is-mobile");
  endDrag();
});

function close() {
  ui.closeMobileTab();
  if (ui.showTechTree) ui.closeTechTree();
}

watch(
  () => ui.showTechTree,
  (open) => {
    if (!open) return;
    ui.closeTechTree();
    if (ui.mobileTab !== "tech") ui.setMobileTab("tech");
  },
);

// ─── Drag-to-place state ───
//
// MobileBuildSheet emits `pick-drag` when the user long-presses a card.
// MobileShell takes over: selects the room (so the Pixi ghost activates),
// closes the sheet, renders a floating ghost at the pointer, and routes
// document-level pointer events into `build.hoverAtScreen` /
// `build.placeAtScreen` (registered by TowerCanvas on mount).
//
// "Drop point" is offset 56 px above the finger so the player's thumb
// doesn't hide the targeted floor.
const DRAG_OFFSET_Y = 56;
const dragKind = ref<RoomKind | null>(null);
const dragX = ref(0);
const dragY = ref(0);
const dragValid = ref(false);
let dragPointerId = -1;

function onPickDrag(payload: { kind: RoomKind; pointerId: number; clientX: number; clientY: number }) {
  build.select(payload.kind);
  ui.closeMobileTab();

  dragKind.value = payload.kind;
  dragPointerId = payload.pointerId;
  dragX.value = payload.clientX;
  dragY.value = payload.clientY;

  document.addEventListener("pointermove", onDocPointerMove, { passive: true });
  document.addEventListener("pointerup", onDocPointerUp);
  document.addEventListener("pointercancel", onDocPointerUp);

  pumpHover(payload.clientX, payload.clientY);
}

function onDocPointerMove(ev: PointerEvent) {
  if (dragKind.value === null) return;
  if (ev.pointerId !== dragPointerId) return;
  dragX.value = ev.clientX;
  dragY.value = ev.clientY;
  pumpHover(ev.clientX, ev.clientY);
}

function pumpHover(clientX: number, clientY: number) {
  const targetY = clientY - DRAG_OFFSET_Y;
  build.hoverAtScreen?.(clientX, targetY);
  if (build.hoverFloor !== null && build.hoverX !== null) {
    dragValid.value =
      !build.collides(build.hoverFloor, build.hoverX) &&
      build.canAfford() &&
      build.isUnlocked();
  } else {
    dragValid.value = false;
  }
}

function onDocPointerUp(ev: PointerEvent) {
  if (dragKind.value === null) return;
  if (ev.pointerId !== dragPointerId) return;
  build.placeAtScreen?.(ev.clientX, ev.clientY - DRAG_OFFSET_Y);
  endDrag();
}

function endDrag() {
  if (dragKind.value === null) return;
  dragKind.value = null;
  dragPointerId = -1;
  build.hoverAtScreen?.(null, null);
  document.removeEventListener("pointermove", onDocPointerMove);
  document.removeEventListener("pointerup", onDocPointerUp);
  document.removeEventListener("pointercancel", onDocPointerUp);
}
</script>

<template>
  <MobileTopBar />

  <!-- RCI-style demand strip: 4 categories at-a-glance, taps pre-select a build -->
  <div class="mobile-demand">
    <DemandBar mode="horizontal" />
  </div>

  <!-- Build-cancel floating chip — visible while a build kind is selected
       and not currently being dragged (the drag has its own ghost). -->
  <Transition name="build-chip">
    <div v-if="build.selected && !dragKind" class="build-chip">
      <span class="build-chip__icon">{{ ROOM_ICON[build.selected] }}</span>
      <span class="build-chip__label">{{ ROOM_DISPLAY[build.selected]?.label ?? build.selected }} · platzieren</span>
      <button class="build-chip__cancel" aria-label="Bauen abbrechen" @click="build.select(null)">×</button>
    </div>
  </Transition>

  <!-- Drag ghost — follows the pointer while a long-press drag is active.
       pointer-events:none so it never intercepts the pumpHover flow. -->
  <Transition name="ghost">
    <div
      v-if="dragKind"
      :class="['build-ghost', dragValid ? 'build-ghost--ok' : 'build-ghost--bad']"
      :style="{ left: `${dragX}px`, top: `${dragY - 56}px` }"
    >
      <div class="build-ghost__card">
        <RoomPreview :kind="dragKind" />
        <div class="build-ghost__label">
          <span>{{ ROOM_DISPLAY[dragKind]?.label ?? dragKind }}</span>
          <small>{{ dragValid ? "loslassen → bauen" : "ungültig" }}</small>
        </div>
      </div>
      <div class="build-ghost__pin"></div>
    </div>
  </Transition>

  <MobileBottomNav />

  <MobileBuildSheet
    :open="ui.mobileTab === 'build'"
    @close="close"
    @pick-drag="onPickDrag"
  />
  <MobilePeopleSheet :open="ui.mobileTab === 'people'" @close="close" />
  <MobileQuestsSheet :open="ui.mobileTab === 'quests'" @close="close" />
  <MobileTechSheet :open="ui.mobileTab === 'tech'" @close="close" />
  <MobileMoreSheet :open="ui.mobileTab === 'more'" @close="close" />
</template>

<style scoped>
.mobile-demand {
  position: fixed;
  top: calc(52px + max(env(safe-area-inset-top), 0px));
  left: 8px;
  right: 8px;
  z-index: 11;
  pointer-events: none;
}
.mobile-demand > * { pointer-events: auto; }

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

/* Drag ghost — translucent floating card that tracks the finger while a
   long-press drag is in progress. Tinted gold over a valid drop, red
   otherwise. The pin below the card marks the actual drop coordinate
   (offset 56 px above the finger so the player's thumb doesn't hide
   the targeted floor). */
.build-ghost {
  position: fixed;
  z-index: 60;
  transform: translate(-50%, -100%);
  pointer-events: none;
  user-select: none;
  filter: drop-shadow(0 12px 24px rgba(0, 0, 0, 0.5));
}
.build-ghost__card {
  width: 168px;
  height: 116px;
  border-radius: 14px;
  overflow: hidden;
  background: linear-gradient(180deg, rgba(20, 24, 44, 0.96), rgba(8, 10, 22, 0.98));
  border: 2px solid var(--c-accent);
  display: flex;
  flex-direction: column;
  position: relative;
  transition: border-color 160ms ease, transform 160ms ease;
}
.build-ghost__card > svg { flex: 1; min-height: 0; }
.build-ghost__label {
  padding: 4px 10px 6px;
  display: flex;
  flex-direction: column;
  background: rgba(8, 10, 22, 0.85);
  border-top: 1px solid var(--line-soft);
}
.build-ghost__label span {
  font-family: var(--font-display);
  font-size: 11px;
  letter-spacing: 0.06em;
  color: var(--c-accent);
}
.build-ghost__label small {
  font-size: 9px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--c-text-dim);
  margin-top: 1px;
}
.build-ghost__pin {
  position: absolute;
  left: 50%;
  bottom: -52px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--c-accent);
  border: 3px solid rgba(8, 10, 22, 0.9);
  transform: translate(-50%, 0);
  box-shadow: 0 0 0 6px rgba(245, 196, 81, 0.25), 0 0 14px -2px rgba(245, 196, 81, 0.55);
  animation: pin-pulse 1.2s ease-in-out infinite;
}
.build-ghost--bad .build-ghost__card {
  border-color: var(--c-danger);
  transform: scale(0.96);
}
.build-ghost--bad .build-ghost__label span { color: var(--c-danger); }
.build-ghost--bad .build-ghost__pin {
  background: var(--c-danger);
  box-shadow: 0 0 0 6px rgba(232, 97, 90, 0.25);
}
@keyframes pin-pulse {
  0%, 100% { transform: translate(-50%, 0) scale(1); }
  50% { transform: translate(-50%, 0) scale(1.15); }
}
.ghost-enter-active,
.ghost-leave-active {
  transition: opacity 140ms ease, transform 220ms var(--ease-out-fancy);
}
.ghost-enter-from {
  opacity: 0;
  transform: translate(-50%, -100%) scale(0.7);
}
.ghost-leave-to {
  opacity: 0;
  transform: translate(-50%, -100%) scale(1.15);
}
</style>
