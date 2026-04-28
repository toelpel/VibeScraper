import { defineStore } from "pinia";
import { ref } from "vue";

export type Screen = "start" | "game";

export const useSessionStore = defineStore("session", () => {
  const screen = ref<Screen>("start");
  const activeSaveId = ref<number | null>(null);
  const activeSaveName = ref<string | null>(null);
  /**
   * Strong ETag from the most recent server response for `activeSaveId`. The
   * autosave loop sends it as `If-Match` so two browser tabs can't silently
   * stomp on each other. Null if we don't have one yet (e.g. right after a
   * fresh `createSave` that the server didn't ETag).
   */
  const activeSaveEtag = ref<string | null>(null);
  /**
   * `true` once the autosave loop has detected a server-side conflict. While
   * set, autosave is suspended — the user has to either reload (taking the
   * server's version) or force-overwrite (taking the local version).
   */
  const saveConflict = ref(false);

  function enterGame(saveId: number | null, saveName: string | null, etag: string | null = null) {
    activeSaveId.value = saveId;
    activeSaveName.value = saveName;
    activeSaveEtag.value = etag;
    saveConflict.value = false;
    screen.value = "game";
  }

  function backToStart() {
    screen.value = "start";
    activeSaveId.value = null;
    activeSaveName.value = null;
    activeSaveEtag.value = null;
    saveConflict.value = false;
  }

  function setEtag(etag: string | null) {
    activeSaveEtag.value = etag;
  }

  function markConflict() {
    saveConflict.value = true;
  }

  function clearConflict() {
    saveConflict.value = false;
  }

  return {
    screen,
    activeSaveId,
    activeSaveName,
    activeSaveEtag,
    saveConflict,
    enterGame,
    backToStart,
    setEtag,
    markConflict,
    clearConflict,
  };
});
