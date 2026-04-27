<script setup lang="ts">
/**
 * Tooltip — styled, positioned hover/focus tooltip that replaces the native
 * `title` attribute for primary HUD elements.
 *
 * Usage:
 *   <Tooltip text="Tech-Tree öffnen (T)">
 *     <button class="...">⚛ Tech</button>
 *   </Tooltip>
 *
 * For richer content (icon + label + sub-line + key-hint), pass a slot named
 * "content" instead of the `text` prop:
 *   <Tooltip>
 *     <template #content>
 *       <strong>Pendelzeit</strong>
 *       <p>Durchschnitt Heim → Arbeit.</p>
 *     </template>
 *     <button>...</button>
 *   </Tooltip>
 *
 * Design notes:
 *   • Uses our design tokens (surf-2, gold-line, blur-strong, shadow-2).
 *   • Renders into a teleport target on document.body so it escapes panel
 *     overflow/clip and z-index stacking.
 *   • Smart placement: prefers `placement` prop ("top"|"bottom"|"left"|
 *     "right"), but flips automatically if the chosen edge would clip.
 *   • Show delay = 280 ms (no flicker on quick mouse traverses); hide is
 *     immediate.
 */
import { computed, nextTick, onUnmounted, ref, useSlots } from "vue";

const props = withDefaults(
  defineProps<{
    text?: string;
    placement?: "top" | "bottom" | "left" | "right";
    /** Delay in ms before showing. Set 0 to make instant. */
    delay?: number;
    /** Hint shown right-aligned in muted style — usually a key-hint like "T" or "?". */
    keyHint?: string;
    /** Disable the tooltip entirely (e.g. while another panel covers it). */
    disabled?: boolean;
    /** Max width in px for the bubble. */
    maxWidth?: number;
  }>(),
  {
    placement: "bottom",
    delay: 260,
    disabled: false,
    maxWidth: 240,
  },
);

const slots = useSlots();
const hasRichContent = computed(() => !!slots.content);

const visible = ref(false);
const placed = ref(false);
const x = ref(0);
const y = ref(0);
const actualPlacement = ref<typeof props.placement>("bottom");
const wrapper = ref<HTMLElement | null>(null);
const bubble = ref<HTMLElement | null>(null);

let showTimer: ReturnType<typeof setTimeout> | null = null;
const GAP = 10;       // distance between target and bubble
const PAD = 8;        // viewport padding so we never clip

function clearTimer() {
  if (showTimer) {
    clearTimeout(showTimer);
    showTimer = null;
  }
}

async function place() {
  const w = wrapper.value;
  if (!w) return;
  // .tt-wrap has display:contents (zero bounding box), so measure the actual
  // slotted child instead — fall back to the wrapper if the slot is empty.
  const measureTarget = (w.firstElementChild as HTMLElement | null) ?? w;
  const target = measureTarget.getBoundingClientRect();
  await nextTick();
  const b = bubble.value;
  if (!b) return;
  const bw = b.offsetWidth;
  const bh = b.offsetHeight;
  // Mark placed AFTER computing position so the bubble's first paint happens
  // at the correct coordinates (no FOUC at (0,0)).
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const fits = {
    top:    target.top - bh - GAP >= PAD,
    bottom: target.bottom + bh + GAP <= vh - PAD,
    left:   target.left - bw - GAP >= PAD,
    right:  target.right + bw + GAP <= vw - PAD,
  };
  // Pick preferred, fall back through a sensible order if it doesn't fit.
  const fallback: Record<typeof props.placement, Array<typeof props.placement>> = {
    bottom: ["bottom", "top", "right", "left"],
    top:    ["top", "bottom", "right", "left"],
    left:   ["left", "right", "bottom", "top"],
    right:  ["right", "left", "bottom", "top"],
  };
  const chosen = fallback[props.placement].find((p) => fits[p]) ?? props.placement;
  actualPlacement.value = chosen;

  let left = 0, top = 0;
  switch (chosen) {
    case "bottom":
      top = target.bottom + GAP;
      left = target.left + target.width / 2 - bw / 2;
      break;
    case "top":
      top = target.top - bh - GAP;
      left = target.left + target.width / 2 - bw / 2;
      break;
    case "right":
      left = target.right + GAP;
      top = target.top + target.height / 2 - bh / 2;
      break;
    case "left":
      left = target.left - bw - GAP;
      top = target.top + target.height / 2 - bh / 2;
      break;
  }
  // Clamp inside viewport.
  left = Math.max(PAD, Math.min(vw - bw - PAD, left));
  top = Math.max(PAD, Math.min(vh - bh - PAD, top));
  x.value = left;
  y.value = top;
  placed.value = true;
}

async function placeWhenReady() {
  // Teleport renders into <body> on a later tick than v-if. Wait until the
  // bubble actually exists before positioning, otherwise it sticks at (0,0).
  for (let i = 0; i < 6; i++) {
    if (bubble.value) {
      await place();
      return;
    }
    await nextTick();
  }
}

function show() {
  if (props.disabled) return;
  if (!props.text && !hasRichContent.value) return;
  clearTimer();
  showTimer = setTimeout(() => {
    visible.value = true;
    void placeWhenReady();
  }, props.delay);
}

function hide() {
  clearTimer();
  visible.value = false;
  placed.value = false;
}

onUnmounted(clearTimer);
</script>

<template>
  <div
    ref="wrapper"
    class="tt-wrap"
    @mouseenter="show"
    @mouseleave="hide"
    @focusin="show"
    @focusout="hide"
  >
    <slot />
    <Teleport to="body">
      <Transition name="tt">
        <div
          v-if="visible"
          ref="bubble"
          class="tt-bubble"
          :class="[`tt-bubble--${actualPlacement}`, { 'tt-bubble--placed': placed }]"
          :style="{ top: `${y}px`, left: `${x}px`, maxWidth: `${maxWidth}px` }"
          role="tooltip"
        >
          <div v-if="hasRichContent" class="tt-bubble__rich"><slot name="content" /></div>
          <span v-else class="tt-bubble__text">{{ text }}</span>
          <span v-if="keyHint" class="tt-bubble__key">{{ keyHint }}</span>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.tt-wrap {
  display: contents;
}
</style>

<style>
/* Unscoped: bubble is teleported to <body> and must not be scoped. */
.tt-bubble {
  position: fixed;
  z-index: 9999;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  background: var(--surf-2, rgba(10, 14, 28, 0.94));
  border: 1px solid var(--gold-line, rgba(245, 196, 81, 0.18));
  border-radius: var(--r-sm, 8px);
  backdrop-filter: blur(var(--blur-strong, 16px));
  -webkit-backdrop-filter: blur(var(--blur-strong, 16px));
  box-shadow: var(--shadow-2, 0 12px 28px -12px rgba(0, 0, 0, 0.55));
  color: var(--c-text, #f5f5f0);
  font-family: var(--font-body, "Inter", sans-serif);
  font-size: 12px;
  line-height: 1.4;
  letter-spacing: 0.02em;
  pointer-events: none;
  white-space: pre-wrap;
  /* Hidden at first paint until JS measures + places it — no (0,0) flash. */
  opacity: 0;
  transition: opacity 140ms ease;
}
.tt-bubble--placed { opacity: 1; }
.tt-bubble__text {
  flex: 1;
  min-width: 0;
}
.tt-bubble__rich {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.tt-bubble__rich :first-child {
  margin-top: 0;
}
.tt-bubble__rich :last-child {
  margin-bottom: 0;
}
.tt-bubble__rich strong {
  color: var(--c-accent, #f5c451);
  font-size: 12px;
  letter-spacing: 0.04em;
  font-weight: 600;
}
.tt-bubble__rich p {
  margin: 0;
  color: var(--c-text-dim, #a8a8a0);
  font-size: 11px;
  line-height: 1.45;
}
.tt-bubble__rich small {
  font-size: 9px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--c-text-mute, #7a7a78);
}
.tt-bubble__key {
  font-family: var(--font-mono, "JetBrains Mono", monospace);
  font-size: 10px;
  padding: 2px 6px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-bottom-width: 2px;
  border-radius: 4px;
  color: var(--c-accent, #f5c451);
  letter-spacing: 0.04em;
  flex-shrink: 0;
}

/* Pointer arrow — a tiny gold glint on the side facing the target. */
.tt-bubble::before {
  content: "";
  position: absolute;
  width: 8px;
  height: 8px;
  background: var(--surf-2, rgba(10, 14, 28, 0.94));
  border: 1px solid var(--gold-line, rgba(245, 196, 81, 0.18));
  transform: rotate(45deg);
}
.tt-bubble--bottom::before {
  top: -5px;
  left: 50%;
  margin-left: -4px;
  border-bottom-color: transparent;
  border-right-color: transparent;
}
.tt-bubble--top::before {
  bottom: -5px;
  left: 50%;
  margin-left: -4px;
  border-top-color: transparent;
  border-left-color: transparent;
}
.tt-bubble--right::before {
  left: -5px;
  top: 50%;
  margin-top: -4px;
  border-top-color: transparent;
  border-right-color: transparent;
}
.tt-bubble--left::before {
  right: -5px;
  top: 50%;
  margin-top: -4px;
  border-bottom-color: transparent;
  border-left-color: transparent;
}

.tt-enter-active,
.tt-leave-active {
  transition: opacity 160ms ease, transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.tt-enter-from {
  opacity: 0;
  transform: translateY(2px) scale(0.97);
}
.tt-leave-to {
  opacity: 0;
  transform: translateY(0) scale(0.98);
}
.tt-bubble--top.tt-enter-from,
.tt-bubble--top.tt-leave-to {
  transform: translateY(-2px) scale(0.97);
}
</style>
