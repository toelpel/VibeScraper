<script setup lang="ts">
/**
 * MascotPanel — "Mira", VibeScraper's nostalgic CoBi-style UI companion.
 *
 * A pure-SVG architect with a yellow hard-hat and a clipboard, anchored
 * bottom-right. She doesn't simulate anything — she's a cheerleader who
 * reacts to the player's milestones (cheer on star-up, panic during a fire,
 * wink when the bank is fat, yawn when the player has been idle a while).
 * Click her to open the Help modal — same role she plays in the original.
 *
 * Design constraints:
 *  - Every state is achieved with CSS keyframes; no per-frame JS render.
 *  - The state-machine is a tiny in-component setup (no Pinia store needed).
 *  - The whole thing is hidden when `ui.visualOptions.mascot` is false.
 *  - Speech bubbles auto-dismiss after `BUBBLE_MS` so they never linger.
 */
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useEffectsStore } from "../stores/effects.js";
import { useGameStore } from "../stores/game.js";
import { useUiStore } from "../stores/ui.js";
import { isEventActive } from "@vibescraper/shared";

type State = "idle" | "cheer" | "panic" | "wink" | "yawn";

const ui = useUiStore();
const game = useGameStore();
const fx = useEffectsStore();

const state = ref<State>("idle");
const bubble = ref<string | null>(null);
const idleSinceMs = ref<number>(performance.now());
const lastWinkTick = ref<number>(-Infinity);

const BUBBLE_MS = 2400;
const CHEER_MS = 1200;
const PANIC_MS = 1600;
const WINK_MS = 800;
const YAWN_MS = 1800;
const IDLE_THRESHOLD_MS = 60_000;

let stateResetTimer: ReturnType<typeof setTimeout> | null = null;
let bubbleTimer: ReturnType<typeof setTimeout> | null = null;
let watchdog: ReturnType<typeof setInterval> | null = null;

function setState(next: State, durationMs: number, message?: string): void {
  state.value = next;
  if (stateResetTimer) clearTimeout(stateResetTimer);
  stateResetTimer = setTimeout(() => { state.value = "idle"; }, durationMs);
  if (message !== undefined) showBubble(message);
}

function showBubble(text: string): void {
  bubble.value = text;
  if (bubbleTimer) clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(() => { bubble.value = null; }, BUBBLE_MS);
}

// React to confetti (quest complete, star-up, wedding) → cheer.
watch(
  () => fx.lastConfetti?.id,
  (id) => {
    if (id === undefined) return;
    idleSinceMs.value = performance.now();
    setState("cheer", CHEER_MS, "Stark!");
  },
);

// React to a fire breaking out — panic until the fire ends.
const activeFire = computed(() => {
  const evs = game.state.events ?? [];
  return evs.some((e) => e.kind === "fire" && isEventActive(e, game.state.tick));
});
watch(activeFire, (now, prev) => {
  if (now && !prev) {
    idleSinceMs.value = performance.now();
    setState("panic", PANIC_MS, "Brand! Ruhe bewahren.");
  }
});

// Star-up speech bubble — piggybacks on the existing watcher in GameScreen.
watch(
  () => game.state.stars,
  (now, prev) => {
    if (typeof prev === "number" && now > prev) {
      idleSinceMs.value = performance.now();
      showBubble(`★ ${now}!`);
    }
  },
);

// Periodic wink when the player is wealthy — cap to one wink per ~3 sim-min.
watch(
  () => game.state.tick,
  (tick) => {
    if (game.state.cash <= 5_000_000) return;
    if (tick - lastWinkTick.value < 180) return;
    if (state.value !== "idle") return;
    if (Math.random() < 0.05) {
      lastWinkTick.value = tick;
      idleSinceMs.value = performance.now();
      setState("wink", WINK_MS);
    }
  },
);

// Idle watchdog — yawn when the player hasn't done anything in a minute.
function bumpIdle() {
  idleSinceMs.value = performance.now();
}

function tickWatchdog() {
  if (state.value !== "idle") return;
  if (performance.now() - idleSinceMs.value > IDLE_THRESHOLD_MS) {
    idleSinceMs.value = performance.now();
    setState("yawn", YAWN_MS);
  }
}

onMounted(() => {
  window.addEventListener("pointerdown", bumpIdle);
  window.addEventListener("keydown", bumpIdle);
  watchdog = setInterval(tickWatchdog, 4000);
});
onUnmounted(() => {
  window.removeEventListener("pointerdown", bumpIdle);
  window.removeEventListener("keydown", bumpIdle);
  if (watchdog) clearInterval(watchdog);
  if (stateResetTimer) clearTimeout(stateResetTimer);
  if (bubbleTimer) clearTimeout(bubbleTimer);
});

function onClick() {
  // Echo the original SimTower behavior: clicking COBI opens the help.
  ui.toggleTopPanel("help");
  setState("cheer", 700);
}
</script>

<template>
  <div v-if="ui.visualOptions.mascot" class="mascot" :class="`mascot--${state}`" @click="onClick" :title="'Mira — Klick für Hilfe'">
    <transition name="bubble">
      <div v-if="bubble" class="mascot__bubble">{{ bubble }}</div>
    </transition>
    <svg class="mascot__svg" viewBox="0 0 100 110" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <!-- Ground shadow -->
      <ellipse class="mascot__shadow" cx="50" cy="105" rx="22" ry="3" />
      <!-- Body -->
      <g class="mascot__body">
        <!-- Legs -->
        <rect class="mascot__leg mascot__leg--l" x="38" y="78" width="8" height="22" rx="2" />
        <rect class="mascot__leg mascot__leg--r" x="54" y="78" width="8" height="22" rx="2" />
        <!-- Torso (architect's vest) -->
        <path class="mascot__torso" d="M30 50 Q30 44 36 44 H64 Q70 44 70 50 V82 H30 Z" />
        <!-- High-vis stripe -->
        <rect class="mascot__hivis" x="30" y="64" width="40" height="4" />
        <!-- Clipboard -->
        <g class="mascot__clipboard">
          <rect x="22" y="60" width="14" height="18" rx="2" fill="#f5f5f0" stroke="#3a2a1a" stroke-width="1.2"/>
          <rect x="26" y="58" width="6" height="3" rx="1" fill="#a8a8a0"/>
          <line x1="25" y1="65" x2="33" y2="65" stroke="#7a7a78" stroke-width="0.8"/>
          <line x1="25" y1="69" x2="33" y2="69" stroke="#7a7a78" stroke-width="0.8"/>
          <line x1="25" y1="73" x2="31" y2="73" stroke="#7a7a78" stroke-width="0.8"/>
        </g>
        <!-- Arms -->
        <rect class="mascot__arm mascot__arm--l" x="22" y="50" width="10" height="18" rx="3" />
        <rect class="mascot__arm mascot__arm--r" x="68" y="50" width="10" height="18" rx="3" />
      </g>
      <!-- Head -->
      <g class="mascot__head">
        <!-- Neck -->
        <rect x="44" y="40" width="12" height="6" fill="#e8c08a"/>
        <!-- Face -->
        <circle class="mascot__face" cx="50" cy="32" r="13" />
        <!-- Hair tuft -->
        <path d="M40 26 Q44 18 50 22 Q56 18 60 26" fill="#3a2a1a"/>
        <!-- Hard-hat -->
        <path class="mascot__hat" d="M34 22 Q34 12 50 12 Q66 12 66 22 V25 H34 Z" />
        <rect class="mascot__hat-band" x="34" y="22" width="32" height="3" />
        <!-- Eyes (default) -->
        <g class="mascot__eyes mascot__eyes--default">
          <circle cx="44" cy="32" r="1.5" fill="#1a1a24"/>
          <circle cx="56" cy="32" r="1.5" fill="#1a1a24"/>
        </g>
        <!-- Wink eyes -->
        <g class="mascot__eyes mascot__eyes--wink">
          <circle cx="44" cy="32" r="1.5" fill="#1a1a24"/>
          <path d="M53 32 Q56 30 59 32" stroke="#1a1a24" stroke-width="1.2" fill="none"/>
        </g>
        <!-- Closed eyes (yawn / panic) -->
        <g class="mascot__eyes mascot__eyes--closed">
          <path d="M41 32 Q44 30 47 32" stroke="#1a1a24" stroke-width="1.2" fill="none"/>
          <path d="M53 32 Q56 30 59 32" stroke="#1a1a24" stroke-width="1.2" fill="none"/>
        </g>
        <!-- Mouth (default) -->
        <path class="mascot__mouth mascot__mouth--default" d="M46 38 Q50 40 54 38" stroke="#1a1a24" stroke-width="1" fill="none"/>
        <!-- Mouth (cheer / smile) -->
        <path class="mascot__mouth mascot__mouth--cheer" d="M44 36 Q50 42 56 36" stroke="#1a1a24" stroke-width="1.4" fill="none"/>
        <!-- Mouth (panic O) -->
        <ellipse class="mascot__mouth mascot__mouth--panic" cx="50" cy="38" rx="2" ry="2.5" fill="#1a1a24"/>
        <!-- Mouth (yawn open) -->
        <ellipse class="mascot__mouth mascot__mouth--yawn" cx="50" cy="38" rx="3.5" ry="3.5" fill="#1a1a24"/>
      </g>
    </svg>
  </div>
</template>

<style scoped>
.mascot {
  position: absolute;
  /* Sits ABOVE the bottom-right stack (Events + Demand) so an opened demand
     panel never grows up into Mira. The right-offset still clears the
     BuildMenu rail/expanded width via the same pattern (90 px keeps her
     visible when the build menu is in the rail-only mode). */
  bottom: 240px;
  right: 90px;
  width: 86px;
  height: 96px;
  pointer-events: auto;
  cursor: pointer;
  user-select: none;
  z-index: 6;
  transition: transform 220ms var(--ease-out-fancy);
  filter: drop-shadow(0 8px 16px rgba(0, 0, 0, 0.35));
}
.mascot:hover {
  transform: translateY(-4px);
}
.mascot__svg {
  width: 100%;
  height: 100%;
  overflow: visible;
}
.mascot__shadow { fill: rgba(0, 0, 0, 0.32); }
.mascot__torso { fill: #d77a2a; stroke: #3a2a1a; stroke-width: 1.2; }
.mascot__hivis { fill: #f5c451; }
.mascot__leg { fill: #2a364a; }
.mascot__arm { fill: #d77a2a; stroke: #3a2a1a; stroke-width: 1; }
.mascot__face { fill: #f3d4a8; stroke: #c08a5a; stroke-width: 0.8; }
.mascot__hat { fill: #f5c451; stroke: #3a2a1a; stroke-width: 1.2; }
.mascot__hat-band { fill: #d99a2a; }

/* --- Idle: gentle breathing + occasional blink --- */
@keyframes mascot-breathe {
  0%, 100% { transform: translateY(0) scale(1); }
  50%      { transform: translateY(-1px) scale(1.012); }
}
@keyframes mascot-blink {
  0%, 92%, 100% { transform: scaleY(1); }
  95%           { transform: scaleY(0.1); }
}
.mascot--idle .mascot__svg {
  animation: mascot-breathe 4s ease-in-out infinite;
}
.mascot--idle .mascot__eyes--default {
  transform-origin: 50px 32px;
  animation: mascot-blink 4.5s ease-in-out infinite;
}

/* --- Cheer: jump + arms up + big smile --- */
@keyframes mascot-cheer-jump {
  0%   { transform: translateY(0); }
  35%  { transform: translateY(-14px); }
  60%  { transform: translateY(-10px) rotate(-3deg); }
  100% { transform: translateY(0); }
}
.mascot--cheer .mascot__svg {
  animation: mascot-cheer-jump 1.2s cubic-bezier(0.22, 1, 0.36, 1);
}

/* --- Panic: shake + helm wobble --- */
@keyframes mascot-shake {
  0%, 100% { transform: translateX(0); }
  20%      { transform: translateX(-3px) rotate(-2deg); }
  40%      { transform: translateX(3px) rotate(2deg); }
  60%      { transform: translateX(-2px) rotate(-1deg); }
  80%      { transform: translateX(2px) rotate(1deg); }
}
.mascot--panic .mascot__svg {
  animation: mascot-shake 200ms linear 8;
}
@keyframes mascot-hat-wobble {
  0%, 100% { transform: rotate(0); }
  25%      { transform: rotate(-6deg); }
  75%      { transform: rotate(6deg); }
}
.mascot--panic .mascot__hat,
.mascot--panic .mascot__hat-band {
  transform-origin: 50px 22px;
  animation: mascot-hat-wobble 240ms ease-in-out 6;
}

/* --- Yawn: slow open + arch --- */
@keyframes mascot-yawn-arch {
  0%, 100% { transform: scale(1); }
  50%      { transform: scale(1.04, 1.06) translateY(-2px); }
}
.mascot--yawn .mascot__svg {
  animation: mascot-yawn-arch 1.8s ease-in-out;
}

/* --- Mouth + eye visibility per state. Default: only the default pair. --- */
.mascot__eyes--wink,
.mascot__eyes--closed,
.mascot__mouth--cheer,
.mascot__mouth--panic,
.mascot__mouth--yawn {
  display: none;
}
.mascot--cheer .mascot__mouth--default { display: none; }
.mascot--cheer .mascot__mouth--cheer { display: block; }
.mascot--panic .mascot__mouth--default { display: none; }
.mascot--panic .mascot__mouth--panic { display: block; }
.mascot--panic .mascot__eyes--default { display: none; }
.mascot--panic .mascot__eyes--closed { display: block; }
.mascot--wink .mascot__eyes--default { display: none; }
.mascot--wink .mascot__eyes--wink { display: block; }
.mascot--yawn .mascot__mouth--default { display: none; }
.mascot--yawn .mascot__mouth--yawn { display: block; }
.mascot--yawn .mascot__eyes--default { display: none; }
.mascot--yawn .mascot__eyes--closed { display: block; }

/* --- Speech bubble --- */
.mascot__bubble {
  position: absolute;
  bottom: 96%;
  right: 60%;
  white-space: nowrap;
  padding: 6px 12px;
  background: var(--surf-2);
  color: var(--c-accent);
  border: 1px solid var(--gold-line-strong);
  border-radius: 14px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
  font-family: var(--font-body, "Inter", sans-serif);
  box-shadow: var(--shadow-2);
  pointer-events: none;
  transform-origin: bottom right;
}
.mascot__bubble::after {
  content: "";
  position: absolute;
  right: 16px;
  bottom: -6px;
  width: 10px;
  height: 10px;
  background: var(--surf-2);
  border-right: 1px solid var(--gold-line-strong);
  border-bottom: 1px solid var(--gold-line-strong);
  transform: rotate(45deg);
}
.bubble-enter-from { opacity: 0; transform: scale(0.6) translateY(8px); }
.bubble-enter-active { transition: all 220ms cubic-bezier(0.22, 1, 0.36, 1); }
.bubble-leave-active { transition: all 200ms ease; }
.bubble-leave-to { opacity: 0; transform: scale(0.9) translateY(-4px); }
</style>
