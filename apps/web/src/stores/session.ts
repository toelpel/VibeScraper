import { defineStore } from "pinia";
import { ref } from "vue";

export type Screen = "start" | "game";

export const useSessionStore = defineStore("session", () => {
  const screen = ref<Screen>("start");
  const activeSaveId = ref<number | null>(null);
  const activeSaveName = ref<string | null>(null);

  function enterGame(saveId: number | null, saveName: string | null) {
    activeSaveId.value = saveId;
    activeSaveName.value = saveName;
    screen.value = "game";
  }

  function backToStart() {
    screen.value = "start";
  }

  return { screen, activeSaveId, activeSaveName, enterGame, backToStart };
});
