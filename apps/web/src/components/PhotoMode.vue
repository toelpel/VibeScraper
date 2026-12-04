<script setup lang="ts">
/**
 * Photo Mode overlay — fades the HUD, locks the clock to "paused" briefly,
 * shows a centered shutter button and a polaroid-style frame around the
 * canvas. K toggles, Esc exits.
 */
import { computed, onMounted, onUnmounted, watch } from "vue";
import {
  computeVibe,
  dayIndex,
  getSeason,
  hourOfDay,
  SEASON_LABELS_DE,
  weekdayLabel,
} from "@vibescraper/shared";
import { isModalOpen } from "../lib/modal.js";
import { useGameStore } from "../stores/game.js";
import { usePhotoStore } from "../stores/photo.js";
import { useSessionStore } from "../stores/session.js";
import { useUiStore } from "../stores/ui.js";

const ui = useUiStore();
const photo = usePhotoStore();
const game = useGameStore();
const session = useSessionStore();

const stamp = computed(() => {
  const t = game.state.tick;
  const season = getSeason(t);
  return {
    name: session.activeSaveName ?? "Vibescraper",
    date: `Tag ${dayIndex(t)} · ${SEASON_LABELS_DE[season]}`,
    time: `${weekdayLabel(t)} ${String(hourOfDay(t)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`,
    vibe: computeVibe(game.state.rooms).vibe,
    stars: game.state.stars,
  };
});

function onKey(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
  if (e.key === "k" || e.key === "K") {
    // Not behind the tech tree, help or a result dialog.
    if (isModalOpen() && !ui.photoModeActive) return;
    e.preventDefault();
    ui.togglePhotoMode();
  } else if (e.key === "Escape" && ui.photoModeActive) {
    e.preventDefault();
    ui.exitPhotoMode();
  } else if (e.key === " " && ui.photoModeActive) {
    e.preventDefault();
    void photo.shutter();
  }
}

// Watch flag and add/remove a body-class so the global UI fade can hook off it.
watch(
  () => ui.photoModeActive,
  (active) => {
    document.body.classList.toggle("photo-mode-active", active);
  },
  { immediate: true },
);

onMounted(() => window.addEventListener("keydown", onKey));
onUnmounted(() => {
  window.removeEventListener("keydown", onKey);
  document.body.classList.remove("photo-mode-active");
});
</script>

<template>
  <Transition name="photo-fade">
    <div v-if="ui.photoModeActive" class="photo-mode">
      <!-- Polaroid frame: thin gold lines top/bottom + corner ornaments -->
      <div class="photo-mode__frame">
        <div class="photo-mode__corner photo-mode__corner--tl"></div>
        <div class="photo-mode__corner photo-mode__corner--tr"></div>
        <div class="photo-mode__corner photo-mode__corner--bl"></div>
        <div class="photo-mode__corner photo-mode__corner--br"></div>
      </div>

      <!-- Top stamp: tower name -->
      <div class="photo-mode__top">
        <div class="photo-mode__brand">VIBESCRAPER · PHOTO MODE</div>
      </div>

      <!-- Bottom stamp: tower id + date + stars -->
      <div class="photo-mode__bottom">
        <div class="photo-mode__stamp">
          <div class="photo-mode__stamp-tower">{{ stamp.name }}</div>
          <div class="photo-mode__stamp-meta">{{ stamp.date }} · {{ stamp.time }}</div>
        </div>
        <button
          class="photo-mode__shutter"
          :disabled="photo.capturing"
          @click="photo.shutter()"
          aria-label="Foto aufnehmen"
        >
          <span class="photo-mode__shutter-ring"></span>
          <span class="photo-mode__shutter-dot"></span>
        </button>
        <div class="photo-mode__stamp photo-mode__stamp--right">
          <div class="photo-mode__stamp-stars">
            <span v-for="n in 5" :key="n" :class="{ on: n <= stamp.stars }">★</span>
          </div>
          <div class="photo-mode__stamp-vibe">{{ stamp.vibe.toUpperCase() }}</div>
        </div>
      </div>

      <div class="photo-mode__hint">
        <kbd>K</kbd> verlassen ·
        <kbd>Leertaste</kbd> auslösen ·
        <kbd>Esc</kbd> abbrechen
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.photo-mode {
  position: fixed;
  inset: 0;
  z-index: 200;
  pointer-events: none;
  font-family: var(--font-body);
  color: var(--c-text);
  /* Strong black bars top + bottom to read like a cinema photo. */
  --bar: 96px;
}

.photo-mode__frame {
  position: absolute;
  inset: 24px;
  border: 1px solid rgba(245, 196, 81, 0.32);
  border-radius: 4px;
  pointer-events: none;
  box-shadow:
    0 0 0 1px rgba(0, 0, 0, 0.4) inset,
    0 0 64px 12px rgba(0, 0, 0, 0.55) inset;
}

.photo-mode__corner {
  position: absolute;
  width: 22px;
  height: 22px;
  border: 2px solid var(--c-accent);
}
.photo-mode__corner--tl { top: -1px; left: -1px; border-right: none; border-bottom: none; }
.photo-mode__corner--tr { top: -1px; right: -1px; border-left: none; border-bottom: none; }
.photo-mode__corner--bl { bottom: -1px; left: -1px; border-right: none; border-top: none; }
.photo-mode__corner--br { bottom: -1px; right: -1px; border-left: none; border-top: none; }

.photo-mode__top {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: var(--bar);
  background: linear-gradient(to bottom, rgba(0,0,0,0.86), rgba(0,0,0,0));
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 18px;
}

.photo-mode__brand {
  font-family: var(--font-display);
  letter-spacing: 0.32em;
  font-size: 13px;
  color: var(--c-accent);
  opacity: 0.85;
  text-shadow: 0 0 18px rgba(245, 196, 81, 0.4);
}

.photo-mode__bottom {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  height: var(--bar);
  background: linear-gradient(to top, rgba(0,0,0,0.92), rgba(0,0,0,0));
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  padding: 0 48px 10px;
  gap: 24px;
  pointer-events: none;
}

.photo-mode__stamp {
  display: flex;
  flex-direction: column;
  gap: 4px;
  pointer-events: none;
}
.photo-mode__stamp--right {
  text-align: right;
  align-items: flex-end;
}

.photo-mode__stamp-tower {
  font-weight: 700;
  font-size: 16px;
  letter-spacing: 0.06em;
}
.photo-mode__stamp-meta {
  font-size: 11px;
  color: var(--c-text-dim);
  letter-spacing: 0.08em;
  font-variant-numeric: tabular-nums;
}
.photo-mode__stamp-stars span {
  color: rgba(245, 196, 81, 0.22);
  font-size: 14px;
  margin: 0 1px;
  transition: color 200ms;
}
.photo-mode__stamp-stars span.on {
  color: var(--c-accent);
  text-shadow: 0 0 8px rgba(245, 196, 81, 0.55);
}
.photo-mode__stamp-vibe {
  font-size: 10px;
  letter-spacing: 0.22em;
  color: var(--c-text-dim);
  margin-top: 2px;
}

.photo-mode__shutter {
  position: relative;
  width: 64px;
  height: 64px;
  border-radius: 999px;
  background: transparent;
  border: none;
  cursor: pointer;
  pointer-events: auto;
  display: grid;
  place-items: center;
  transition: transform 160ms var(--ease-out-fancy);
}
.photo-mode__shutter:hover { transform: scale(1.05); }
.photo-mode__shutter:active { transform: scale(0.95); }
.photo-mode__shutter:disabled { opacity: 0.4; cursor: wait; }

.photo-mode__shutter-ring {
  position: absolute;
  inset: 0;
  border: 2px solid var(--c-accent);
  border-radius: 999px;
  box-shadow: var(--gold-glow-strong), 0 4px 18px rgba(0,0,0,0.55);
}
.photo-mode__shutter-dot {
  width: 44px;
  height: 44px;
  border-radius: 999px;
  background: linear-gradient(135deg, #fff3d0, #f5c451 60%, #c79330);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.4),
    inset 0 -2px 4px rgba(0, 0, 0, 0.3);
}

.photo-mode__hint {
  position: absolute;
  top: calc(var(--bar) + 14px);
  left: 50%;
  transform: translateX(-50%);
  font-size: 11px;
  color: var(--c-text-dim);
  letter-spacing: 0.06em;
  display: flex;
  gap: 8px;
  align-items: center;
}
.photo-mode__hint kbd {
  background: var(--surf-2);
  border: 1px solid var(--gold-line);
  padding: 2px 8px;
  border-radius: 6px;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--c-accent);
}

.photo-fade-enter-active,
.photo-fade-leave-active {
  transition: opacity 360ms var(--ease-out-fancy);
}
.photo-fade-enter-from,
.photo-fade-leave-to {
  opacity: 0;
}
</style>
