import { defineStore } from "pinia";
import { ref, watch } from "vue";
import { startAudio, type AudioContextHints, type AudioEngineHandle } from "../audio/audio-engine.js";
import { TRACKS, type Track, type TrackCategory } from "../audio/tracks.js";

const STORAGE_KEY = "stv:audio";

interface PersistedAudio {
  mode: "music" | "off";
  volume: number;
}

function loadPersisted(): PersistedAudio {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { mode: "music", volume: 0.5 };
    const parsed = JSON.parse(raw);
    // Old saves may carry `mode: "ambient"` — normalize to "music".
    return {
      mode: parsed.mode === "off" ? "off" : "music",
      volume: typeof parsed.volume === "number" ? Math.max(0, Math.min(1, parsed.volume)) : 0.5,
    };
  } catch {
    return { mode: "music", volume: 0.5 };
  }
}

/** Snapshot of a track for UI lists (no `compose` function). */
export interface TrackInfo {
  id: string;
  title: string;
  mood: string;
  category: TrackCategory;
  bpm: number;
  blurb?: string;
}

function trackInfo(t: Track): TrackInfo {
  const info: TrackInfo = { id: t.id, title: t.title, mood: t.mood, category: t.category, bpm: t.bpm };
  if (t.blurb !== undefined) info.blurb = t.blurb;
  return info;
}

export const useAudioStore = defineStore("audio", () => {
  const persisted = loadPersisted();
  const mode = ref<"music" | "off">(persisted.mode);
  const volume = ref<number>(persisted.volume);
  const started = ref<boolean>(false);
  const loading = ref<boolean>(false);
  const currentTrackTitle = ref<string | null>(null);
  const currentTrackId = ref<string | null>(null);
  const manualTrackId = ref<string | null>(null);
  const category = ref<TrackCategory>("game");
  let handle: AudioEngineHandle | null = null;

  /** All tracks split by category, for the Jukebox UI. */
  const tracks = TRACKS.map(trackInfo);
  const menuTracks = tracks.filter((t) => t.category === "menu");
  const gameTracks = tracks.filter((t) => t.category === "game");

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
   * suspended.
   */
  function ensureStarted() {
    if (handle) return handle;
    handle = startAudio();
    handle.setMode(mode.value);
    handle.setVolume(volume.value);
    handle.setCategory(category.value);
    handle.onTrackChange((title, id) => {
      currentTrackTitle.value = title;
      currentTrackId.value = id;
    });
    handle.onLoadingChange((l) => {
      loading.value = l;
    });
    handle.onManualChange((id) => {
      manualTrackId.value = id;
    });
    started.value = true;
    return handle;
  }

  function setMode(m: "music" | "off") {
    mode.value = m;
    handle?.setMode(m);
    persist();
  }

  function setVolume(v: number) {
    volume.value = v;
    handle?.setVolume(v);
    persist();
  }

  function toggleMute() {
    setMode(mode.value === "music" ? "off" : "music");
  }

  function setContext(c: AudioContextHints) {
    handle?.setContext(c);
  }

  function setCategory(c: TrackCategory) {
    category.value = c;
    handle?.setCategory(c);
  }

  function skipTrack() {
    handle?.skip();
  }

  /** Pick a specific track from the Jukebox; this disables auto-selection. */
  function playTrack(id: string) {
    ensureStarted();
    handle?.setManualTrack(id);
  }

  /** Resume adaptive selection (clears the Jukebox lock). */
  function returnToAuto() {
    handle?.setManualTrack(null);
  }

  watch([mode, volume], () => persist());

  return {
    mode,
    volume,
    started,
    loading,
    currentTrackTitle,
    currentTrackId,
    manualTrackId,
    category,
    tracks,
    menuTracks,
    gameTracks,
    ensureStarted,
    setMode,
    setVolume,
    toggleMute,
    setContext,
    setCategory,
    skipTrack,
    playTrack,
    returnToAuto,
  };
});
