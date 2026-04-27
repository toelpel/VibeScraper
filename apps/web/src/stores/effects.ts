import { defineStore } from "pinia";
import { ref } from "vue";

/**
 * A cross-component event bus for visual effects driven by game events
 * (quests, stars). Components that own a Pixi scene watch `lastConfetti`
 * and fire the actual particle burst. Using a ref-with-id pattern avoids
 * double-firing from stale watchers.
 */
export interface ConfettiRequest {
  id: number;
  screenX: number | null;
  screenY: number | null;
}

let nextId = 1;

export const useEffectsStore = defineStore("effects", () => {
  const lastConfetti = ref<ConfettiRequest | null>(null);

  function celebrate(screenX: number | null = null, screenY: number | null = null) {
    lastConfetti.value = { id: nextId++, screenX, screenY };
  }

  return { lastConfetti, celebrate };
});
