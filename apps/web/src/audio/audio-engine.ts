/**
 * Procedural music engine for VibeScraper.
 *
 * No samples — everything is synthesized at runtime via WebAudio so the bundle
 * stays tiny. The engine selects from a library of ~16 procedurally-defined
 * tracks (`tracks.ts`), each ~2–3 minutes long, and crossfades between them.
 *
 * Adaptive selection is driven by a context object that the game pushes via
 * `setContext()` — hour-of-day, weekend flag, vibe, stars, active event kinds.
 * The selection scorer combines hard rules (active fire → crisis-pulse) with
 * soft mood/vibe/time-of-day affinities.
 *
 * Layers:
 *   • Music — current track's arranged voices (pad/lead/bass/keys/drums)
 *   • Ambience — low-passed brown-noise city hum + occasional honk
 *   • SFX — short non-pitched feedback for place / fire-alarm / celebrate / click
 *
 * Each layer has its own GainNode so the player can crossfade between
 * "music" and "ambience only" via the existing toggle.
 */

import type { Vibe } from "@vibescraper/shared";
import { TRACKS, type Track, type TrackBusses } from "./tracks.js";

type Mode = "music" | "ambient" | "off";

export interface AudioContextHints {
  hour: number; // 0..23
  isWeekend: boolean;
  vibe: Vibe;
  stars: number; // 1..5
  eventKinds: string[]; // e.g. ["fire"]
}

interface EngineState {
  ctx: AudioContext | null;
  masterGain: GainNode | null;
  musicGain: GainNode | null;
  ambientGain: GainNode | null;
  schedulerHandle: ReturnType<typeof setInterval> | null;

  // Per-track sub-bus so we can crossfade tracks independently.
  trackGain: GainNode | null;
  trackDrumGain: GainNode | null;

  currentTrack: Track | null;
  trackStartedAt: number; // ctx.currentTime
  trackBar: number;
  nextBarAt: number;
  /** Track ids played in the most recent past — used for recency penalty. */
  recentTrackIds: string[];
  /** True while a crossfade is in flight. */
  fading: boolean;

  /** Game-driven context for adaptive selection. */
  context: AudioContextHints;

  /** Listener for "now playing changed" — UI uses this. */
  onTrackChange: ((title: string | null) => void) | null;
}

const state: EngineState = {
  ctx: null,
  masterGain: null,
  musicGain: null,
  ambientGain: null,
  schedulerHandle: null,
  trackGain: null,
  trackDrumGain: null,
  currentTrack: null,
  trackStartedAt: 0,
  trackBar: 0,
  nextBarAt: 0,
  recentTrackIds: [],
  fading: false,
  context: {
    hour: 12,
    isWeekend: false,
    vibe: "neutral",
    stars: 1,
    eventKinds: [],
  },
  onTrackChange: null,
};

let mode: Mode = "music";
let volume = 0.5;

const CROSSFADE_SEC = 4.0;

// ---------------------------------------------------------------------------
// Adaptive track selection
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

/** Score each candidate track for the current context. Higher = better fit. */
function scoreTrack(track: Track, ctx: AudioContextHints): number {
  let score = 1.0;

  // Time of day
  const tod = timeOfDayBucket(ctx.hour);
  const moodTimeMap: Record<string, string[]> = {
    morning: ["morning", "ambient", "minimal", "pastoral"],
    day: ["day", "rush", "minimal", "weekend", "pastoral", "ambient"],
    evening: ["evening", "lounge", "jazz", "synthwave"],
    night: ["night", "ambient", "synthwave", "lounge", "minimal"],
  };
  if (moodTimeMap[tod]?.includes(track.mood)) score += 1.5;
  if (track.tags?.includes(tod)) score += 1.0;

  // Weekend bias
  if (ctx.isWeekend) {
    if (track.mood === "weekend" || track.tags?.includes("weekend")) score += 1.6;
    if (track.mood === "rush") score -= 0.8; // less rush on weekends
  } else {
    if (track.tags?.includes("weekday")) score += 0.4;
    if (track.mood === "weekend") score -= 0.6;
  }

  // Vibe
  const vibeTag = VIBE_TAGS[ctx.vibe];
  if (vibeTag && track.tags?.includes(vibeTag)) score += 1.2;

  // Stars 5 → bias cathedral-glow occasionally
  if (ctx.stars >= 5 && track.tags?.includes("stars:5")) score += 0.7;

  // Recency penalty — strongly avoid the last 1-2 tracks.
  const idx = state.recentTrackIds.indexOf(track.id);
  if (idx === state.recentTrackIds.length - 1) score -= 5.0; // very last
  else if (idx >= 0) score -= 1.5;

  // Slight exploration randomness
  score += Math.random() * 0.4;
  return score;
}

function pickTrack(ctx: AudioContextHints): Track {
  // Hard rule: any active emergency event picks crisis-pulse.
  for (const ev of ctx.eventKinds) {
    if (ev === "fire" || ev === "blackout" || ev === "storm") {
      const crisis = TRACKS.find((t) => t.id === "crisis-pulse");
      if (crisis) return crisis;
    }
  }
  let best = TRACKS[0]!;
  let bestScore = -Infinity;
  for (const t of TRACKS) {
    if (t.id === "crisis-pulse") continue; // never pick during normal play
    const s = scoreTrack(t, ctx);
    if (s > bestScore) {
      best = t;
      bestScore = s;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Track lifecycle — start, fadeout, crossfade
// ---------------------------------------------------------------------------
function startTrack(track: Track): void {
  const ctx = state.ctx;
  const musicGain = state.musicGain;
  if (!ctx || !musicGain) return;

  // The previous trackGain (if any) keeps playing through its scheduled
  // notes — we just stop scheduling new ones for it. Its envelope will
  // be faded out by the caller.

  const tg = ctx.createGain();
  tg.gain.setValueAtTime(0.0001, ctx.currentTime);
  tg.gain.linearRampToValueAtTime(1, ctx.currentTime + CROSSFADE_SEC);
  tg.connect(musicGain);
  state.trackGain = tg;

  const dg = ctx.createGain();
  dg.gain.setValueAtTime(0.0001, ctx.currentTime);
  dg.gain.linearRampToValueAtTime(1, ctx.currentTime + CROSSFADE_SEC);
  dg.connect(musicGain);
  state.trackDrumGain = dg;

  state.currentTrack = track;
  state.trackBar = 0;
  state.trackStartedAt = ctx.currentTime + 0.05;
  state.nextBarAt = state.trackStartedAt;
  state.recentTrackIds.push(track.id);
  if (state.recentTrackIds.length > 4) state.recentTrackIds.shift();
  state.onTrackChange?.(track.title);
}

function fadeOutCurrentTrack(durSec = CROSSFADE_SEC): void {
  const ctx = state.ctx;
  if (!ctx || !state.trackGain || !state.trackDrumGain) return;
  const now = ctx.currentTime;
  state.trackGain.gain.cancelScheduledValues(now);
  state.trackGain.gain.setValueAtTime(state.trackGain.gain.value, now);
  state.trackGain.gain.linearRampToValueAtTime(0.0001, now + durSec);
  state.trackDrumGain.gain.cancelScheduledValues(now);
  state.trackDrumGain.gain.setValueAtTime(state.trackDrumGain.gain.value, now);
  state.trackDrumGain.gain.linearRampToValueAtTime(0.0001, now + durSec);
  // Disconnect after the fade so they're GC'd.
  const oldTg = state.trackGain;
  const oldDg = state.trackDrumGain;
  state.trackGain = null;
  state.trackDrumGain = null;
  setTimeout(() => {
    try {
      oldTg.disconnect();
    } catch {
      /* noop */
    }
    try {
      oldDg.disconnect();
    } catch {
      /* noop */
    }
  }, (durSec + 0.5) * 1000);
}

function transitionToNextTrack(): void {
  const ctx = state.ctx;
  if (!ctx) return;
  fadeOutCurrentTrack(CROSSFADE_SEC);
  const next = pickTrack(state.context);
  startTrack(next);
}

/** Public skip — fade current quickly and start a new one. */
function skipTrack(): void {
  if (!state.ctx) return;
  fadeOutCurrentTrack(1.2);
  const next = pickTrack(state.context);
  startTrack(next);
}

// ---------------------------------------------------------------------------
// Scheduler — runs every ~180ms, schedules events 400ms ahead
// ---------------------------------------------------------------------------
function schedulerTick(): void {
  const ctx = state.ctx;
  if (!ctx) return;
  const tg = state.trackGain;
  const dg = state.trackDrumGain;
  const track = state.currentTrack;
  if (!tg || !dg || !track) {
    // Boot first track if needed
    if (mode !== "off") {
      const next = pickTrack(state.context);
      startTrack(next);
    }
    return;
  }

  const lookaheadEnd = ctx.currentTime + 0.4;
  const secPerBeat = 60 / track.bpm;
  const secPerBar = secPerBeat * 4;
  const trackEndsAt = state.trackStartedAt + track.durationSec;
  const fadeBeginsAt = trackEndsAt - CROSSFADE_SEC;

  // Schedule upcoming bars within lookahead.
  while (state.nextBarAt < lookaheadEnd) {
    if (state.nextBarAt >= trackEndsAt) {
      transitionToNextTrack();
      // After transition, loop continues with new track context next iter.
      return;
    }
    const busses: TrackBusses = { music: tg, drum: dg };
    track.arrangeBar(ctx, busses, state.nextBarAt, state.trackBar, secPerBar);
    state.nextBarAt += secPerBar;
    state.trackBar += 1;
  }

  // If we're near the end and haven't already begun fading, start now.
  if (
    !state.fading &&
    ctx.currentTime >= fadeBeginsAt &&
    ctx.currentTime < trackEndsAt
  ) {
    state.fading = true;
    // Begin a slight crossfade on the existing track gain — but we don't
    // start the next track yet; the bar-loop will trigger that when the
    // budget elapses.
    const remaining = trackEndsAt - ctx.currentTime;
    tg.gain.cancelScheduledValues(ctx.currentTime);
    tg.gain.setValueAtTime(tg.gain.value, ctx.currentTime);
    tg.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + remaining);
    dg.gain.cancelScheduledValues(ctx.currentTime);
    dg.gain.setValueAtTime(dg.gain.value, ctx.currentTime);
    dg.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + remaining);
  }
  if (ctx.currentTime >= trackEndsAt) {
    state.fading = false;
  }
}

// ---------------------------------------------------------------------------
// Ambient layer (kept from original implementation)
// ---------------------------------------------------------------------------
function startAmbience(ctx: AudioContext, out: AudioNode): void {
  const bufferSize = 4096;
  // ScriptProcessorNode is deprecated but still works; AudioWorklet would be
  // tidier but adds module-loading complexity for negligible benefit here.
  const node = ctx.createScriptProcessor(bufferSize, 1, 1);
  let lastOut = 0;
  node.onaudioprocess = (e) => {
    const output = e.outputBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.02 * white) / 1.02;
      output[i] = lastOut * 3.5;
    }
  };
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 240;
  filter.Q.value = 0.7;
  node.connect(filter).connect(out);
  // Keep a reference on the context so it isn't GC'd.
  (ctx as unknown as { _stvAmbient?: AudioNode })._stvAmbient = node;
}

function scheduleHonk(ctx: AudioContext, out: AudioNode, at: number): void {
  const osc = ctx.createOscillator();
  osc.type = "square";
  osc.frequency.setValueAtTime(440 + Math.random() * 120, at);
  osc.frequency.linearRampToValueAtTime(220, at + 0.3);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(0.012, at + 0.05);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.4);
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 900;
  osc.connect(filter).connect(gain).connect(out);
  osc.start(at);
  osc.stop(at + 0.5);
}

let lastHonkAt = 0;
function maybeHonk(): void {
  const ctx = state.ctx;
  if (!ctx || !state.ambientGain) return;
  if (ctx.currentTime - lastHonkAt < 8 + Math.random() * 12) return;
  lastHonkAt = ctx.currentTime;
  scheduleHonk(ctx, state.ambientGain, ctx.currentTime + 0.2);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------
export interface AudioEngineHandle {
  setMode: (m: Mode) => void;
  setVolume: (v: number) => void;
  setContext: (ctx: AudioContextHints) => void;
  skip: () => void;
  onTrackChange: (cb: (title: string | null) => void) => void;
  getCurrentTrackTitle: () => string | null;
  /** Short SFX hooks — non-pitched feedback for events. */
  playUiClick: () => void;
  playPlace: () => void;
  playFireAlarm: () => void;
  playCelebrate: () => void;
  isStarted: () => boolean;
  destroy: () => void;
}

export function startAudio(): AudioEngineHandle {
  if (state.ctx) {
    return makeHandle();
  }
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
  const ctx = new Ctx();
  state.ctx = ctx;

  const masterGain = ctx.createGain();
  masterGain.gain.value = volume;
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -16;
  compressor.knee.value = 18;
  compressor.ratio.value = 4;
  masterGain.connect(compressor).connect(ctx.destination);
  state.masterGain = masterGain;

  const musicGain = ctx.createGain();
  musicGain.gain.value = mode === "music" ? 1 : 0;
  musicGain.connect(masterGain);
  state.musicGain = musicGain;

  const ambientGain = ctx.createGain();
  ambientGain.gain.value = mode === "off" ? 0 : 0.55;
  ambientGain.connect(masterGain);
  state.ambientGain = ambientGain;

  startAmbience(ctx, ambientGain);

  // Start first track (scheduler tick will create per-track gains).
  state.schedulerHandle = setInterval(() => {
    schedulerTick();
    if (Math.random() < 0.05) maybeHonk();
  }, 180);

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
      fadeGain(state.musicGain, m === "music" ? 1 : 0);
      fadeGain(state.ambientGain, m === "off" ? 0 : 0.55);
    },
    setVolume(v) {
      volume = Math.max(0, Math.min(1, v));
      fadeGain(state.masterGain, volume, 0.2);
    },
    setContext(c) {
      state.context = c;
    },
    skip() {
      skipTrack();
    },
    onTrackChange(cb) {
      state.onTrackChange = cb;
      // Fire current title immediately so consumers init.
      cb(state.currentTrack?.title ?? null);
    },
    getCurrentTrackTitle() {
      return state.currentTrack?.title ?? null;
    },
    playUiClick() {
      const ctx = state.ctx;
      const out = state.masterGain;
      if (!ctx || !out) return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = "square";
      osc.frequency.setValueAtTime(880, t);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.04, t + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
      osc.connect(gain).connect(out);
      osc.start(t);
      osc.stop(t + 0.08);
    },
    playPlace() {
      const ctx = state.ctx;
      const out = state.masterGain;
      if (!ctx || !out) return;
      const t = ctx.currentTime;
      for (const f of [261.63, 329.63, 392]) {
        const osc = ctx.createOscillator();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(f, t);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0, t);
        gain.gain.linearRampToValueAtTime(0.05, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
        osc.connect(gain).connect(out);
        osc.start(t);
        osc.stop(t + 0.5);
      }
    },
    playFireAlarm() {
      const ctx = state.ctx;
      const out = state.masterGain;
      if (!ctx || !out) return;
      const t = ctx.currentTime;
      for (let i = 0; i < 3; i++) {
        const offset = i * 0.45;
        for (const [freq, slot] of [
          [880, 0],
          [660, 0.18],
        ] as const) {
          const osc = ctx.createOscillator();
          osc.type = "square";
          osc.frequency.setValueAtTime(freq, t + offset + slot);
          const gain = ctx.createGain();
          gain.gain.setValueAtTime(0, t + offset + slot);
          gain.gain.linearRampToValueAtTime(0.06, t + offset + slot + 0.01);
          gain.gain.linearRampToValueAtTime(0, t + offset + slot + 0.16);
          osc.connect(gain).connect(out);
          osc.start(t + offset + slot);
          osc.stop(t + offset + slot + 0.18);
        }
      }
    },
    playCelebrate() {
      const ctx = state.ctx;
      const out = state.masterGain;
      if (!ctx || !out) return;
      const t = ctx.currentTime;
      const notes = [261.63, 329.63, 392, 523.25];
      notes.forEach((f, i) => {
        const at = t + i * 0.08;
        const osc = ctx.createOscillator();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(f, at);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(0.07, at + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
        osc.connect(gain).connect(out);
        osc.start(at);
        osc.stop(at + 0.35);
      });
    },
    isStarted() {
      return !!state.ctx;
    },
    destroy() {
      if (state.schedulerHandle) clearInterval(state.schedulerHandle);
      state.schedulerHandle = null;
      if (state.ctx) state.ctx.close();
      state.ctx = null;
      state.masterGain = null;
      state.musicGain = null;
      state.ambientGain = null;
      state.trackGain = null;
      state.trackDrumGain = null;
      state.currentTrack = null;
      state.recentTrackIds = [];
    },
  };
}
