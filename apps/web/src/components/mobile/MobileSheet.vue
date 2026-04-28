<script setup lang="ts">
/**
 * MobileSheet — bottom-anchored, slide-up modal sheet.
 *
 * 2026 mobile pattern (Apple Maps / Linear / Things 3):
 *  • Drag handle at the top
 *  • Vertical swipe down on the handle dismisses the sheet
 *  • Tap on backdrop dismisses
 *  • Sheet height adapts to content up to ~85 dvh
 *  • Rounded top corners, blurred surface, gold accent edge
 */
import { onMounted, onUnmounted, ref, watch } from "vue";

const props = defineProps<{
  open: boolean;
  /** Optional title shown in the sheet header. */
  title?: string;
  /** Optional subtitle line under the title. */
  subtitle?: string;
  /**
   * When true, the sheet expands to ~95 dvh (used for builders / lists).
   * Otherwise sheet sizes to content up to ~70 dvh.
   */
  tall?: boolean;
}>();

const emit = defineEmits<{ (e: "close"): void }>();

const sheetEl = ref<HTMLDivElement | null>(null);
const dragOffset = ref(0); // px translation while user is dragging
let startY = 0;
let startTime = 0;
let dragging = false;

function onPointerDown(ev: PointerEvent) {
  // Only from the drag handle/header, not from inside the body content.
  const target = ev.target as HTMLElement;
  if (!target.closest(".mobile-sheet__handle, .mobile-sheet__head")) return;
  dragging = true;
  startY = ev.clientY;
  startTime = performance.now();
  (ev.currentTarget as HTMLElement).setPointerCapture?.(ev.pointerId);
}

function onPointerMove(ev: PointerEvent) {
  if (!dragging) return;
  const dy = ev.clientY - startY;
  // Only allow downward drag (positive dy). Resistance for upward movement.
  dragOffset.value = dy > 0 ? dy : dy * 0.25;
}

function onPointerUp(ev: PointerEvent) {
  if (!dragging) return;
  const dy = ev.clientY - startY;
  const dt = performance.now() - startTime;
  const v = dy / Math.max(dt, 1); // px/ms
  dragging = false;
  (ev.currentTarget as HTMLElement).releasePointerCapture?.(ev.pointerId);
  // Dismiss on a meaningful downward gesture: either >120 px drag, OR
  // a quick flick (>0.4 px/ms) of any positive distance.
  const dismiss = dy > 120 || (v > 0.4 && dy > 30);
  if (dismiss) {
    dragOffset.value = 0;
    emit("close");
  } else {
    dragOffset.value = 0;
  }
}

// Hardware back / Esc closes the sheet (matches platform conventions).
function onKey(e: KeyboardEvent) {
  if (e.key === "Escape" && props.open) {
    e.preventDefault();
    emit("close");
  }
}

onMounted(() => window.addEventListener("keydown", onKey));
onUnmounted(() => window.removeEventListener("keydown", onKey));

// Lock body scroll while open so the canvas behind doesn't pan with finger
// drags landing on the backdrop.
watch(
  () => props.open,
  (open) => {
    document.body.classList.toggle("mobile-sheet-open", open);
  },
  { immediate: true },
);
onUnmounted(() => document.body.classList.remove("mobile-sheet-open"));
</script>

<template>
  <Transition name="mobile-sheet">
    <div v-if="open" class="mobile-sheet" :class="{ 'mobile-sheet--tall': tall }">
      <div class="mobile-sheet__backdrop" @click="emit('close')"></div>
      <div
        ref="sheetEl"
        class="mobile-sheet__panel"
        :style="{ transform: `translateY(${dragOffset}px)` }"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
      >
        <div class="mobile-sheet__handle" aria-hidden="true"><span></span></div>
        <header v-if="title || subtitle || $slots.head" class="mobile-sheet__head">
          <div class="mobile-sheet__head-text" v-if="title || subtitle">
            <h2 v-if="title" class="mobile-sheet__title">{{ title }}</h2>
            <p v-if="subtitle" class="mobile-sheet__subtitle">{{ subtitle }}</p>
          </div>
          <slot name="head"></slot>
          <button class="mobile-sheet__close" aria-label="Schliessen" @click="emit('close')">×</button>
        </header>
        <div class="mobile-sheet__body">
          <slot></slot>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
/* Bottom-nav height (paddings + 36 px icon-row + label + safe-area).
   Used to stop the sheet just above the nav so the nav stays tappable. */
.mobile-sheet {
  --nav-h: calc(70px + max(env(safe-area-inset-bottom), 10px));

  position: fixed;
  inset: 0;
  z-index: 40;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  pointer-events: none;
  /* Lift the entire sheet's bottom edge above the bottom-nav so tapping
     the nav doesn't hit the backdrop and dismiss the sheet. */
  padding-bottom: var(--nav-h);
}
.mobile-sheet__backdrop {
  position: absolute;
  /* Match the wrapper's bottom inset so the backdrop never covers the nav. */
  top: 0;
  left: 0;
  right: 0;
  bottom: var(--nav-h);
  background: rgba(0, 0, 0, 0.55);
  backdrop-filter: blur(2px);
  -webkit-backdrop-filter: blur(2px);
  pointer-events: auto;
}
.mobile-sheet__panel {
  position: relative;
  width: 100%;
  max-width: 720px;
  max-height: calc(70dvh - var(--nav-h));
  background: linear-gradient(
    180deg,
    rgba(18, 22, 40, 0.97) 0%,
    rgba(8, 10, 22, 0.98) 100%
  );
  border-top: 1px solid var(--gold-line-strong);
  border-radius: 22px 22px 0 0;
  box-shadow:
    0 -8px 32px -8px rgba(0, 0, 0, 0.55),
    0 -2px 0 rgba(245, 196, 81, 0.08);
  display: flex;
  flex-direction: column;
  pointer-events: auto;
  touch-action: pan-y;
  overscroll-behavior: contain;
  will-change: transform;
}
.mobile-sheet--tall .mobile-sheet__panel {
  max-height: calc(92dvh - var(--nav-h));
  height: calc(92dvh - var(--nav-h));
}
.mobile-sheet__handle {
  display: flex;
  justify-content: center;
  padding: 8px 0 4px;
  flex-shrink: 0;
}
.mobile-sheet__handle span {
  width: 44px;
  height: 4px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.18);
}
.mobile-sheet__head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 4px 18px 14px;
  border-bottom: 1px solid var(--line-soft);
  flex-shrink: 0;
}
.mobile-sheet__head-text {
  flex: 1;
  min-width: 0;
}
.mobile-sheet__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: 18px;
  letter-spacing: 0.08em;
  color: var(--c-accent);
}
.mobile-sheet__subtitle {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--c-text-dim);
  line-height: 1.35;
}
.mobile-sheet__close {
  font-size: 22px;
  line-height: 1;
  color: var(--c-text-dim);
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid var(--line-soft);
  border-radius: 10px;
  width: 36px;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  transition: all 160ms var(--ease-out-fancy);
}
.mobile-sheet__close:hover,
.mobile-sheet__close:active {
  background: rgba(232, 97, 90, 0.15);
  color: var(--c-danger);
  border-color: rgba(232, 97, 90, 0.4);
}
.mobile-sheet__body {
  flex: 1;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
  padding: 14px 18px 4px;
}

/* Slide-up + fade transition. */
.mobile-sheet-enter-active,
.mobile-sheet-leave-active {
  transition: opacity 220ms var(--ease-out-fancy);
}
.mobile-sheet-enter-active .mobile-sheet__panel,
.mobile-sheet-leave-active .mobile-sheet__panel {
  transition: transform 320ms var(--ease-out-fancy);
}
.mobile-sheet-enter-from,
.mobile-sheet-leave-to {
  opacity: 0;
}
.mobile-sheet-enter-from .mobile-sheet__panel,
.mobile-sheet-leave-to .mobile-sheet__panel {
  transform: translateY(100%);
}
</style>
