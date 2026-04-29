import { defineStore } from "pinia";
import { shallowRef } from "vue";

/**
 * Live per-room occupancy bridged from the Pixi person-sim into Vue.
 * Sourced from `PersonSimLayer.getRoomPopulation()` — the count of named
 * persons currently *inside* each room (idle/spawning/walking_in), keyed
 * by room.id. RoomDetail consumes this so "Belegung" matches what the
 * player visually sees (avatars in the cell), instead of the legacy
 * diurnal sine-wave that pre-dated the real person-sim and was
 * disconnected from real traffic.
 *
 * Updated by `game-scene` once per render frame (fingerprint-coalesced).
 * `shallowRef` because the Map identity changes on each replacement; the
 * contents are read-only.
 */
export const useOccupancyStore = defineStore("occupancy", () => {
  const populationByRoom = shallowRef<Map<string, number>>(new Map());
  const towerHeadcount = shallowRef(0);

  function setPopulation(next: Map<string, number>, headcount: number): void {
    populationByRoom.value = next;
    towerHeadcount.value = headcount;
  }

  return { populationByRoom, towerHeadcount, setPopulation };
});
