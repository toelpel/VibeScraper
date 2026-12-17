import { defineStore } from "pinia";
import { ref } from "vue";

export type Screen = "start" | "game";

export const useSessionStore = defineStore("session", () => {
  const screen = ref<Screen>("start");
  const activeSaveId = ref<number | null>(null);
  const activeSaveName = ref<string | null>(null);
  /**
   * Revision token of the last write this tab made to `activeSaveId` (see
   * `lib/save-db.ts`). The autosave loop passes it back so two browser tabs
   * can't silently stomp on each other. Null if we don't have one yet.
   */
  const activeSaveEtag = ref<string | null>(null);

  function enterGame(saveId: number | null, saveName: string | null, etag: string | null = null) {
    activeSaveId.value = saveId;
    activeSaveName.value = saveName;
    activeSaveEtag.value = etag;
    screen.value = "game";
  }

  function backToStart() {
    screen.value = "start";
    activeSaveId.value = null;
    activeSaveName.value = null;
    activeSaveEtag.value = null;
  }

  function setEtag(etag: string | null) {
    activeSaveEtag.value = etag;
  }

  return {
    screen,
    activeSaveId,
    activeSaveName,
    activeSaveEtag,
    enterGame,
    backToStart,
    setEtag,
  };
});
