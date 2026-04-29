<script setup lang="ts">
/**
 * MobileNotifyStack — right-edge notification stream for mobile.
 *
 * Replaces the desktop full-card toasts on mobile with a much-less-intrusive
 * pattern that the player can ignore *or* interact with:
 *
 *   1. New toast slides in EXPANDED on the right edge (icon + title + message)
 *   2. After ~3 s without interaction, it auto-collapses to a tiny circular
 *      icon-chip (44 px) parked on the right edge
 *   3. Tapping a collapsed chip re-expands it
 *   4. Tapping the × button (or swiping right) dismisses for good
 *   5. Sticky notifications (with `key` set — e.g. Aufzugsstau) collapse
 *      the same way but never auto-dismiss; they hold the chip until the
 *      condition clears (toast.clear(key) from the producer)
 *   6. Celebrate-kind toasts (rare, joyful — star upgrade, holiday) get a
 *      gold halo and stay expanded longer (5 s) so the player feels them
 *
 * Layout: stacked vertically from just-under the TopBar down. Max 5 chips
 * visible — older ones cap out (still in the store for the auto-album,
 * just not on screen). The whole stack sits on the right edge with
 * pointer-events handled per-chip so taps on the canvas pass through
 * the gaps between chips.
 */
import { computed, onUnmounted, reactive, watch } from "vue";
import { useToastStore, type Toast } from "../../stores/toasts.js";

const toasts = useToastStore();

const EXPAND_MS = 3000;
const EXPAND_MS_CELEBRATE = 5000;
const MAX_VISIBLE = 5;

interface ChipState {
  expanded: boolean;
  /** ID of the auto-collapse timer (null if not expanded). */
  timer: ReturnType<typeof setTimeout> | null;
}

// Per-toast UI state, keyed by toast id. Lives outside the store so the
// store stays a pure event log and doesn't carry rendering concerns.
const chipState = reactive<Map<number, ChipState>>(new Map());

function scheduleCollapse(t: Toast) {
  const s = chipState.get(t.id);
  if (!s) return;
  if (s.timer) clearTimeout(s.timer);
  const ttl = t.kind === "celebrate" ? EXPAND_MS_CELEBRATE : EXPAND_MS;
  s.timer = setTimeout(() => {
    const cur = chipState.get(t.id);
    if (cur) {
      cur.expanded = false;
      cur.timer = null;
    }
  }, ttl);
}

function expandChip(t: Toast) {
  const s = chipState.get(t.id);
  if (s) s.expanded = true;
  scheduleCollapse(t);
}

function dismiss(t: Toast) {
  const s = chipState.get(t.id);
  if (s?.timer) clearTimeout(s.timer);
  chipState.delete(t.id);
  toasts.dismiss(t.id);
}

function isExpanded(t: Toast): boolean {
  return chipState.get(t.id)?.expanded ?? true;
}

// React to store changes: spin up chip state for new toasts, drop state
// for toasts that left. Keeps render functions side-effect free.
watch(
  () => toasts.list,
  (list) => {
    const seen = new Set<number>();
    for (const t of list) {
      seen.add(t.id);
      if (!chipState.has(t.id)) {
        chipState.set(t.id, { expanded: true, timer: null });
        scheduleCollapse(t);
      }
    }
    // GC removed toasts.
    for (const id of [...chipState.keys()]) {
      if (!seen.has(id)) {
        const s = chipState.get(id);
        if (s?.timer) clearTimeout(s.timer);
        chipState.delete(id);
      }
    }
  },
  { immediate: true, deep: true },
);

const visible = computed(() => {
  // Newest first so the most-recent chip is always on top.
  const list = [...toasts.list].reverse();
  return list.slice(0, MAX_VISIBLE);
});

// Swipe-right to dismiss: capture pointer down/up on a chip.
const swipeStart = new Map<number, number>();
function onChipPointerDown(t: Toast, ev: PointerEvent) {
  swipeStart.set(t.id, ev.clientX);
}
function onChipPointerUp(t: Toast, ev: PointerEvent) {
  const start = swipeStart.get(t.id);
  swipeStart.delete(t.id);
  if (start === undefined) return;
  const dx = ev.clientX - start;
  if (dx > 60) {
    dismiss(t);
    ev.stopPropagation();
  }
}

// Default emoji per kind when the toast didn't specify one.
function fallbackIcon(kind: Toast["kind"]) {
  switch (kind) {
    case "celebrate": return "✨";
    case "warn": return "!";
    case "info":
    default: return "•";
  }
}

onUnmounted(() => {
  for (const s of chipState.values()) if (s.timer) clearTimeout(s.timer);
  chipState.clear();
});
</script>

<template>
  <div class="notify-stack" aria-live="polite">
    <TransitionGroup name="notify">
      <article
        v-for="t in visible"
        :key="t.id"
        :class="[
          'notify-chip',
          `notify-chip--${t.kind}`,
          {
            'notify-chip--expanded': isExpanded(t),
            'notify-chip--collapsed': !isExpanded(t),
            'notify-chip--sticky': t.key,
          },
        ]"
        :title="t.title"
        @click="isExpanded(t) ? dismiss(t) : expandChip(t)"
        @pointerdown="onChipPointerDown(t, $event)"
        @pointerup="onChipPointerUp(t, $event)"
        @pointercancel="swipeStart.delete(t.id)"
      >
        <span class="notify-chip__icon">{{ t.icon ?? fallbackIcon(t.kind) }}</span>
        <div v-if="isExpanded(t)" class="notify-chip__body">
          <strong v-if="t.title" class="notify-chip__title">{{ t.title }}</strong>
          <span v-if="t.message" class="notify-chip__msg">{{ t.message }}</span>
        </div>
        <button
          v-if="isExpanded(t)"
          class="notify-chip__close"
          aria-label="Schliessen"
          @click.stop="dismiss(t)"
        >×</button>
        <!-- Tiny pulse dot on collapsed sticky chips so the player notices
             the still-active condition (Aufzugsstau / Brand) without it
             expanding spam. -->
        <span v-if="!isExpanded(t) && t.key" class="notify-chip__sticky-dot"></span>
      </article>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.notify-stack {
  position: fixed;
  /* Sit below the TopBar (~52 px) AND the DemandBar (~70 px tall mobile strip).
     Without this clearance the chips would land on top of the demand row's
     icons and the player would tap the wrong thing. */
  top: calc(132px + max(env(safe-area-inset-top), 0px));
  right: 8px;
  z-index: 14;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
  pointer-events: none;
  max-width: calc(100vw - 16px);
}

.notify-chip {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px 8px 10px;
  background: var(--surf-3);
  border: 1px solid var(--gold-line);
  backdrop-filter: blur(var(--blur-soft));
  -webkit-backdrop-filter: blur(var(--blur-soft));
  box-shadow: var(--shadow-2);
  font-size: 12px;
  letter-spacing: 0.02em;
  color: var(--c-text);
  cursor: pointer;
  user-select: none;
  position: relative;
  /* The width transition is the heart of the collapse → icon-only animation. */
  transition:
    width 320ms var(--ease-out-fancy),
    max-width 320ms var(--ease-out-fancy),
    border-radius 320ms var(--ease-out-fancy),
    padding 320ms var(--ease-out-fancy),
    border-color 220ms ease,
    box-shadow 220ms ease;
}

.notify-chip--expanded {
  width: min(320px, calc(100vw - 16px));
  max-width: min(320px, calc(100vw - 16px));
  border-radius: 14px;
  padding: 8px 6px 8px 12px;
}
.notify-chip--collapsed {
  width: 44px;
  max-width: 44px;
  height: 44px;
  border-radius: 50%;
  padding: 0;
  justify-content: center;
}

/* Kind-tinted variants */
.notify-chip--celebrate {
  border-color: var(--gold-line-strong);
  background: linear-gradient(180deg, rgba(245, 196, 81, 0.18), rgba(8, 10, 22, 0.92) 80%);
  box-shadow: var(--gold-glow-strong), var(--shadow-2);
}
.notify-chip--celebrate.notify-chip--collapsed {
  animation: celebrate-pulse 2.4s ease-in-out infinite;
}
.notify-chip--warn {
  border-color: rgba(232, 97, 90, 0.55);
  background: linear-gradient(180deg, rgba(232, 97, 90, 0.16), rgba(8, 10, 22, 0.92) 80%);
}
.notify-chip--warn.notify-chip--collapsed {
  animation: warn-pulse 2.4s ease-in-out infinite;
}
@keyframes celebrate-pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(245, 196, 81, 0); }
  50% { box-shadow: 0 0 22px -4px rgba(245, 196, 81, 0.55); }
}
@keyframes warn-pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(232, 97, 90, 0); }
  50% { box-shadow: 0 0 22px -4px rgba(232, 97, 90, 0.5); }
}

.notify-chip__icon {
  font-size: 20px;
  line-height: 1;
  flex-shrink: 0;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.5));
}

.notify-chip__body {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  overflow: hidden;
}
.notify-chip__title {
  font-family: var(--font-display);
  letter-spacing: 0.06em;
  font-size: 12px;
  color: var(--c-accent);
  line-height: 1.05;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.notify-chip__msg {
  font-size: 11px;
  color: var(--c-text-dim);
  line-height: 1.3;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.notify-chip--celebrate .notify-chip__title { color: var(--c-accent); }
.notify-chip--warn .notify-chip__title { color: var(--c-danger); }

.notify-chip__close {
  flex-shrink: 0;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid var(--line-soft);
  color: var(--c-text-dim);
  font-size: 16px;
  line-height: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  -webkit-tap-highlight-color: transparent;
}
.notify-chip__close:active {
  background: rgba(232, 97, 90, 0.18);
  color: var(--c-danger);
  border-color: rgba(232, 97, 90, 0.35);
}

/* Sticky dot — pulses on collapsed sticky chips (Aufzugsstau, Brand …) so
   the player knows the condition is still live, even after collapse. */
.notify-chip__sticky-dot {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--c-danger);
  box-shadow: 0 0 8px -1px var(--c-danger);
  animation: sticky-dot 1.4s ease-in-out infinite;
}
.notify-chip--celebrate .notify-chip__sticky-dot { background: var(--c-accent); box-shadow: 0 0 8px -1px var(--c-accent); }
@keyframes sticky-dot {
  0%, 100% { transform: scale(1); opacity: 0.85; }
  50% { transform: scale(1.4); opacity: 1; }
}

/* Enter/leave: slide in from off-screen right. */
.notify-enter-active,
.notify-leave-active {
  transition: transform 320ms var(--ease-out-fancy), opacity 220ms ease;
}
.notify-enter-from {
  opacity: 0;
  transform: translateX(120%);
}
.notify-leave-to {
  opacity: 0;
  transform: translateX(120%);
}
</style>
