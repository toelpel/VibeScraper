import { defineStore } from "pinia";
import { ref, watch } from "vue";
import { startAudio, type AudioContextHints, type AudioEngineHandle } from "../audio/audio-engine.js";

const STORAGE_KEY = "stv:audio";

interface PersistedAudio {
  mode: "music" | "ambient" | "off";
  volume: number;
}

function loadPersisted(): PersistedAudio {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { mode: "music", volume: 0.5 };
    const parsed = JSON.parse(raw);
    return {
      mode: parsed.mode === "ambient" || parsed.mode === "off" ? parsed.mode : "music",
      volume: typeof parsed.volume === "number" ? Math.max(0, Math.min(1, parsed.volume)) : 0.5,
    };
  } catch {
    return { mode: "music", volume: 0.5 };
  }
}

export const useAudioStore = defineStore("audio", () => {
  const persisted = loadPersisted();
  const mode = ref<"music" | "ambient" | "off">(persisted.mode);
  const volume = ref<number>(persisted.volume);
  const started = ref<boolean>(false);
  const currentTrackTitle = ref<string | null>(null);
  let handle: AudioEngineHandle | null = null;

  function persist() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ mode: mode.value, volume: volume.value }),
      );
    } catch {
      /* storage may be unavailable */
    }
  }

  /**
   * Bootstrap WebAudio. Must be invoked from within a real user-gesture
   * handler (click/keydown), otherwise browsers will leave the context
   * suspended. Returns the engine handle so callers can chain SFX.
   */
  function ensureStarted() {
    if (handle) return handle;
    handle = startAudio();
    handle.setMode(mode.value);
    handle.setVolume(volume.value);
    handle.onTrackChange((title) => {
      currentTrackTitle.value = title;
    });
    started.value = true;
    return handle;
  }

  function setMode(m: "music" | "ambient" | "off") {
    mode.value = m;
    handle?.setMode(m);
    persist();
  }

  function setVolume(v: number) {
    volume.value = v;
    handle?.setVolume(v);
    persist();
  }

  function cycleMode() {
    if (mode.value === "music") setMode("ambient");
    else if (mode.value === "ambient") setMode("off");
    else setMode("music");
  }

  function setContext(c: AudioContextHints) {
    handle?.setContext(c);
  }

  function skipTrack() {
    handle?.skip();
  }

  function sfxClick() { handle?.playUiClick(); }
  function sfxPlace() { handle?.playPlace(); }
  function sfxFire() { handle?.playFireAlarm(); }
  function sfxCelebrate() { handle?.playCelebrate(); }

  // Persist on change as a safety net.
  watch([mode, volume], () => persist());

  return {
    mode,
    volume,
    started,
    currentTrackTitle,
    ensureStarted,
    setMode,
    setVolume,
    cycleMode,
    setContext,
    skipTrack,
    sfxClick,
    sfxPlace,
    sfxFire,
    sfxCelebrate,
  };
});
