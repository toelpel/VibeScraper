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
import MobileNotifyStack from "./MobileNotifyStack.vue";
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
// closes the sheet, and routes document-level pointer events into
// `build.hoverAtScreen` / `build.placeAtScreen` (registered by TowerCanvas
// on mount).
//
// Visual model:
//   • Drop point is 92 px ABOVE the finger so the thumb (≈ 30-40 mm radius)
//     leaves the targeted cell clearly visible.
//   • A small ICON-ONLY pill snapshot of what's being placed parks at the
//     top center — it confirms the choice without blocking the tower.
//   • A drop-pin marker sits at the actual target and pulses gold/red
//     based on whether the placement is valid. The Pixi scene's existing
//     hover ghost shows the cell-snapped preview behind the pin.
const DRAG_OFFSET_Y = 92;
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
    // Same verdict the desktop ghost uses — every reason a drop would fail.
    dragValid.value = build.canPlaceAt(build.hoverFloor, build.hoverX);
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
      <span class="build-chip__label">{{ ROOM_DISPLAY[build.selected]?.label ?? build.selected }} · {{ build.movingId ? 'verschieben' : 'platzieren' }}</span>
      <button class="build-chip__cancel" :aria-label="build.movingId ? 'Verschieben abbrechen' : 'Bauen abbrechen'" @click="build.select(null)">×</button>
    </div>
  </Transition>

  <!-- Drag-mode top pill: tells the player WHAT they're placing without
       hiding the canvas. Stays anchored under the TopBar. -->
  <Transition name="ghost">
    <div
      v-if="dragKind"
      :class="['drag-pill', dragValid ? 'drag-pill--ok' : 'drag-pill--bad']"
    >
      <span class="drag-pill__icon">{{ ROOM_ICON[dragKind] }}</span>
      <span class="drag-pill__label">{{ ROOM_DISPLAY[dragKind]?.label ?? dragKind }}</span>
      <span class="drag-pill__hint">{{ dragValid ? "loslassen → bauen" : "ungültig" }}</span>
    </div>
  </Transition>

  <!-- Drop-pin marker — sits at the actual target (offset above finger so
       the thumb doesn't hide the targeted cell). Pulses gold over a valid
       drop, red otherwise. The Pixi scene draws the cell-snapped ghost
       behind the pin. -->
  <Transition name="ghost">
    <div
      v-if="dragKind"
      :class="['drop-pin', dragValid ? 'drop-pin--ok' : 'drop-pin--bad']"
      :style="{ left: `${dragX}px`, top: `${dragY - 92}px` }"
    >
      <div class="drop-pin__core"></div>
      <div class="drop-pin__ring"></div>
      <div class="drop-pin__line"></div>
    </div>
  </Transition>

  <MobileBottomNav />

  <!-- Right-edge notification stream — replaces the desktop full-card toasts
       on mobile with collapsing icon-chips. The desktop `<Toasts>` is still
       in the DOM but its mobile positioning is suppressed via main.css. -->
  <MobileNotifyStack />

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

/* Drag-mode top pill — anchored under TopBar so it never overlaps the
   canvas area where the finger is working. Just a tiny "what" label;
   the "where" is the drop-pin below. */
.drag-pill {
  position: fixed;
  top: calc(56px + max(env(safe-area-inset-top), 0px));
  left: 50%;
  transform: translateX(-50%);
  z-index: 60;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 14px 6px 10px;
  background: var(--surf-3);
  border: 1px solid var(--gold-line-strong);
  border-radius: 999px;
  font-size: 12px;
  letter-spacing: 0.04em;
  color: var(--c-text);
  pointer-events: none;
  user-select: none;
  box-shadow: var(--gold-glow-strong), var(--shadow-2);
  white-space: nowrap;
}
.drag-pill__icon {
  font-size: 18px;
  line-height: 1;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.6));
}
.drag-pill__label {
  font-family: var(--font-display);
  letter-spacing: 0.08em;
  color: var(--c-accent);
}
.drag-pill__hint {
  font-size: 9px;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: var(--c-text-dim);
  padding-left: 8px;
  margin-left: 2px;
  border-left: 1px solid var(--line-mid);
}
.drag-pill--bad {
  border-color: var(--c-danger);
  box-shadow: 0 0 22px -4px rgba(232, 97, 90, 0.55), var(--shadow-2);
}
.drag-pill--bad .drag-pill__label { color: var(--c-danger); }

/* Drop-pin — sits at the actual target (finger position + 92 px above).
   The Pixi scene already draws a translucent cell-snapped ghost of the
   selected room; the pin is a small precise marker on top of that. */
.drop-pin {
  position: fixed;
  z-index: 59;
  transform: translate(-50%, -50%);
  pointer-events: none;
  user-select: none;
  width: 0;
  height: 0;
}
.drop-pin__core {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--c-accent);
  border: 2px solid rgba(8, 10, 22, 0.9);
  transform: translate(-50%, -50%);
  box-shadow: 0 0 12px -2px rgba(245, 196, 81, 0.65);
}
.drop-pin__ring {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 2px solid rgba(245, 196, 81, 0.55);
  transform: translate(-50%, -50%);
  animation: ring-pulse 1.2s ease-in-out infinite;
}
/* Vertical guide-line from drop-pin down to the finger so the player can
   feel the relationship between "where I tap" and "where it lands". */
.drop-pin__line {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 2px;
  height: 92px;
  margin-top: 4px;
  background: linear-gradient(180deg, rgba(245, 196, 81, 0.8), rgba(245, 196, 81, 0.05));
  transform: translateX(-50%);
  border-radius: 2px;
}
.drop-pin--bad .drop-pin__core {
  background: var(--c-danger);
  box-shadow: 0 0 12px -2px rgba(232, 97, 90, 0.65);
}
.drop-pin--bad .drop-pin__ring { border-color: rgba(232, 97, 90, 0.55); }
.drop-pin--bad .drop-pin__line {
  background: linear-gradient(180deg, rgba(232, 97, 90, 0.8), rgba(232, 97, 90, 0.05));
}
@keyframes ring-pulse {
  0%, 100% {
    width: 36px;
    height: 36px;
    opacity: 0.85;
  }
  50% {
    width: 56px;
    height: 56px;
    opacity: 0.2;
  }
}
.ghost-enter-active,
.ghost-leave-active {
  transition: opacity 160ms ease, transform 220ms var(--ease-out-fancy);
}
.ghost-enter-from,
.ghost-leave-to {
  opacity: 0;
}
.drag-pill.ghost-enter-from,
.drag-pill.ghost-leave-to {
  transform: translateX(-50%) translateY(-12px);
}
</style>
