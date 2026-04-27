import { defineStore } from "pinia";
import { ref, watch } from "vue";
import { useGameStore } from "./game.js";

export type SimSpeed = 0 | 1 | 3 | 9;

const TICK_MS_BASE = 500; // At speed=1, advance once every 500 ms (sim minute).

/**
 * Drives the simulation clock. Emits `game.tick()` at a rate determined by
 * current `speed` (0 = paused). Renders remain decoupled; this store only
 * bumps `state.tick`. Downstream systems (economy, tenants) react to the
 * change via their own watchers.
 */
export const useClockStore = defineStore("clock", () => {
  const game = useGameStore();
  const speed = ref<SimSpeed>(1);
  let handle: ReturnType<typeof setInterval> | null = null;

  function stop() {
    if (handle) {
      clearInterval(handle);
      handle = null;
    }
  }

  function start(s: SimSpeed) {
    stop();
    if (s === 0) return;
    const interval = TICK_MS_BASE / s;
    handle = setInterval(() => {
      game.tick();
    }, interval);
  }

  function setSpeed(s: SimSpeed) {
    speed.value = s;
    start(s);
  }

  function pause() {
    setSpeed(0);
  }

  function resume() {
    if (speed.value === 0) setSpeed(1);
  }

  watch(speed, (s) => start(s), { immediate: true });

  return { speed, setSpeed, pause, resume };
});
