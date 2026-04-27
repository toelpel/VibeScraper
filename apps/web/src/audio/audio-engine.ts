/**
 * Procedural music engine for VibeScraper.
 *
 * No samples — everything is synthesized at runtime via WebAudio so the bundle
 * stays tiny. The engine plays composed, multi-section tracks from
 * `tracks.ts` and crossfades between them. Each track is a real piece with
 * intro / A / B / A' / outro sections; the engine just walks the section
 * timeline bar-by-bar.
 *
 * Adaptive selection is driven by a context object the game pushes via
 * `setContext()` — hour-of-day, weekend flag, vibe, stars, active event
 * kinds. The selection scorer combines hard rules (active fire/blackout/storm
 * → crisis-pulse) with soft mood/vibe/time-of-day affinities.
 *
 * No ambient layer, no SFX — this engine is music-only by design.
 */

import type { Vibe } from "@vibescraper/shared";
import {
  TRACKS,
  type Track,
  type TrackBusses,
  resolveBar,
  trackTotalBars,
  makeBarRng,
} from "./tracks.js";

type Mode = "music" | "off";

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
  schedulerHandle: ReturnType<typeof setInterval> | null;

  /** Per-track sub-bus so we can crossfade tracks independently. */
  trackGain: GainNode | null;
  trackDrumGain: GainNode | null;

  currentTrack: Track | null;
  trackStartedAt: number; // ctx.currentTime
  /** Bar index from the start of the track (0..totalBars-1). */
  trackBar: number;
  nextBarAt: number;
  totalBars: number;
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
  schedulerHandle: null,
  trackGain: null,
  trackDrumGain: null,
  currentTrack: null,
  trackStartedAt: 0,
  trackBar: 0,
  nextBarAt: 0,
  totalBars: 0,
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

  // Strong recency penalty so we cycle through the library.
  const idx = state.recentTrackIds.indexOf(track.id);
  if (idx === state.recentTrackIds.length - 1) score -= 5.0;
  else if (idx >= 0) score -= 1.5;

  score += Math.random() * 0.4;
  return score;
}

function pickTrack(ctx: AudioContextHints): Track {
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
  state.totalBars = trackTotalBars(track);
  state.trackStartedAt = ctx.currentTime + 0.05;
  state.nextBarAt = state.trackStartedAt;
  state.fading = false;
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
  const oldTg = state.trackGain;
  const oldDg = state.trackDrumGain;
  state.trackGain = null;
  state.trackDrumGain = null;
  setTimeout(() => {
    try { oldTg.disconnect(); } catch { /* noop */ }
    try { oldDg.disconnect(); } catch { /* noop */ }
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
    if (mode !== "off") {
      const next = pickTrack(state.context);
      startTrack(next);
    }
    return;
  }

  const lookaheadEnd = ctx.currentTime + 0.4;
  const secPerBeat = 60 / track.bpm;
  const secPerBar = secPerBeat * 4;
  const trackEndsAt = state.trackStartedAt + state.totalBars * secPerBar;
  const fadeBeginsAt = trackEndsAt - CROSSFADE_SEC;

  while (state.nextBarAt < lookaheadEnd) {
    if (state.trackBar >= state.totalBars) {
      transitionToNextTrack();
      return;
    }
    const resolved = resolveBar(track, state.trackBar);
    if (!resolved) {
      transitionToNextTrack();
      return;
    }
    const { section, barInSection } = resolved;
    const chordIndex = barInSection % section.progression.length;
    const chord = section.progression[chordIndex]!;
    const busses: TrackBusses = { music: tg, drum: dg };
    section.render({
      ctx,
      busses,
      startAt: state.nextBarAt,
      secPerBar,
      secPerBeat,
      bar: barInSection,
      totalBars: section.bars,
      section: section.name,
      chord,
      chordIndex,
      rand: makeBarRng(track.id, section.name, barInSection),
    });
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
// Public API
// ---------------------------------------------------------------------------
export interface AudioEngineHandle {
  setMode: (m: Mode) => void;
  setVolume: (v: number) => void;
  setContext: (ctx: AudioContextHints) => void;
  skip: () => void;
  onTrackChange: (cb: (title: string | null) => void) => void;
  getCurrentTrackTitle: () => string | null;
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

  state.schedulerHandle = setInterval(schedulerTick, 180);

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
      cb(state.currentTrack?.title ?? null);
    },
    getCurrentTrackTitle() {
      return state.currentTrack?.title ?? null;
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
      state.trackGain = null;
      state.trackDrumGain = null;
      state.currentTrack = null;
      state.recentTrackIds = [];
    },
  };
}
