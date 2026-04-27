import { defineStore } from "pinia";
import { ref } from "vue";

/**
 * A cross-component event bus for visual effects driven by game events
 * (quests, stars, weddings). Components that own a Pixi scene watch the
 * `last*` refs and fire the actual particle burst. Using a ref-with-id
 * pattern avoids double-firing from stale watchers.
 */
export interface ConfettiRequest {
  id: number;
  screenX: number | null;
  screenY: number | null;
}

export interface FireworksRequest {
  id: number;
  /** How long the show should run, in real-time ms. */
  durationMs: number;
}

let nextId = 1;

export const useEffectsStore = defineStore("effects", () => {
  const lastConfetti = ref<ConfettiRequest | null>(null);
  const lastFireworks = ref<FireworksRequest | null>(null);

  function celebrate(screenX: number | null = null, screenY: number | null = null) {
    lastConfetti.value = { id: nextId++, screenX, screenY };
  }

  /**
   * Background-city fireworks show — used for star upgrades and the
   * cathedral wedding. Default duration scales with the kind of milestone:
   * a single star bump is short and bright; a 5★ + wedding combo can
   * stack to ~12 seconds for a real "credits roll" feel.
   */
  function celebrateBig(durationMs = 9000) {
    lastFireworks.value = { id: nextId++, durationMs };
  }

  return { lastConfetti, lastFireworks, celebrate, celebrateBig };
});
