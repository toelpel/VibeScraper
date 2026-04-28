import { defineStore } from "pinia";
import { shallowRef } from "vue";

/**
 * Bridge between the Pixi person-sim's runtime queue data and Vue
 * components that need to react to it (PulseBar's Pendelzeit chip in
 * particular). The static `elevatorRoute` formula in `@vibescraper/shared`
 * uses tower-population/shafts as cab load — blind to actual queue spikes
 * and watchdog-triggered cab resets. Feeding this map into
 * `computeCommute(..., { queueByShaft })` makes the chip honestly degrade
 * when an elevator is overloaded *right now*.
 *
 * Updated by `game-scene` whenever the per-shaft queue changes (frame-
 * coalesced via fingerprint). `shallowRef` because the Map ref identity
 * changes on each replacement; the contents are read-only.
 */
export const useElevatorStore = defineStore("elevator", () => {
  const queueByShaft = shallowRef<Map<number, number>>(new Map());

  function setQueue(next: Map<number, number>) {
    queueByShaft.value = next;
  }

  return { queueByShaft, setQueue };
});
