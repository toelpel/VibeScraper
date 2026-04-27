/**
 * Audio engine — SpessaSynth + GeneralUser GS.
 *
 * Each track from `tracks.ts` builds a Standard MIDI File at runtime via
 * `Composer`/`midi-writer-js`. We hand those bytes to SpessaSynth's
 * `Sequencer`, which plays them through the GeneralUser GS SoundFont
 * loaded from `/audio/soundfont.sf3`. Real sampled instruments instead of
 * the saw-wave synth we had before.
 *
 * Adaptive selection (time-of-day / vibe / events) is unchanged. The engine
 * picks a track based on the game-context hints, lets it loop until the next
 * adaptive swap, and crossfades by ducking the synth's output gain.
 *
 * Lazy boot: nothing runs until `startAudio()` is called from a real user
 * gesture (browsers require this). The first call kicks off worklet load +
 * SoundFont fetch, which is ~8 MB on cold cache.
 */

import { WorkletSynthesizer, Sequencer } from "spessasynth_lib";
import type { Vibe } from "@vibescraper/shared";
import { TRACKS, type Track, type TrackCategory } from "./tracks.js";

type Mode = "music" | "off";

export interface AudioContextHints {
  hour: number;
  isWeekend: boolean;
  vibe: Vibe;
  stars: number;
  eventKinds: string[];
}

interface EngineState {
  ctx: AudioContext | null;
  masterGain: GainNode | null;     // global volume
  synthGain: GainNode | null;      // crossfade duck
  synth: WorkletSynthesizer | null;
  sequencer: Sequencer | null;

  currentTrack: Track | null;
  swapTimer: ReturnType<typeof setTimeout> | null;
  recentTrackIds: string[];
  loadedSf: boolean;
  /** Promise that resolves once boot is complete. */
  bootPromise: Promise<void> | null;

  context: AudioContextHints;
  /** Pool the auto-scorer is currently picking from. */
  category: TrackCategory;
  /**
   * If non-null, the player chose a specific track from the Jukebox; the
   * scheduler keeps looping it forever instead of auto-swapping.
   */
  manualTrackId: string | null;
  onTrackChange: ((title: string | null, id: string | null) => void) | null;
  onLoadingChange: ((loading: boolean) => void) | null;
  onManualChange: ((manualId: string | null) => void) | null;
}

const state: EngineState = {
  ctx: null,
  masterGain: null,
  synthGain: null,
  synth: null,
  sequencer: null,
  currentTrack: null,
  swapTimer: null,
  recentTrackIds: [],
  loadedSf: false,
  bootPromise: null,
  context: { hour: 12, isWeekend: false, vibe: "neutral", stars: 1, eventKinds: [] },
  category: "game",
  manualTrackId: null,
  onTrackChange: null,
  onLoadingChange: null,
  onManualChange: null,
};

let mode: Mode = "music";
let volume = 0.5;

const CROSSFADE_SEC = 3.0;
/** How long a track runs before the engine considers swapping (sec). */
const TRACK_SWAP_AFTER_SEC = 110;

// ---------------------------------------------------------------------------
// Adaptive track selection (unchanged from prior engine)
// ---------------------------------------------------------------------------
function timeOfDayBucket(hour: number): "morning" | "day" | "evening" | "night" {
  if (hour >= 5 && hour < 10) return "morning";
  if (hour >= 10 && hour < 17) return "day";
  if (hour >= 17 && hour < 22) return "evening";
  return "night";
}

const VIBE_TAGS: Record<Vibe, string> = {
  neutral: "",
  corporate: "vibe:corporate",
  luxe: "vibe:luxe",
  bohemian: "vibe:bohemian",
  gritty: "vibe:gritty",
  eco: "vibe:eco",
};

function scoreTrack(track: Track, ctx: AudioContextHints): number {
  let score = 1.0;
  const tod = timeOfDayBucket(ctx.hour);
  const moodTimeMap: Record<string, string[]> = {
    morning: ["morning", "ambient", "minimal", "pastoral"],
    day: ["day", "rush", "minimal", "weekend", "pastoral", "ambient"],
    evening: ["evening", "lounge", "jazz", "synthwave"],
    night: ["night", "ambient", "synthwave", "lounge", "minimal"],
  };
  if (moodTimeMap[tod]?.includes(track.mood)) score += 1.5;
  if (track.tags?.includes(tod)) score += 1.0;

  if (ctx.isWeekend) {
    if (track.mood === "weekend" || track.tags?.includes("weekend")) score += 1.6;
    if (track.mood === "rush") score -= 0.8;
  } else {
    if (track.tags?.includes("weekday")) score += 0.4;
    if (track.mood === "weekend") score -= 0.6;
  }

  const vibeTag = VIBE_TAGS[ctx.vibe];
  if (vibeTag && track.tags?.includes(vibeTag)) score += 1.2;
  if (ctx.stars >= 5 && track.tags?.includes("stars:5")) score += 0.7;

  const idx = state.recentTrackIds.indexOf(track.id);
  if (idx === state.recentTrackIds.length - 1) score -= 5.0;
  else if (idx >= 0) score -= 1.5;

  score += Math.random() * 0.4;
  return score;
}

function pickTrack(ctx: AudioContextHints): Track {
  // Manual override always wins.
  if (state.manualTrackId) {
    const manual = TRACKS.find((t) => t.id === state.manualTrackId);
    if (manual) return manual;
  }
  const candidates = TRACKS.filter((t) => t.category === state.category);
  // Crisis exception only applies to in-game pool.
  if (state.category === "game") {
    for (const ev of ctx.eventKinds) {
      if (ev === "fire" || ev === "blackout" || ev === "storm") {
        const crisis = candidates.find((t) => t.id === "crisis-pulse");
        if (crisis) return crisis;
      }
    }
  }
  let best = candidates[0]!;
  let bestScore = -Infinity;
  for (const t of candidates) {
    if (t.id === "crisis-pulse") continue;
    const s = scoreTrack(t, ctx);
    if (s > bestScore) {
      best = t;
      bestScore = s;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Boot — load worklet + SoundFont, create synth + sequencer
// ---------------------------------------------------------------------------
async function boot(): Promise<void> {
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx();
  state.ctx = ctx;

  // Resume context (some browsers start it suspended even on user gesture)
  if (ctx.state === "suspended") {
    try { await ctx.resume(); } catch { /* noop */ }
  }

  state.onLoadingChange?.(true);

  // Master gain → compressor → destination
  const masterGain = ctx.createGain();
  masterGain.gain.value = volume;
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -14;
  compressor.knee.value = 12;
  compressor.ratio.value = 3;
  compressor.attack.value = 0.005;
  compressor.release.value = 0.18;
  masterGain.connect(compressor).connect(ctx.destination);
  state.masterGain = masterGain;

  // Synth gain — used for crossfading between tracks
  const synthGain = ctx.createGain();
  synthGain.gain.value = mode === "music" ? 1 : 0;
  synthGain.connect(masterGain);
  state.synthGain = synthGain;

  // Load the AudioWorklet processor
  await ctx.audioWorklet.addModule("/spessasynth_processor.min.js");

  // Create synth + connect
  const synth = new WorkletSynthesizer(ctx);
  await synth.isReady;
  synth.connect(synthGain);
  state.synth = synth;

  // Fetch + load the SoundFont (large — first load takes a few seconds)
  const sfResp = await fetch("/audio/soundfont.sf3");
  if (!sfResp.ok) throw new Error(`Failed to fetch SoundFont: ${sfResp.status}`);
  const sfBuf = await sfResp.arrayBuffer();
  await synth.soundBankManager.addSoundBank(sfBuf, "main");
  state.loadedSf = true;

  // Create sequencer
  const seq = new Sequencer(synth, { skipToFirstNoteOn: true });
  seq.loopCount = -1; // infinite loop on the current song
  state.sequencer = seq;

  state.onLoadingChange?.(false);

  // Pick + start first track
  const first = pickTrack(state.context);
  startTrack(first, /* fadeIn */ true);
}

// ---------------------------------------------------------------------------
// Track lifecycle
// ---------------------------------------------------------------------------
function startTrack(track: Track, fadeIn: boolean): void {
  const ctx = state.ctx;
  const seq = state.sequencer;
  const sg = state.synthGain;
  if (!ctx || !seq || !sg) return;

  let bytes: Uint8Array;
  try {
    bytes = track.compose();
  } catch (err) {
    console.error("[audio] track compose failed:", track.id, err);
    return;
  }

  seq.loadNewSongList([{ binary: bytes.buffer as ArrayBuffer, fileName: `${track.id}.mid` }]);
  seq.loopCount = -1;
  seq.currentTime = 0;
  seq.play();

  state.currentTrack = track;
  state.recentTrackIds.push(track.id);
  if (state.recentTrackIds.length > 4) state.recentTrackIds.shift();
  state.onTrackChange?.(track.title, track.id);

  if (fadeIn) {
    const targetGain = mode === "music" ? 1 : 0;
    sg.gain.cancelScheduledValues(ctx.currentTime);
    sg.gain.setValueAtTime(0.0001, ctx.currentTime);
    sg.gain.linearRampToValueAtTime(targetGain, ctx.currentTime + CROSSFADE_SEC);
  }

  scheduleNextSwap();
}

/**
 * Queue an adaptive swap timed to the current track's actual duration.
 *
 * SpessaSynth parses the MIDI off the main thread, so `seq.duration` may
 * not be populated for a few hundred ms after `loadNewSongList`. We poll
 * for it (every 80ms, up to 1.6s) and then schedule the swap to fire
 * before the natural loop point — that way the crossfade replaces the
 * would-be repeat seamlessly with no audible silence.
 */
function scheduleNextSwap(): void {
  if (state.swapTimer) clearTimeout(state.swapTimer);
  if (state.manualTrackId) return;

  const trackAtSchedule = state.currentTrack;

  let attempts = 0;
  const tryRead = () => {
    if (state.manualTrackId) return;
    if (state.currentTrack !== trackAtSchedule) return; // raced; another schedule will fire
    const seq = state.sequencer;
    const dur = seq ? seq.duration : NaN;
    const ready = Number.isFinite(dur) && dur > 5 && dur < 900;
    if (ready) {
      // Swap a bit before the natural end so the crossfade overlaps the
      // would-be loop point — no audible silence, no double-trigger of intro.
      const swapInSec = Math.max(40, dur - CROSSFADE_SEC * 1.2);
      state.swapTimer = setTimeout(() => transitionToNextTrack(), swapInSec * 1000);
      return;
    }
    if (++attempts >= 20) {
      // Give up polling — fall back to a sane fixed value.
      state.swapTimer = setTimeout(() => transitionToNextTrack(), TRACK_SWAP_AFTER_SEC * 1000);
      return;
    }
    setTimeout(tryRead, 80);
  };
  // Kick off polling on the next macrotask (gives the worklet time to parse).
  setTimeout(tryRead, 60);
}

async function transitionToNextTrack(): Promise<void> {
  const ctx = state.ctx;
  const sg = state.synthGain;
  const seq = state.sequencer;
  if (!ctx || !sg || !seq) return;

  const next = pickTrack(state.context);
  if (next.id === state.currentTrack?.id) {
    // Same track picked — just keep playing, schedule another check soon.
    scheduleNextSwap();
    return;
  }

  // Crossfade: duck out, swap, ramp back in
  await fadeAndSwap(next);
}

async function fadeAndSwap(next: Track, fadeOutSec = CROSSFADE_SEC): Promise<void> {
  const ctx = state.ctx;
  const sg = state.synthGain;
  const seq = state.sequencer;
  if (!ctx || !sg || !seq) return;

  const now = ctx.currentTime;
  sg.gain.cancelScheduledValues(now);
  sg.gain.setValueAtTime(sg.gain.value, now);
  sg.gain.linearRampToValueAtTime(0.0001, now + fadeOutSec);
  await sleep((fadeOutSec + 0.05) * 1000);

  // Make sure no notes hang from the previous track
  try { state.synth?.stopAll(true); } catch { /* noop */ }
  startTrack(next, /* fadeIn */ true);
}

function skipTrack(): void {
  if (!state.currentTrack) return;
  if (state.manualTrackId) {
    // In manual mode, cycle through the current category's tracks.
    const cat = state.currentTrack.category;
    const candidates = TRACKS.filter((t) => t.category === cat && t.id !== "crisis-pulse");
    const idx = candidates.findIndex((t) => t.id === state.manualTrackId);
    const next = candidates[(idx + 1) % candidates.length]!;
    state.manualTrackId = next.id;
    state.onManualChange?.(next.id);
    void fadeAndSwap(next, 1.0);
    return;
  }
  const next = pickTrack(state.context);
  void fadeAndSwap(next, 1.0);
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------
export interface AudioEngineHandle {
  setMode: (m: Mode) => void;
  setVolume: (v: number) => void;
  setContext: (ctx: AudioContextHints) => void;
  setCategory: (c: TrackCategory) => void;
  /** Force a specific track to loop. Pass null to resume adaptive selection. */
  setManualTrack: (id: string | null) => void;
  skip: () => void;
  onTrackChange: (cb: (title: string | null, id: string | null) => void) => void;
  onLoadingChange: (cb: (loading: boolean) => void) => void;
  onManualChange: (cb: (manualId: string | null) => void) => void;
  getCurrentTrackTitle: () => string | null;
  isStarted: () => boolean;
  destroy: () => void;
}

/**
 * Bootstrap the audio engine. Must be called from a user gesture (the first
 * call kicks off WebAudio + worklet + SoundFont). Subsequent calls return
 * the same handle.
 */
export function startAudio(): AudioEngineHandle {
  if (!state.bootPromise) {
    state.bootPromise = boot().catch((err) => {
      console.error("[audio] boot failed:", err);
      state.onLoadingChange?.(false);
    });
  }
  return makeHandle();
}

function fadeGain(node: GainNode | null, target: number, durSec = 0.5): void {
  if (!node || !state.ctx) return;
  const now = state.ctx.currentTime;
  node.gain.cancelScheduledValues(now);
  node.gain.setValueAtTime(node.gain.value, now);
  node.gain.linearRampToValueAtTime(target, now + durSec);
}

function makeHandle(): AudioEngineHandle {
  return {
    setMode(m) {
      mode = m;
      fadeGain(state.synthGain, m === "music" ? 1 : 0, 0.5);
      // When muted, pause the sequencer to free up CPU
      const seq = state.sequencer;
      if (seq) {
        if (m === "off") {
          seq.pause();
          if (state.swapTimer) { clearTimeout(state.swapTimer); state.swapTimer = null; }
        } else if (seq.paused) {
          seq.play();
          scheduleNextSwap();
        }
      }
    },
    setVolume(v) {
      volume = Math.max(0, Math.min(1, v));
      fadeGain(state.masterGain, volume, 0.2);
    },
    setContext(c) {
      state.context = c;
      // Crisis override only fires in the game category and only when no
      // manual track is locked in by the player.
      if (state.category !== "game" || state.manualTrackId) return;
      const hadEmergency = state.recentTrackIds[state.recentTrackIds.length - 1] === "crisis-pulse";
      const hasEmergency = c.eventKinds.some((e) => e === "fire" || e === "blackout" || e === "storm");
      if (hasEmergency && !hadEmergency && state.sequencer && mode === "music") {
        const crisis = TRACKS.find((t) => t.id === "crisis-pulse");
        if (crisis) void fadeAndSwap(crisis, 1.5);
      }
    },
    setCategory(c) {
      if (state.category === c) return;
      state.category = c;
      // If the current track doesn't fit the new category (and we're not in
      // manual mode), crossfade to a fresh pick from the new pool.
      const cur = state.currentTrack;
      if (cur && cur.category !== c && !state.manualTrackId && state.sequencer && mode === "music") {
        const next = pickTrack(state.context);
        void fadeAndSwap(next, 2.0);
      }
    },
    setManualTrack(id) {
      state.manualTrackId = id;
      state.onManualChange?.(id);
      if (!state.sequencer) return;
      if (id === null) {
        // Returned to auto — schedule next swap
        scheduleNextSwap();
        return;
      }
      const target = TRACKS.find((t) => t.id === id);
      if (!target) return;
      // Cancel any pending swap and crossfade to the chosen track now
      if (state.swapTimer) { clearTimeout(state.swapTimer); state.swapTimer = null; }
      if (state.currentTrack?.id === id) return;
      void fadeAndSwap(target, 1.5);
    },
    skip() { skipTrack(); },
    onTrackChange(cb) {
      state.onTrackChange = cb;
      cb(state.currentTrack?.title ?? null, state.currentTrack?.id ?? null);
    },
    onLoadingChange(cb) {
      state.onLoadingChange = cb;
      cb(!state.loadedSf && state.bootPromise !== null);
    },
    onManualChange(cb) {
      state.onManualChange = cb;
      cb(state.manualTrackId);
    },
    getCurrentTrackTitle() {
      return state.currentTrack?.title ?? null;
    },
    isStarted() {
      return !!state.ctx;
    },
    destroy() {
      if (state.swapTimer) clearTimeout(state.swapTimer);
      state.swapTimer = null;
      try { state.sequencer?.pause(); } catch { /* noop */ }
      try { state.synth?.stopAll(true); } catch { /* noop */ }
      try { state.ctx?.close(); } catch { /* noop */ }
      state.ctx = null;
      state.masterGain = null;
      state.synthGain = null;
      state.synth = null;
      state.sequencer = null;
      state.currentTrack = null;
      state.recentTrackIds = [];
      state.loadedSf = false;
      state.bootPromise = null;
    },
  };
}
