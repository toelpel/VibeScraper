/**
 * Track library for the procedural music engine.
 *
 * Each track is a *composed piece* in sections (intro → A → B → A' → outro)
 * rather than a single bar that loops. The engine plays sections in order,
 * advancing one bar at a time, then crossfades to a different track.
 *
 * Why sections matter: a 4-bar `arrangeBar` that loops for 2 minutes feels
 * mechanical no matter how many bell sparkles you sprinkle on top. Real
 * pieces breathe — drums drop out for a B-section, a melody enters in the
 * second pass through the chord progression, the lead motif from the intro
 * comes back transformed at the end. That's what these tracks do.
 *
 * Inspirations: OpenTTD's pastoral/lounge palette, TVTower's ambient sim
 * cues, the original SimTower's New-Age piano arpeggios. We aim for
 * *short pieces* (~2 min), each with a distinct identity.
 */

import {
  mtof,
  playPad,
  playOrgan,
  playLead,
  playBell,
  playRhodes,
  playPluck,
  playMarimba,
  playFlute,
  playBass,
  playUpright,
  playKick,
  playSnare,
  playHat,
  playRimshot,
  playClap,
  playMallet,
} from "./voices.js";

export type TrackMood =
  | "morning"
  | "day"
  | "evening"
  | "night"
  | "rush"
  | "celebrate"
  | "tense"
  | "cathedral"
  | "minimal"
  | "jazz"
  | "synthwave"
  | "pastoral"
  | "ambient"
  | "lounge"
  | "weekend";

export interface TrackBusses {
  /** Pads, leads, bass — the "music" layer the user hears as music. */
  music: AudioNode;
  /** Drums + percussive accents. Routed through music gain too. */
  drum: AudioNode;
}

export interface SectionContext {
  ctx: AudioContext;
  busses: TrackBusses;
  /** Wall-clock seconds at the start of this bar. */
  startAt: number;
  secPerBar: number;
  secPerBeat: number;
  /** Bar index within the current section (0..section.bars-1). */
  bar: number;
  /** Total bars in this section. */
  totalBars: number;
  /** Section name (intro / A / B / A' / outro). */
  section: string;
  /** Current chord — MIDI notes (root + voicing). */
  chord: number[];
  /** Index in the section's progression. */
  chordIndex: number;
  /** Deterministic per-bar RNG, seeded from track id + section + bar. */
  rand: () => number;
}

export type SectionRender = (sec: SectionContext) => void;

export interface SongSection {
  name: string;
  bars: number;
  /** Chord progression (MIDI). Repeats if shorter than `bars`. */
  progression: number[][];
  render: SectionRender;
}

export interface Track {
  id: string;
  title: string;
  mood: TrackMood;
  bpm: number;
  tags?: string[];
  blurb?: string;
  sections: SongSection[];
}

// ---------------------------------------------------------------------------
// Bar / phrase helpers
// ---------------------------------------------------------------------------

/** Total bars across all sections. Used by the engine for end-of-track timing. */
export function trackTotalBars(track: Track): number {
  let n = 0;
  for (const s of track.sections) n += s.bars;
  return n;
}

/** Map a global bar index to a section + bar-within-section. */
export function resolveBar(
  track: Track,
  bar: number,
): { section: SongSection; barInSection: number } | null {
  let cursor = 0;
  for (const s of track.sections) {
    if (bar < cursor + s.bars) return { section: s, barInSection: bar - cursor };
    cursor += s.bars;
  }
  return null;
}

/** Deterministic xorshift-ish RNG seeded from a 32-bit integer. */
function rng(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hash a string to a 32-bit int (FNV-1a-ish). For deterministic seeding. */
function hashStr(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h | 0;
}

type VoiceFn = (
  ctx: AudioContext,
  out: AudioNode,
  startAt: number,
  freq: number,
  durSec: number,
  opts?: { level?: number; pan?: number; brightness?: number; vibrato?: number; punchy?: boolean },
) => void;

/**
 * Schedule a melodic phrase. Each note is `[midi | null, beats]` — `null`
 * is a rest. Notes overlap their slot by ~95% so legato voices breathe a
 * touch between pitches.
 */
function playPhrase(
  ctx: AudioContext,
  out: AudioNode,
  voice: VoiceFn,
  startAt: number,
  phrase: ReadonlyArray<readonly [number | null, number]>,
  secPerBeat: number,
  voiceOpts: { level?: number; pan?: number; vibrato?: number } = {},
): void {
  let cursor = startAt;
  for (const [m, beats] of phrase) {
    const dur = beats * secPerBeat;
    if (m !== null) {
      voice(ctx, out, cursor, mtof(m), Math.max(0.08, dur * 0.95), voiceOpts);
    }
    cursor += dur;
  }
}

/** Sustain a chord as a pad voicing for one bar. */
function padChord(
  ctx: AudioContext,
  out: AudioNode,
  startAt: number,
  chord: number[],
  secPerBar: number,
  opts: { level?: number; brightness?: number } = {},
): void {
  for (const m of chord) {
    playPad(ctx, out, startAt, mtof(m), secPerBar, {
      level: opts.level ?? 0.034,
      brightness: opts.brightness ?? 1.0,
    });
  }
}

/** Rhodes block-chord comp on the given beats. */
function rhodesComp(
  ctx: AudioContext,
  out: AudioNode,
  startAt: number,
  chord: number[],
  beats: number[],
  secPerBeat: number,
  opts: { level?: number; durBeats?: number } = {},
): void {
  const lvl = opts.level ?? 0.045;
  const durBeats = opts.durBeats ?? 1.4;
  for (const b of beats) {
    for (const m of chord) {
      playRhodes(ctx, out, startAt + b * secPerBeat, mtof(m), durBeats * secPerBeat, { level: lvl });
    }
  }
}

/** Walking upright bass — root, then 3 chord-tone steps per bar. */
function walkingBass(
  ctx: AudioContext,
  out: AudioNode,
  startAt: number,
  chord: number[],
  secPerBeat: number,
  rand: () => number,
  opts: { level?: number; oct?: number } = {},
): void {
  const lvl = opts.level ?? 0.13;
  const oct = opts.oct ?? -12;
  const root = chord[0]! + oct;
  // Pool: root, third, fifth, seventh, plus passing tones
  const pool = [root, root + 7, root + 12, root + 4, root + 5, root + 9];
  const notes = [
    root,
    pool[1 + Math.floor(rand() * 4)]!,
    pool[1 + Math.floor(rand() * 4)]!,
    pool[1 + Math.floor(rand() * 4)]!,
  ];
  for (let i = 0; i < 4; i++) {
    playUpright(ctx, out, startAt + i * secPerBeat, mtof(notes[i]!), secPerBeat * 0.95, {
      level: lvl,
    });
  }
}

/** 4-on-the-floor kick + accented snare. */
function fourOnFloor(
  ctx: AudioContext,
  out: AudioNode,
  startAt: number,
  secPerBeat: number,
  opts: { kick?: number; snare?: number; hat?: number; openHatBeat?: number } = {},
): void {
  const kick = opts.kick ?? 0.3;
  const snare = opts.snare ?? 0.16;
  const hat = opts.hat ?? 0.04;
  for (let i = 0; i < 4; i++) {
    playKick(ctx, out, startAt + i * secPerBeat, { level: kick });
  }
  playSnare(ctx, out, startAt + secPerBeat, { level: snare });
  playSnare(ctx, out, startAt + secPerBeat * 3, { level: snare });
  for (let i = 0; i < 8; i++) {
    const open = opts.openHatBeat !== undefined && Math.abs(i * 0.5 - opts.openHatBeat) < 0.001;
    playHat(ctx, out, startAt + i * secPerBeat * 0.5 + secPerBeat * 0.25, {
      level: open ? hat * 1.6 : hat,
      open,
    });
  }
}

/** Brushed jazz kit — soft kick on 1, brushed snare on 2/4, ride hats. */
function brushedKit(
  ctx: AudioContext,
  out: AudioNode,
  startAt: number,
  secPerBeat: number,
  opts: { kick?: number; snare?: number; hat?: number } = {},
): void {
  const kickL = opts.kick ?? 0.15;
  const snareL = opts.snare ?? 0.05;
  const hatL = opts.hat ?? 0.035;
  playKick(ctx, out, startAt, { soft: true, level: kickL });
  playSnare(ctx, out, startAt + secPerBeat, { brushed: true, level: snareL });
  playSnare(ctx, out, startAt + secPerBeat * 3, { brushed: true, level: snareL });
  // Ride pattern — light "ding ding-da ding" (1 1.66 2 3 3.66)
  for (const t of [0.66, 1.66, 2.66, 3.66]) {
    playHat(ctx, out, startAt + t * secPerBeat, { level: hatL });
  }
}

// ---------------------------------------------------------------------------
// 1. Lobby Sunrise — bright, optimistic morning piece
// ---------------------------------------------------------------------------
const LOBBY_SUNRISE: Track = (() => {
  const id = "lobby-sunrise";
  // Cmaj7 — Fmaj7 — Am7 — G7sus4
  const A_PROG = [
    [60, 64, 67, 71], [65, 69, 72, 76], [57, 60, 64, 67], [55, 60, 62, 65],
  ];
  // Em7 — Am7 — Dm7 — G7  (relative-minor turnaround)
  const B_PROG = [
    [52, 55, 59, 62], [57, 60, 64, 67], [50, 53, 57, 60], [55, 59, 62, 65],
  ];
  // Composed melody for A — phrases relative to absolute MIDI, fitting each chord.
  const A_MELODY: ReadonlyArray<ReadonlyArray<readonly [number | null, number]>> = [
    [[76, 1], [79, 1], [76, 1], [72, 1]],          // E G E C over Cmaj7
    [[77, 1], [81, 1], [77, 1.5], [72, 0.5]],      // F A F C over Fmaj7
    [[76, 1], [72, 0.5], [69, 0.5], [76, 1], [72, 1]], // E C A E C over Am7
    [[74, 1], [72, 1], [74, 2]],                   // D C D — turnaround
  ];
  return {
    id,
    title: "Lobby Sunrise",
    mood: "morning",
    bpm: 84,
    tags: ["morning", "weekday", "bright"],
    blurb: "Erstes Licht, warme Foyerlampen, der Tag beginnt sanft.",
    sections: [
      {
        name: "intro",
        bars: 4,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.04, brightness: 1.2 });
          playBass(ctx, b.music, t, mtof(c[0]! - 24), secPerBar * 0.95, { level: 0.1 });
          // Gentle bell on bar 0 + 2
          if (bar % 2 === 0) {
            playBell(ctx, b.music, t + secPerBeat * 0.5, mtof(c[2]! + 12), 2.4, { level: 0.05 });
          }
        },
      },
      {
        name: "A",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, chordIndex }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.04, brightness: 1.2 });
          playBass(ctx, b.music, t, mtof(c[0]! - 24), secPerBar * 0.95, { level: 0.13 });
          // Brushed pulse
          playSnare(ctx, b.drum, t + secPerBeat, { brushed: true, level: 0.05 });
          playSnare(ctx, b.drum, t + secPerBeat * 3, { brushed: true, level: 0.05 });
          playHat(ctx, b.drum, t + secPerBeat * 0.5, { level: 0.025 });
          playHat(ctx, b.drum, t + secPerBeat * 2.5, { level: 0.025 });
          // Composed bell melody every bar
          const phrase = A_MELODY[chordIndex]!;
          playPhrase(ctx, b.music, playBell, t, phrase, secPerBeat, {
            level: 0.05, pan: bar % 2 === 0 ? -0.3 : 0.3,
          });
        },
      },
      {
        name: "B",
        bars: 4,
        progression: B_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.038, brightness: 1.0 });
          playBass(ctx, b.music, t, mtof(c[0]! - 12), secPerBar * 0.95, { level: 0.12 });
          // Flute melody — descending phrases on each chord
          const root = c[0]!;
          const phrase: Array<[number | null, number]> = [
            [root + 19, 1.5], [root + 17, 0.5], [root + 14, 1], [root + 12, 1],
          ];
          playPhrase(ctx, b.music, playFlute, t + secPerBeat * 0.25, phrase, secPerBeat, { level: 0.06 });
          // Quiet brushed kit
          playSnare(ctx, b.drum, t + secPerBeat * 2, { brushed: true, level: 0.04 });
          if (bar === 3) playRimshot(ctx, b.drum, t + secPerBeat * 3.5, { level: 0.06 });
        },
      },
      {
        name: "A'",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, chordIndex, rand }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.044, brightness: 1.25 });
          playBass(ctx, b.music, t, mtof(c[0]! - 24), secPerBar * 0.95, { level: 0.14 });
          playSnare(ctx, b.drum, t + secPerBeat, { brushed: true, level: 0.06 });
          playSnare(ctx, b.drum, t + secPerBeat * 3, { brushed: true, level: 0.06 });
          for (let i = 0; i < 4; i++) {
            playHat(ctx, b.drum, t + i * secPerBeat + secPerBeat * 0.5, { level: 0.03 });
          }
          // Bell melody an octave higher in the reprise
          const phrase = A_MELODY[chordIndex]!;
          const lifted = phrase.map(([m, b2]) => [m === null ? null : m + 12, b2] as const);
          playPhrase(ctx, b.music, playBell, t, lifted, secPerBeat, { level: 0.04, pan: bar % 2 === 0 ? 0.3 : -0.3 });
          // Counter-melody on flute, sparse
          if (bar % 2 === 1) {
            const r = rand();
            const m = c[1 + Math.floor(r * 3)]! + 12;
            playFlute(ctx, b.music, t + secPerBeat * 1.5, mtof(m), secPerBeat * 1.6, { level: 0.05 });
          }
        },
      },
      {
        name: "outro",
        bars: 4,
        progression: [A_PROG[0]!, A_PROG[1]!, [55, 60, 64, 67], [60, 64, 67, 72]],
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.042, brightness: 1.1 });
          playBass(ctx, b.music, t, mtof(c[0]! - 24), secPerBar * 0.95, { level: 0.11 });
          if (bar === 3) {
            // Final bell tag: high C
            playBell(ctx, b.music, t, mtof(84), 4.0, { level: 0.06 });
            playBell(ctx, b.music, t + secPerBeat * 1.5, mtof(79), 3.0, { level: 0.05, pan: 0.4 });
          }
        },
      },
    ],
  };
})();

// ---------------------------------------------------------------------------
// 2. Boulevard Brunch — bossa-tinged weekend lounge
// ---------------------------------------------------------------------------
const BOULEVARD_BRUNCH: Track = (() => {
  // Dm7 — G7 — Cmaj7 — A7  (ii-V-I-VI in C)
  const A_PROG = [
    [62, 65, 69, 72], [55, 59, 62, 65], [60, 64, 67, 71], [57, 61, 64, 67],
  ];
  // Em7 — A7 — Dmaj7 — G7  (modulation up a step then back)
  const B_PROG = [
    [52, 55, 59, 62], [57, 61, 64, 67], [50, 54, 57, 61], [55, 59, 62, 65],
  ];
  // Rhodes melody for A — singable, descending answers
  const A_MEL: ReadonlyArray<ReadonlyArray<readonly [number | null, number]>> = [
    [[81, 0.5], [83, 0.5], [81, 1], [77, 1], [74, 1]],     // A B A F D over Dm7
    [[null, 0.5], [83, 0.5], [79, 0.5], [77, 0.5], [74, 1], [71, 1]], // - B G F D B over G7
    [[72, 1], [76, 1], [79, 1], [76, 1]],                  // C E G E over Cmaj7
    [[73, 0.5], [76, 0.5], [73, 1], [69, 2]],              // C# E C# A over A7 — sets up Dm
  ];
  return {
    id: "boulevard-brunch",
    title: "Boulevard Brunch",
    mood: "weekend",
    bpm: 96,
    tags: ["weekend", "day", "lounge"],
    blurb: "Spätes Frühstück mit Rhodes-Akkorden und Brushed-Becken.",
    sections: [
      {
        name: "intro",
        bars: 4,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBeat, secPerBar, bar }) => {
          // Just upright bass + brushed kit, like a band warming up
          walkingBass(ctx, b.music, t, c, secPerBeat, rng(hashStr("bb-intro") + bar), { level: 0.13 });
          if (bar >= 2) {
            playHat(ctx, b.drum, t + secPerBeat * 0.5, { level: 0.04 });
            playHat(ctx, b.drum, t + secPerBeat * 1.5, { level: 0.04 });
            playHat(ctx, b.drum, t + secPerBeat * 2.5, { level: 0.04 });
            playHat(ctx, b.drum, t + secPerBeat * 3.5, { level: 0.04 });
            playSnare(ctx, b.drum, t + secPerBeat, { brushed: true, level: 0.04 });
            playSnare(ctx, b.drum, t + secPerBeat * 3, { brushed: true, level: 0.04 });
          }
          if (bar === 3) {
            // Pickup chord into A
            for (const m of c) playRhodes(ctx, b.music, t + secPerBeat * 3.5, mtof(m), secPerBeat * 0.6, { level: 0.04 });
          }
          // Light pad bed
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.024, brightness: 0.95 });
        },
      },
      {
        name: "A",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBeat, secPerBar, bar, chordIndex, rand }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.03, brightness: 0.95 });
          rhodesComp(ctx, b.music, t, c, [0, 2.5], secPerBeat, { level: 0.05 });
          walkingBass(ctx, b.music, t, c, secPerBeat, rand, { level: 0.13 });
          // Bossa kit
          for (const tt of [0.5, 1.5, 2.5, 3.5]) {
            playHat(ctx, b.drum, t + tt * secPerBeat, { level: 0.04 });
          }
          playSnare(ctx, b.drum, t + secPerBeat, { brushed: true, level: 0.05 });
          playSnare(ctx, b.drum, t + secPerBeat * 3, { brushed: true, level: 0.05 });
          playKick(ctx, b.drum, t, { soft: true, level: 0.16 });
          playKick(ctx, b.drum, t + secPerBeat * 2.5, { soft: true, level: 0.12 });
          // Rhodes melody enters in second half (bar 4-7)
          if (bar >= 4) {
            const phrase = A_MEL[chordIndex]!;
            playPhrase(ctx, b.music, playRhodes, t + secPerBeat * 0.5, phrase, secPerBeat, { level: 0.055 });
          }
        },
      },
      {
        name: "B",
        bars: 8,
        progression: B_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBeat, secPerBar, bar, chordIndex, rand }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.032, brightness: 1.0 });
          rhodesComp(ctx, b.music, t, c, [0, 2.5], secPerBeat, { level: 0.045 });
          walkingBass(ctx, b.music, t, c, secPerBeat, rand, { level: 0.13 });
          // Quieter bossa, bridge feel
          for (const tt of [0.5, 1.5, 2.5, 3.5]) {
            playHat(ctx, b.drum, t + tt * secPerBeat, { level: 0.035 });
          }
          playSnare(ctx, b.drum, t + secPerBeat * 1.5, { brushed: true, level: 0.04 });
          playSnare(ctx, b.drum, t + secPerBeat * 3.5, { brushed: true, level: 0.04 });
          // Flute melody arc across the B section (8 bars)
          const root = c[0]!;
          const phrases: Array<Array<[number | null, number]>> = [
            [[root + 12, 1.5], [root + 14, 0.5], [root + 16, 1], [root + 14, 1]],
            [[root + 16, 0.5], [root + 14, 0.5], [root + 12, 1], [null, 2]],
            [[root + 17, 1], [root + 16, 1], [root + 14, 0.5], [root + 12, 1.5]],
            [[root + 14, 0.5], [root + 12, 0.5], [root + 11, 1], [null, 2]],
          ];
          const phrase = phrases[chordIndex]!;
          if (bar % 2 === 0) {
            playPhrase(ctx, b.music, playFlute, t + secPerBeat * 0.5, phrase, secPerBeat, { level: 0.06 });
          }
        },
      },
      {
        name: "A'",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBeat, secPerBar, bar, chordIndex, rand }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.032, brightness: 1.0 });
          rhodesComp(ctx, b.music, t, c, [0, 1.5, 2.5], secPerBeat, { level: 0.04, durBeats: 1.0 });
          walkingBass(ctx, b.music, t, c, secPerBeat, rand, { level: 0.13 });
          for (const tt of [0.5, 1.5, 2.5, 3.5]) {
            playHat(ctx, b.drum, t + tt * secPerBeat, { level: 0.045 });
          }
          playSnare(ctx, b.drum, t + secPerBeat, { brushed: true, level: 0.06 });
          playSnare(ctx, b.drum, t + secPerBeat * 3, { brushed: true, level: 0.05 });
          playKick(ctx, b.drum, t, { soft: true, level: 0.17 });
          playKick(ctx, b.drum, t + secPerBeat * 2.5, { soft: true, level: 0.13 });
          // Rhodes melody octave up
          const phrase = A_MEL[chordIndex]!;
          const lifted = phrase.map(([m, beats]) => [m === null ? null : m + 12, beats] as const);
          playPhrase(ctx, b.music, playRhodes, t + secPerBeat * 0.5, lifted, secPerBeat, { level: 0.05 });
          // Tag fill on last bar
          if (bar === 7) {
            playRimshot(ctx, b.drum, t + secPerBeat * 3.25, { level: 0.08 });
            playRimshot(ctx, b.drum, t + secPerBeat * 3.75, { level: 0.1 });
          }
        },
      },
      {
        name: "outro",
        bars: 4,
        progression: [A_PROG[0]!, A_PROG[1]!, A_PROG[2]!, A_PROG[2]!],
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBeat, secPerBar, bar, rand }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.034, brightness: 0.95 });
          rhodesComp(ctx, b.music, t, c, [0], secPerBeat, { level: 0.05, durBeats: 3.5 });
          walkingBass(ctx, b.music, t, c, secPerBeat, rand, { level: 0.12 });
          if (bar < 3) {
            playSnare(ctx, b.drum, t + secPerBeat, { brushed: true, level: 0.04 });
          }
          if (bar === 3) {
            // Final cymbal-ish hit + tonic
            playSnare(ctx, b.drum, t, { brushed: true, level: 0.08 });
            for (const m of c) playRhodes(ctx, b.music, t, mtof(m), secPerBar * 1.2, { level: 0.06 });
          }
        },
      },
    ],
  };
})();

// ---------------------------------------------------------------------------
// 3. Atrium Glow — calm, slow, sparse — daytime ambient
// ---------------------------------------------------------------------------
const ATRIUM_GLOW: Track = (() => {
  // Em9 — Am9 — Dmaj7 — Bm7
  const A_PROG = [
    [52, 55, 59, 62, 66], [57, 60, 64, 67, 71], [50, 54, 57, 61], [47, 50, 54, 57],
  ];
  // Cmaj9 — G/B — Am9 — F#m7b5  (gentler bridge)
  const B_PROG = [
    [48, 52, 55, 59, 62], [47, 50, 55, 62], [45, 48, 52, 55, 59], [42, 45, 48, 52],
  ];
  return {
    id: "atrium-glow",
    title: "Atrium Glow",
    mood: "ambient",
    bpm: 72,
    tags: ["calm", "day", "minimal"],
    blurb: "Glasdach, schwebende Pads, gelegentliche Glocken.",
    sections: [
      {
        name: "intro",
        bars: 4,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.04, brightness: 0.85 });
          playBass(ctx, b.music, t, mtof(c[0]! - 12), secPerBar * 0.95, { level: 0.08 });
        },
      },
      {
        name: "A",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, rand }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.04, brightness: 0.85 });
          playBass(ctx, b.music, t, mtof(c[0]! - 12), secPerBar * 0.95, { level: 0.1 });
          // Marimba arpeggio gentle every other bar
          if (bar % 2 === 0) {
            const arp = [c[0]!, c[2]!, c[3]!, c[2]!];
            for (let i = 0; i < arp.length; i++) {
              playMarimba(ctx, b.music, t + i * secPerBeat * 0.85, mtof(arp[i]! + 12), secPerBeat * 0.75, {
                level: 0.05, pan: i % 2 === 0 ? -0.4 : 0.4,
              });
            }
          }
          // Bell punctuation — every 3rd bar a different chord tone
          if (bar % 3 === 1) {
            const m = c[1 + Math.floor(rand() * (c.length - 1))]! + 12;
            playBell(ctx, b.music, t + secPerBar * 0.4, mtof(m), 2.6, { level: 0.045, pan: (rand() - 0.5) * 0.7 });
          }
        },
      },
      {
        name: "B",
        bars: 8,
        progression: B_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.045, brightness: 1.0 });
          playBass(ctx, b.music, t, mtof(c[0]! - 12), secPerBar * 0.95, { level: 0.1 });
          // Flute melody, very slow — one note per bar across the B section
          const phraseNotes = [76, 74, 72, 71, 72, 74, 71, 67];
          const m = phraseNotes[bar % phraseNotes.length]!;
          playFlute(ctx, b.music, t + secPerBeat * 1, mtof(m), secPerBeat * 2.4, { level: 0.06 });
          // Marimba droplet on bar 3, 5
          if (bar === 3 || bar === 5) {
            playMarimba(ctx, b.music, t + secPerBeat * 0.5, mtof(c[2]! + 12), secPerBeat * 1.2, {
              level: 0.04, pan: bar === 3 ? -0.5 : 0.5,
            });
          }
        },
      },
      {
        name: "A'",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.045, brightness: 0.95 });
          playBass(ctx, b.music, t, mtof(c[0]! - 12), secPerBar * 0.95, { level: 0.1 });
          // Marimba arpeggio every bar this time (denser)
          const arp = [c[0]!, c[2]!, c[3]!, c[2]!, c[1]!, c[2]!, c[3]!, c[2]!];
          for (let i = 0; i < arp.length; i++) {
            playMarimba(ctx, b.music, t + i * secPerBeat * 0.5, mtof(arp[i]! + 12), secPerBeat * 0.45, {
              level: 0.04, pan: i % 2 === 0 ? -0.4 : 0.4,
            });
          }
          // Bell every 4 bars
          if (bar % 4 === 0) {
            playBell(ctx, b.music, t, mtof(c[3]! + 12), 3.0, { level: 0.045 });
          }
        },
      },
      {
        name: "outro",
        bars: 4,
        progression: [A_PROG[0]!, A_PROG[2]!, A_PROG[3]!, A_PROG[0]!],
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.04, brightness: 0.8 });
          playBass(ctx, b.music, t, mtof(c[0]! - 12), secPerBar * 0.95, { level: 0.08 });
          if (bar === 3) {
            playBell(ctx, b.music, t, mtof(c[2]! + 12), 4.5, { level: 0.045, pan: -0.4 });
            playBell(ctx, b.music, t + 0.8, mtof(c[3]! + 12), 4.5, { level: 0.04, pan: 0.4 });
          }
        },
      },
    ],
  };
})();

// ---------------------------------------------------------------------------
// 4. Rush Hour — driving weekday energy
// ---------------------------------------------------------------------------
const RUSH_HOUR: Track = (() => {
  // Am — F — G — E
  const A_PROG = [
    [57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 56, 59],
  ];
  // Dm — Am — F — G  (bridge)
  const B_PROG = [
    [50, 53, 57], [57, 60, 64], [53, 57, 60], [55, 59, 62],
  ];
  // Composed lead motif over A
  const A_LEAD: ReadonlyArray<ReadonlyArray<readonly [number | null, number]>> = [
    [[69, 0.5], [72, 0.5], [76, 1], [72, 1], [69, 1]],   // A C E C A over Am
    [[65, 0.5], [69, 0.5], [72, 1], [69, 1], [65, 1]],   // F A C A F over F
    [[67, 0.5], [71, 0.5], [74, 1], [71, 1], [67, 1]],   // G B D B G over G
    [[64, 0.5], [68, 0.5], [71, 1], [68, 1], [64, 1]],   // E G# B G# E over E
  ];

  function drivingBass(ctx: AudioContext, out: AudioNode, t: number, root: number, secPerBeat: number) {
    const sixteenth = secPerBeat / 4;
    for (let i = 0; i < 16; i++) {
      const lvl = i % 4 === 0 ? 0.13 : i % 2 === 0 ? 0.09 : 0.06;
      playBass(ctx, out, t + i * sixteenth, mtof(root), sixteenth * 0.9, { level: lvl, punchy: true });
    }
  }

  return {
    id: "rush-hour",
    title: "Rush Hour",
    mood: "rush",
    bpm: 124,
    tags: ["weekday", "busy", "office"],
    blurb: "Aufzüge im Akkord, Fahrstuhltanz im Foyer.",
    sections: [
      {
        name: "intro",
        bars: 4,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.025, brightness: 1.0 });
          // Build: just kick + bass on bars 0-1, add hat 2-3
          for (let i = 0; i < 4; i++) {
            playKick(ctx, b.drum, t + i * secPerBeat, { level: bar < 2 ? 0.18 : 0.28 });
          }
          drivingBass(ctx, b.music, t, c[0]! - 24, secPerBeat);
          if (bar >= 2) {
            for (let i = 0; i < 8; i++) {
              playHat(ctx, b.drum, t + i * secPerBeat * 0.5 + secPerBeat * 0.25, { level: 0.04 });
            }
          }
          if (bar === 3) {
            // Snare crescendo into A
            playSnare(ctx, b.drum, t + secPerBeat * 3, { level: 0.1 });
            playSnare(ctx, b.drum, t + secPerBeat * 3.5, { level: 0.14 });
            playSnare(ctx, b.drum, t + secPerBeat * 3.75, { level: 0.18 });
          }
        },
      },
      {
        name: "A",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, chordIndex }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.035, brightness: 1.0 });
          drivingBass(ctx, b.music, t, c[0]! - 24, secPerBeat);
          fourOnFloor(ctx, b.drum, t, secPerBeat, { kick: 0.3, snare: 0.16, hat: 0.04 });
          // Pluck riff on bars 2,3,6,7 — sets up the rhythm
          if (bar % 4 >= 2) {
            const motif = [c[0]! + 12, c[2]! + 12, c[1]! + 12, c[0]! + 19];
            for (let i = 0; i < motif.length; i++) {
              playPluck(ctx, b.music, t + i * secPerBeat, mtof(motif[i]!), secPerBeat * 0.85, { level: 0.05 });
            }
          }
          // Lead melody enters second half
          if (bar >= 4) {
            const phrase = A_LEAD[chordIndex]!;
            playPhrase(ctx, b.music, playLead, t, phrase, secPerBeat, { level: 0.055, vibrato: 6 });
          }
        },
      },
      {
        name: "B",
        bars: 8,
        progression: B_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.038, brightness: 1.1 });
          // Drum drops to half-time feel — kick on 1, snare on 3
          playKick(ctx, b.drum, t, { level: 0.32 });
          playKick(ctx, b.drum, t + secPerBeat * 2, { level: 0.25 });
          playSnare(ctx, b.drum, t + secPerBeat * 2, { level: 0.18 });
          for (let i = 0; i < 8; i++) {
            playHat(ctx, b.drum, t + i * secPerBeat * 0.5 + secPerBeat * 0.25, { level: 0.035 });
          }
          drivingBass(ctx, b.music, t, c[0]! - 24, secPerBeat);
          // Sustained lead — sax-like over the bridge
          const root = c[0]!;
          const phrases: Array<Array<[number | null, number]>> = [
            [[root + 12, 2], [root + 15, 1], [root + 17, 1]],
            [[root + 19, 1.5], [root + 17, 0.5], [root + 15, 2]],
            [[root + 17, 1], [root + 15, 1], [root + 12, 2]],
            [[root + 14, 1], [root + 17, 1], [root + 19, 2]],
          ];
          const phrase = phrases[bar % phrases.length]!;
          playPhrase(ctx, b.music, playLead, t + secPerBeat * 0.5, phrase, secPerBeat, { level: 0.055, vibrato: 8 });
        },
      },
      {
        name: "A'",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, chordIndex }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.035, brightness: 1.1 });
          drivingBass(ctx, b.music, t, c[0]! - 24, secPerBeat);
          fourOnFloor(ctx, b.drum, t, secPerBeat, { kick: 0.32, snare: 0.18, hat: 0.045, openHatBeat: 3 });
          // Both pluck riff AND lead — full energy
          const motif = [c[0]! + 12, c[2]! + 12, c[1]! + 12, c[0]! + 19];
          for (let i = 0; i < motif.length; i++) {
            playPluck(ctx, b.music, t + i * secPerBeat, mtof(motif[i]!), secPerBeat * 0.85, { level: 0.06 });
          }
          const phrase = A_LEAD[chordIndex]!;
          const lifted = phrase.map(([m, beats]) => [m === null ? null : m + 12, beats] as const);
          playPhrase(ctx, b.music, playLead, t, lifted, secPerBeat, { level: 0.05, vibrato: 8 });
          // Fill on last bar
          if (bar === 7) {
            playSnare(ctx, b.drum, t + secPerBeat * 3.5, { level: 0.18 });
            playSnare(ctx, b.drum, t + secPerBeat * 3.75, { level: 0.2 });
          }
        },
      },
      {
        name: "outro",
        bars: 4,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.035, brightness: 1.0 });
          drivingBass(ctx, b.music, t, c[0]! - 24, secPerBeat);
          if (bar < 3) {
            fourOnFloor(ctx, b.drum, t, secPerBeat, { kick: 0.28, snare: 0.14, hat: 0.04 });
          }
          if (bar === 3) {
            // Cut: kick hit + sustained chord
            playKick(ctx, b.drum, t, { level: 0.34 });
            for (const m of c) playPad(ctx, b.music, t, mtof(m), secPerBar * 1.4, { level: 0.05 });
          }
        },
      },
    ],
  };
})();

// ---------------------------------------------------------------------------
// 5. Boardroom Hum — corporate, calm, sophisticated
// ---------------------------------------------------------------------------
const BOARDROOM_HUM: Track = (() => {
  // Bbmaj7 — Cm7 — Fm7 — Eb7
  const A_PROG = [
    [58, 62, 65, 69], [60, 63, 67, 70], [53, 56, 60, 63], [51, 55, 58, 61],
  ];
  // Eb — Ab — Bb — Bb7  (turnaround back to A)
  const B_PROG = [
    [51, 55, 58, 62], [56, 60, 63, 67], [58, 62, 65, 69], [58, 62, 65, 68],
  ];
  return {
    id: "boardroom-hum",
    title: "Boardroom Hum",
    mood: "day",
    bpm: 86,
    tags: ["weekday", "vibe:corporate", "calm"],
    blurb: "Glaswände, gedämpfte Stimmen, ruhige Aussicht.",
    sections: [
      {
        name: "intro",
        bars: 4,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.034, brightness: 0.9 });
          // Solo Rhodes ballad-style intro
          for (const m of c.slice(1)) {
            playRhodes(ctx, b.music, t + secPerBeat * 0.0, mtof(m), secPerBeat * 1.6, { level: 0.045 });
          }
          if (bar >= 2) {
            playUpright(ctx, b.music, t, mtof(c[0]! - 12), secPerBeat * 1.8, { level: 0.11 });
            playUpright(ctx, b.music, t + secPerBeat * 2, mtof(c[0]! - 12 + 7), secPerBeat * 1.8, { level: 0.1 });
          }
        },
      },
      {
        name: "A",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, chordIndex }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.036, brightness: 0.95 });
          rhodesComp(ctx, b.music, t, c.slice(1), [0, 2.5], secPerBeat, { level: 0.04 });
          playUpright(ctx, b.music, t, mtof(c[0]! - 12), secPerBeat * 1.8, { level: 0.13 });
          playUpright(ctx, b.music, t + secPerBeat * 2, mtof(c[0]! - 12 + 7), secPerBeat * 1.8, { level: 0.12 });
          playKick(ctx, b.drum, t, { soft: true, level: 0.16 });
          playSnare(ctx, b.drum, t + secPerBeat * 2, { brushed: true, level: 0.05 });
          playHat(ctx, b.drum, t + secPerBeat * 1, { level: 0.03 });
          playHat(ctx, b.drum, t + secPerBeat * 3, { level: 0.03 });
          // Flute "topline" enters in second half
          if (bar >= 4) {
            const root = c[0]!;
            const phrases = [
              [[root + 12, 2], [root + 14, 1], [root + 12, 1]] as Array<[number | null, number]>,
              [[root + 14, 1], [root + 12, 1], [root + 10, 2]] as Array<[number | null, number]>,
              [[root + 12, 1], [root + 15, 1], [root + 17, 2]] as Array<[number | null, number]>,
              [[root + 14, 0.5], [root + 12, 0.5], [root + 10, 1], [root + 7, 2]] as Array<[number | null, number]>,
            ];
            playPhrase(ctx, b.music, playFlute, t + secPerBeat * 0.5, phrases[chordIndex]!, secPerBeat, { level: 0.05 });
          }
        },
      },
      {
        name: "B",
        bars: 8,
        progression: B_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, chordIndex }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.038, brightness: 1.05 });
          rhodesComp(ctx, b.music, t, c.slice(1), [0, 1.5], secPerBeat, { level: 0.045 });
          playUpright(ctx, b.music, t, mtof(c[0]! - 12), secPerBeat * 1.8, { level: 0.13 });
          playUpright(ctx, b.music, t + secPerBeat * 2, mtof(c[0]! - 5), secPerBeat * 1.8, { level: 0.12 });
          playKick(ctx, b.drum, t, { soft: true, level: 0.18 });
          playSnare(ctx, b.drum, t + secPerBeat * 2, { brushed: true, level: 0.06 });
          // Marimba comp during bridge
          if (bar >= 2) {
            const root = c[0]!;
            const arp = [root + 12, root + 16, root + 19, root + 16];
            for (let i = 0; i < arp.length; i++) {
              playMarimba(ctx, b.music, t + i * secPerBeat, mtof(arp[i]!), secPerBeat * 0.85, {
                level: 0.04, pan: i % 2 === 0 ? -0.3 : 0.3,
              });
            }
          }
        },
      },
      {
        name: "A'",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, chordIndex }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.038, brightness: 1.0 });
          rhodesComp(ctx, b.music, t, c.slice(1), [0, 2.5], secPerBeat, { level: 0.045 });
          playUpright(ctx, b.music, t, mtof(c[0]! - 12), secPerBeat * 1.8, { level: 0.13 });
          playUpright(ctx, b.music, t + secPerBeat * 2, mtof(c[0]! - 12 + 7), secPerBeat * 1.8, { level: 0.12 });
          playKick(ctx, b.drum, t, { soft: true, level: 0.17 });
          playSnare(ctx, b.drum, t + secPerBeat * 2, { brushed: true, level: 0.06 });
          playHat(ctx, b.drum, t + secPerBeat * 1, { level: 0.035 });
          playHat(ctx, b.drum, t + secPerBeat * 3, { level: 0.035 });
          // Flute melody throughout this time
          const root = c[0]!;
          const phrases = [
            [[root + 12, 1], [root + 16, 1], [root + 19, 1], [root + 16, 1]] as Array<[number | null, number]>,
            [[root + 14, 1], [root + 12, 1], [root + 14, 2]] as Array<[number | null, number]>,
            [[root + 17, 1], [root + 15, 1], [root + 12, 2]] as Array<[number | null, number]>,
            [[root + 12, 1], [root + 10, 1], [root + 7, 2]] as Array<[number | null, number]>,
          ];
          playPhrase(ctx, b.music, playFlute, t + secPerBeat * 0.5, phrases[chordIndex]!, secPerBeat, { level: 0.05 });
        },
      },
      {
        name: "outro",
        bars: 4,
        progression: [A_PROG[2]!, A_PROG[3]!, A_PROG[0]!, A_PROG[0]!],
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.038, brightness: 0.9 });
          for (const m of c.slice(1)) {
            playRhodes(ctx, b.music, t, mtof(m), secPerBar * 0.95, { level: 0.045 });
          }
          playUpright(ctx, b.music, t, mtof(c[0]! - 12), secPerBeat * 3, { level: 0.12 });
          if (bar === 3) {
            // Final chord
            for (const m of c) playRhodes(ctx, b.music, t, mtof(m), secPerBar * 1.5, { level: 0.05 });
          }
        },
      },
    ],
  };
})();

// ---------------------------------------------------------------------------
// 6. Garden Court — pastoral, eco
// ---------------------------------------------------------------------------
const GARDEN_COURT: Track = (() => {
  // G — D/F# — Em — C
  const A_PROG = [
    [55, 59, 62, 67], [54, 57, 62, 66], [52, 55, 59, 64], [60, 64, 67, 72],
  ];
  // C — D — Em — Bm  (bridge)
  const B_PROG = [
    [60, 64, 67, 72], [50, 54, 57, 62], [52, 55, 59, 64], [47, 50, 54, 59],
  ];
  return {
    id: "garden-court",
    title: "Garden Court",
    mood: "pastoral",
    bpm: 78,
    tags: ["day", "vibe:eco", "outdoor"],
    blurb: "Dachgarten im Sommerwind, Flötentupfer im Geäst.",
    sections: [
      {
        name: "intro",
        bars: 4,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.035, brightness: 1.1 });
          // Rising flute call
          if (bar === 1) {
            playFlute(ctx, b.music, t + secPerBeat * 0.5, mtof(c[1]! + 12), secPerBeat * 1.2, { level: 0.05 });
            playFlute(ctx, b.music, t + secPerBeat * 2, mtof(c[2]! + 12), secPerBeat * 1.6, { level: 0.06 });
          }
          if (bar === 3) {
            // Pickup arpeggio into A
            const arp = [c[0]!, c[1]!, c[2]!, c[3]!];
            for (let i = 0; i < arp.length; i++) {
              playPluck(ctx, b.music, t + i * secPerBeat, mtof(arp[i]!), secPerBeat * 0.8, { level: 0.04 });
            }
          }
        },
      },
      {
        name: "A",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, chordIndex }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.036, brightness: 1.1 });
          // Harp arp ascending
          const arp = [c[0]!, c[1]!, c[2]!, c[3]!, c[2]! + 12, c[1]! + 12, c[2]!, c[1]!];
          for (let i = 0; i < arp.length; i++) {
            playPluck(ctx, b.music, t + (i * secPerBar) / arp.length, mtof(arp[i]!), secPerBeat * 0.55, {
              level: 0.045, pan: i % 2 === 0 ? -0.25 : 0.25,
            });
          }
          // Composed flute melody — different per chord
          if (bar >= 2) {
            const phrases: Array<Array<[number | null, number]>> = [
              [[79, 1], [78, 0.5], [76, 1.5], [74, 1]],         // over G
              [[78, 1], [76, 0.5], [74, 0.5], [73, 1], [71, 1]], // over D/F#
              [[76, 1], [74, 1], [71, 2]],                      // over Em
              [[72, 0.5], [76, 0.5], [79, 1], [76, 1], [72, 1]], // over C
            ];
            playPhrase(ctx, b.music, playFlute, t + secPerBeat * 0.25, phrases[chordIndex]!, secPerBeat, { level: 0.06 });
          }
        },
      },
      {
        name: "B",
        bars: 8,
        progression: B_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.04, brightness: 1.0 });
          // Marimba arpeggio + bell punctuation
          const arp = [c[0]!, c[2]!, c[3]!, c[2]!, c[0]!, c[2]!, c[3]!, c[2]! + 12];
          for (let i = 0; i < arp.length; i++) {
            playMarimba(ctx, b.music, t + i * secPerBeat * 0.5, mtof(arp[i]!), secPerBeat * 0.45, {
              level: 0.045, pan: i % 2 === 0 ? -0.4 : 0.4,
            });
          }
          if (bar % 2 === 1) {
            playBell(ctx, b.music, t + secPerBeat * 0.5, mtof(c[3]! + 12), 2.4, { level: 0.045 });
          }
          // Flute in higher register
          if (bar >= 4) {
            const root = c[0]!;
            const phrase: Array<[number | null, number]> = [
              [root + 19, 1.5], [root + 17, 0.5], [root + 14, 1], [root + 12, 1],
            ];
            playPhrase(ctx, b.music, playFlute, t + secPerBeat * 1, phrase, secPerBeat, { level: 0.055 });
          }
        },
      },
      {
        name: "A'",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.04, brightness: 1.15 });
          // Two harp voices in counterpoint
          const arp1 = [c[0]!, c[2]!, c[1]!, c[3]!];
          const arp2 = [c[1]! + 12, c[3]! + 12, c[2]! + 12, c[0]! + 12];
          for (let i = 0; i < arp1.length; i++) {
            playPluck(ctx, b.music, t + i * secPerBeat, mtof(arp1[i]!), secPerBeat * 0.85, {
              level: 0.045, pan: -0.4,
            });
            playPluck(ctx, b.music, t + i * secPerBeat + secPerBeat * 0.5, mtof(arp2[i]!), secPerBeat * 0.5, {
              level: 0.04, pan: 0.4,
            });
          }
          // Flute in upper octave
          if (bar % 2 === 0) {
            playFlute(ctx, b.music, t + secPerBeat * 0.5, mtof(c[3]! + 12), secPerBeat * 2, { level: 0.05 });
          }
        },
      },
      {
        name: "outro",
        bars: 4,
        progression: [A_PROG[3]!, A_PROG[2]!, A_PROG[1]!, A_PROG[0]!],
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.04, brightness: 1.05 });
          // Slow descending arp — winding down
          const arp = [c[3]!, c[2]!, c[1]!, c[0]!];
          for (let i = 0; i < arp.length; i++) {
            playPluck(ctx, b.music, t + i * secPerBeat, mtof(arp[i]!), secPerBeat * 1.0, { level: 0.04 });
          }
          if (bar === 3) {
            playBell(ctx, b.music, t, mtof(c[0]! + 12), 4.5, { level: 0.05 });
          }
        },
      },
    ],
  };
})();

// ---------------------------------------------------------------------------
// 7. Neon Promenade — synthwave, evening
// ---------------------------------------------------------------------------
const NEON_PROMENADE: Track = (() => {
  // Em — C — G — Bm
  const A_PROG = [
    [52, 55, 59, 64], [60, 64, 67, 72], [55, 59, 62, 67], [59, 62, 66, 71],
  ];
  // Am — F — C — G  (uplifting bridge)
  const B_PROG = [
    [57, 60, 64, 69], [53, 57, 60, 65], [60, 64, 67, 72], [55, 59, 62, 67],
  ];
  // Lead arp pattern that shifts with chord
  function leadArp(ctx: AudioContext, out: AudioNode, t: number, c: number[], secPerBeat: number, level = 0.05) {
    const notes = [c[1]! + 12, c[2]! + 12, c[3]! + 12, c[2]! + 12, c[1]! + 12, c[2]! + 12, c[3]! + 12, c[2]! + 19];
    for (let i = 0; i < notes.length; i++) {
      playLead(ctx, out, t + i * secPerBeat * 0.5, mtof(notes[i]!), secPerBeat * 0.45, { level, vibrato: 7 });
    }
  }
  function synthBass(ctx: AudioContext, out: AudioNode, t: number, root: number, secPerBeat: number) {
    const pat: ReadonlyArray<readonly [number, number, number]> = [
      [0, root, 0.95], [0.75, root, 0.45], [1, root + 7, 0.95],
      [2, root, 0.95], [2.75, root, 0.45], [3, root + 7, 0.95],
    ];
    for (const [pos, m, dl] of pat) {
      playBass(ctx, out, t + pos * secPerBeat, mtof(m), secPerBeat * dl, { level: 0.14, punchy: true });
    }
  }
  return {
    id: "neon-promenade",
    title: "Neon Promenade",
    mood: "synthwave",
    bpm: 100,
    tags: ["evening", "vibe:luxe", "neon"],
    blurb: "Lichterketten am Boulevard, der Bass zieht durch die Nacht.",
    sections: [
      {
        name: "intro",
        bars: 4,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.04, brightness: 1.2 });
          if (bar >= 2) {
            synthBass(ctx, b.music, t, c[0]! - 24, secPerBeat);
          }
          if (bar === 3) {
            for (let i = 0; i < 4; i++) {
              playClap(ctx, b.drum, t + i * secPerBeat * 0.5 + secPerBeat * 2, { level: 0.06 + i * 0.04 });
            }
          }
        },
      },
      {
        name: "A",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.036 });
          synthBass(ctx, b.music, t, c[0]! - 24, secPerBeat);
          playKick(ctx, b.drum, t, { level: 0.3 });
          playKick(ctx, b.drum, t + secPerBeat * 2, { level: 0.3 });
          playClap(ctx, b.drum, t + secPerBeat, { level: 0.16 });
          playClap(ctx, b.drum, t + secPerBeat * 3, { level: 0.16 });
          for (let i = 0; i < 8; i++) {
            playHat(ctx, b.drum, t + i * secPerBeat * 0.5 + secPerBeat * 0.25, { level: 0.04 });
          }
          if (bar >= 4) leadArp(ctx, b.music, t, c, secPerBeat);
        },
      },
      {
        name: "B",
        bars: 8,
        progression: B_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.04, brightness: 1.3 });
          synthBass(ctx, b.music, t, c[0]! - 24, secPerBeat);
          playKick(ctx, b.drum, t, { level: 0.32 });
          playKick(ctx, b.drum, t + secPerBeat * 2, { level: 0.32 });
          playClap(ctx, b.drum, t + secPerBeat, { level: 0.18 });
          playClap(ctx, b.drum, t + secPerBeat * 3, { level: 0.18 });
          // Single lead line over the bridge — soaring
          const root = c[0]!;
          const phrases: Array<Array<[number | null, number]>> = [
            [[root + 12, 1], [root + 16, 1], [root + 19, 2]],
            [[root + 17, 1], [root + 16, 1], [root + 12, 2]],
            [[root + 19, 0.5], [root + 17, 0.5], [root + 16, 1], [root + 12, 2]],
            [[root + 14, 1], [root + 12, 1], [root + 11, 2]],
          ];
          playPhrase(ctx, b.music, playLead, t + secPerBeat * 0.5, phrases[bar % 4]!, secPerBeat, { level: 0.06, vibrato: 9 });
          if (bar === 7) {
            // Ramp into A'
            for (let i = 0; i < 4; i++) {
              playSnare(ctx, b.drum, t + secPerBeat * 3 + i * secPerBeat * 0.25, { level: 0.08 + i * 0.03 });
            }
          }
        },
      },
      {
        name: "A'",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.036 });
          synthBass(ctx, b.music, t, c[0]! - 24, secPerBeat);
          playKick(ctx, b.drum, t, { level: 0.32 });
          playKick(ctx, b.drum, t + secPerBeat * 2, { level: 0.32 });
          playClap(ctx, b.drum, t + secPerBeat, { level: 0.18 });
          playClap(ctx, b.drum, t + secPerBeat * 3, { level: 0.18 });
          for (let i = 0; i < 16; i++) {
            playHat(ctx, b.drum, t + i * secPerBeat * 0.25, {
              level: i % 4 === 0 ? 0.05 : 0.03, open: i === 14,
            });
          }
          leadArp(ctx, b.music, t, c, secPerBeat, 0.055);
        },
      },
      {
        name: "outro",
        bars: 4,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.04, brightness: 1.0 });
          if (bar < 2) {
            synthBass(ctx, b.music, t, c[0]! - 24, secPerBeat);
            playKick(ctx, b.drum, t, { level: 0.3 });
            playKick(ctx, b.drum, t + secPerBeat * 2, { level: 0.3 });
            playClap(ctx, b.drum, t + secPerBeat, { level: 0.16 });
            playClap(ctx, b.drum, t + secPerBeat * 3, { level: 0.16 });
          }
          if (bar === 3) {
            // Final pad swell + filter sweep illusion via brightness
            for (const m of c) playPad(ctx, b.music, t, mtof(m), secPerBar * 1.6, { level: 0.05, brightness: 0.6 });
          }
        },
      },
    ],
  };
})();

// ---------------------------------------------------------------------------
// 8. Datacenter Drift — dub-techno, hypnotic
// ---------------------------------------------------------------------------
const DATACENTER_DRIFT: Track = (() => {
  // Static Am9 → Dm9 oscillation gives a touch of motion
  const A_PROG = [[57, 60, 64, 67, 71]];
  const B_PROG = [[50, 53, 57, 60, 64]];
  return {
    id: "datacenter-drift",
    title: "Datacenter Drift",
    mood: "minimal",
    bpm: 120,
    tags: ["night", "vibe:corporate", "tech"],
    blurb: "Ozeanblauer Cluster, blinkende LEDs auf 16tel-Raster.",
    sections: [
      {
        name: "intro",
        bars: 4,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar * 1.05, { level: 0.045, brightness: 0.5 });
          // Sub bass
          playPad(ctx, b.music, t, mtof(33), secPerBar * 1.05, { level: 0.05, brightness: 0.4 });
          // Kick fades in
          for (let i = 0; i < 4; i++) {
            playKick(ctx, b.drum, t + i * secPerBeat, { level: 0.1 + bar * 0.05 });
          }
        },
      },
      {
        name: "A",
        bars: 16,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, rand }) => {
          // Off-beat chord stab swelling
          for (const m of c) {
            playPad(ctx, b.music, t + secPerBeat * 0.5, mtof(m), secPerBeat * 1.2, {
              level: 0.04, brightness: 0.7 + (bar % 8) * 0.04,
            });
          }
          if (bar % 2 === 0) {
            playPad(ctx, b.music, t, mtof(33), secPerBar * 2, { level: 0.05, brightness: 0.45 });
          }
          for (let i = 0; i < 4; i++) playKick(ctx, b.drum, t + i * secPerBeat, { level: 0.28 });
          for (let i = 0; i < 8; i++) {
            playHat(ctx, b.drum, t + i * secPerBeat * 0.5 + secPerBeat * 0.25, {
              level: i === 6 ? 0.07 : 0.04, open: i === 6,
            });
          }
          if (bar % 8 === 3) playRimshot(ctx, b.drum, t + secPerBeat * 2.75, { level: 0.1 });
          if (bar % 4 === 0) {
            const m = c[1 + Math.floor(rand() * 3)]! + 12;
            playBell(ctx, b.music, t + secPerBeat * 0.5, mtof(m), 1.8, { level: 0.045, pan: rand() - 0.5 });
          }
        },
      },
      {
        name: "B",
        bars: 8,
        progression: B_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          // Modulation: drop kick, focus on chord movement and bell motif
          for (const m of c) {
            playPad(ctx, b.music, t + secPerBeat * 0.5, mtof(m), secPerBeat * 1.4, { level: 0.045, brightness: 0.85 });
          }
          playPad(ctx, b.music, t, mtof(26), secPerBar * 0.95, { level: 0.05, brightness: 0.4 });
          // Slow kick — half time
          playKick(ctx, b.drum, t, { level: 0.25 });
          playKick(ctx, b.drum, t + secPerBeat * 2, { level: 0.22 });
          // Bell descant — composed over 8 bars
          const phraseNotes = [76, 79, 81, 79, 76, 74, 72, 74];
          playBell(ctx, b.music, t + secPerBeat * 1, mtof(phraseNotes[bar]!), 2.4, {
            level: 0.05, pan: bar % 2 === 0 ? -0.5 : 0.5,
          });
        },
      },
      {
        name: "A'",
        bars: 16,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, rand }) => {
          for (const m of c) {
            playPad(ctx, b.music, t + secPerBeat * 0.5, mtof(m), secPerBeat * 1.2, {
              level: 0.04, brightness: 0.85 + (bar % 8) * 0.05,
            });
          }
          if (bar % 2 === 0) {
            playPad(ctx, b.music, t, mtof(33), secPerBar * 2, { level: 0.05, brightness: 0.5 });
          }
          for (let i = 0; i < 4; i++) playKick(ctx, b.drum, t + i * secPerBeat, { level: 0.3 });
          for (let i = 0; i < 8; i++) {
            playHat(ctx, b.drum, t + i * secPerBeat * 0.5 + secPerBeat * 0.25, {
              level: i === 6 ? 0.08 : 0.045, open: i === 6,
            });
          }
          if (bar % 4 === 0) {
            const m = c[1 + Math.floor(rand() * 3)]! + 12;
            playBell(ctx, b.music, t + secPerBeat * 0.5, mtof(m), 2.0, { level: 0.05, pan: rand() - 0.5 });
          }
          // Pluck "data packet" — every 3rd bar
          if (bar % 3 === 1) {
            playPluck(ctx, b.music, t + secPerBeat * 1.25, mtof(c[2]! + 12), secPerBeat * 0.5, { level: 0.04, pan: 0.6 });
            playPluck(ctx, b.music, t + secPerBeat * 1.75, mtof(c[3]! + 12), secPerBeat * 0.5, { level: 0.04, pan: -0.6 });
          }
        },
      },
      {
        name: "outro",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          for (const m of c) {
            playPad(ctx, b.music, t + secPerBeat * 0.5, mtof(m), secPerBeat * 1.4, { level: 0.04, brightness: 0.6 });
          }
          playPad(ctx, b.music, t, mtof(33), secPerBar * 1.05, { level: 0.05, brightness: 0.4 });
          for (let i = 0; i < 4; i++) {
            playKick(ctx, b.drum, t + i * secPerBeat, { level: 0.28 - bar * 0.03 });
          }
        },
      },
    ],
  };
})();

// ---------------------------------------------------------------------------
// 9. Penthouse Velvet — slow lounge, luxe
// ---------------------------------------------------------------------------
const PENTHOUSE_VELVET: Track = (() => {
  // Fm7 — Bb7 — Ebmaj7 — Abmaj7
  const A_PROG = [
    [53, 56, 60, 63], [58, 62, 65, 68], [51, 55, 58, 62], [56, 60, 63, 67],
  ];
  // Dm7b5 — G7 — Cm7 — Cm7  (turnaround)
  const B_PROG = [
    [50, 53, 56, 60], [55, 59, 62, 65], [60, 63, 67, 70], [60, 63, 67, 70],
  ];
  return {
    id: "penthouse-velvet",
    title: "Penthouse Velvet",
    mood: "lounge",
    bpm: 70,
    tags: ["night", "vibe:luxe", "slow"],
    blurb: "Marmorboden, Whiskyglas, Skyline draußen vor der Wand.",
    sections: [
      {
        name: "intro",
        bars: 4,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.034, brightness: 0.85 });
          for (const m of c) playRhodes(ctx, b.music, t, mtof(m), secPerBeat * 2, { level: 0.045 });
          if (bar >= 2) {
            playUpright(ctx, b.music, t, mtof(c[0]! - 12), secPerBeat * 3.5, { level: 0.12 });
          }
        },
      },
      {
        name: "A",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, chordIndex, rand }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.036, brightness: 0.85 });
          for (const m of c) playRhodes(ctx, b.music, t, mtof(m), secPerBeat * 2, { level: 0.045 });
          walkingBass(ctx, b.music, t, c, secPerBeat, rand, { level: 0.13 });
          brushedKit(ctx, b.drum, t, secPerBeat);
          // Sax/flute lead — composed phrase over each chord, second half only
          if (bar >= 4) {
            const phrases: Array<Array<[number | null, number]>> = [
              [[72, 1], [70, 1], [68, 1], [65, 1]],          // C Bb Ab F over Fm7
              [[70, 0.5], [72, 0.5], [70, 1], [68, 1], [65, 1]], // Bb C Bb Ab F over Bb7
              [[75, 1], [72, 1], [70, 2]],                    // Eb C Bb over Ebmaj7
              [[68, 1], [70, 1], [72, 2]],                    // Ab Bb C over Abmaj7 — leads back to F
            ];
            playPhrase(ctx, b.music, playFlute, t + secPerBeat * 0.5, phrases[chordIndex]!, secPerBeat, { level: 0.06 });
          }
        },
      },
      {
        name: "B",
        bars: 8,
        progression: B_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, chordIndex, rand }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.038, brightness: 0.95 });
          rhodesComp(ctx, b.music, t, c.slice(1), [0, 1.5, 2.5], secPerBeat, { level: 0.04, durBeats: 1.0 });
          walkingBass(ctx, b.music, t, c, secPerBeat, rand, { level: 0.13 });
          brushedKit(ctx, b.drum, t, secPerBeat, { snare: 0.06 });
          // Flute climbs through the turnaround
          const root = c[0]!;
          const phrases: Array<Array<[number | null, number]>> = [
            [[root + 12, 2], [root + 14, 1], [root + 15, 1]],
            [[root + 17, 1], [root + 14, 1], [root + 12, 2]],
            [[root + 12, 1], [root + 15, 1], [root + 17, 1], [root + 19, 1]],
            [[root + 19, 1], [root + 17, 1], [root + 15, 2]],
          ];
          if (bar >= 2) {
            playPhrase(ctx, b.music, playFlute, t + secPerBeat * 0.5, phrases[bar % 4]!, secPerBeat, { level: 0.06 });
          }
        },
      },
      {
        name: "A'",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, chordIndex, rand }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.036, brightness: 0.95 });
          for (const m of c) playRhodes(ctx, b.music, t, mtof(m), secPerBeat * 2.2, { level: 0.05 });
          walkingBass(ctx, b.music, t, c, secPerBeat, rand, { level: 0.13 });
          brushedKit(ctx, b.drum, t, secPerBeat, { snare: 0.06, hat: 0.04 });
          // Flute melody with slight variation — octave up on the climax
          const phrases: Array<Array<[number | null, number]>> = [
            [[84, 1], [82, 1], [80, 1], [77, 1]],
            [[82, 0.5], [84, 0.5], [82, 1], [80, 1], [77, 1]],
            [[87, 1], [84, 1], [82, 2]],
            [[80, 1], [82, 1], [84, 2]],
          ];
          playPhrase(ctx, b.music, playFlute, t + secPerBeat * 0.5, phrases[chordIndex]!, secPerBeat, { level: 0.055 });
        },
      },
      {
        name: "outro",
        bars: 4,
        progression: [A_PROG[3]!, A_PROG[2]!, A_PROG[0]!, A_PROG[0]!],
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, rand }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.038, brightness: 0.85 });
          for (const m of c) playRhodes(ctx, b.music, t, mtof(m), secPerBeat * 2.8, { level: 0.05 });
          walkingBass(ctx, b.music, t, c, secPerBeat, rand, { level: 0.12 });
          brushedKit(ctx, b.drum, t, secPerBeat, { snare: 0.04 });
          if (bar === 3) {
            for (const m of c) playRhodes(ctx, b.music, t, mtof(m), secPerBar * 1.4, { level: 0.06 });
          }
        },
      },
    ],
  };
})();

// ---------------------------------------------------------------------------
// 10. Concrete Bloom — minimalist phasing (Reich-inspired)
// ---------------------------------------------------------------------------
const CONCRETE_BLOOM: Track = (() => {
  const C_MAJ = [60, 64, 67, 71, 74];
  const A_MIN = [57, 60, 64, 67, 71];
  return {
    id: "concrete-bloom",
    title: "Concrete Bloom",
    mood: "minimal",
    bpm: 110,
    tags: ["day", "minimal"],
    blurb: "Wiederkehrendes Marimba-Muster, leicht verschoben gegen sich selbst.",
    sections: [
      {
        name: "intro",
        bars: 4,
        progression: [C_MAJ],
        render: ({ ctx, busses: b, startAt: t, secPerBar, secPerBeat, bar }) => {
          // Single voice introduces the motif
          playPad(ctx, b.music, t, mtof(48), secPerBar * 1.05, { level: 0.04, brightness: 1.1 });
          const motif = [60, 64, 67, 64, 60, 67, 71, 67];
          const eighth = secPerBar / 8;
          for (let i = 0; i < motif.length; i++) {
            playMarimba(ctx, b.music, t + i * eighth, mtof(motif[i]!), eighth * 1.1, {
              level: 0.07 * Math.min(1, 0.5 + bar * 0.2), pan: 0,
            });
          }
        },
      },
      {
        name: "A",
        bars: 16,
        progression: [C_MAJ],
        render: ({ ctx, busses: b, startAt: t, secPerBar, secPerBeat, bar }) => {
          playPad(ctx, b.music, t, mtof(48), secPerBar * 1.05, { level: 0.04, brightness: 1.1 });
          playPad(ctx, b.music, t, mtof(64), secPerBar * 1.05, { level: 0.025 });
          const motif = [60, 64, 67, 64, 60, 67, 71, 67];
          const eighth = secPerBar / 8;
          // Voice A — left, on grid
          for (let i = 0; i < motif.length; i++) {
            playMarimba(ctx, b.music, t + i * eighth, mtof(motif[i]!), eighth * 1.1, {
              level: 0.07, pan: -0.55,
            });
          }
          // Voice B — right, slowly phasing (lags 1/16 every 4 bars)
          const phaseDelay = ((bar % 16) / 16) * eighth;
          for (let i = 0; i < motif.length; i++) {
            playMarimba(ctx, b.music, t + i * eighth + phaseDelay, mtof(motif[i]! + 12), eighth * 1.1, {
              level: 0.05, pan: 0.55,
            });
          }
          if (bar % 4 === 0) {
            playBell(ctx, b.music, t, mtof([72, 76, 79][Math.floor(bar / 4) % 3]!), 2.4, { level: 0.04 });
          }
        },
      },
      {
        name: "B",
        bars: 8,
        progression: [A_MIN],
        render: ({ ctx, busses: b, startAt: t, secPerBar, secPerBeat, bar }) => {
          // Modulate to A minor — same motif, different harmony
          playPad(ctx, b.music, t, mtof(45), secPerBar * 1.05, { level: 0.04, brightness: 1.0 });
          playPad(ctx, b.music, t, mtof(60), secPerBar * 1.05, { level: 0.025 });
          const motif = [57, 60, 64, 60, 57, 64, 67, 64];
          const eighth = secPerBar / 8;
          for (let i = 0; i < motif.length; i++) {
            playMarimba(ctx, b.music, t + i * eighth, mtof(motif[i]!), eighth * 1.1, {
              level: 0.07, pan: -0.55,
            });
            playMarimba(ctx, b.music, t + i * eighth + eighth * 0.5, mtof(motif[i]! + 12), eighth * 1.1, {
              level: 0.045, pan: 0.55,
            });
          }
          if (bar % 4 === 0) playBell(ctx, b.music, t, mtof(72), 2.4, { level: 0.045 });
        },
      },
      {
        name: "A'",
        bars: 16,
        progression: [C_MAJ],
        render: ({ ctx, busses: b, startAt: t, secPerBar, secPerBeat, bar }) => {
          playPad(ctx, b.music, t, mtof(48), secPerBar * 1.05, { level: 0.045, brightness: 1.1 });
          playPad(ctx, b.music, t, mtof(64), secPerBar * 1.05, { level: 0.03 });
          const motif = [60, 64, 67, 64, 60, 67, 71, 67];
          const eighth = secPerBar / 8;
          // Three voices — left, center, right
          for (let i = 0; i < motif.length; i++) {
            playMarimba(ctx, b.music, t + i * eighth, mtof(motif[i]!), eighth * 1.1, {
              level: 0.07, pan: -0.55,
            });
          }
          const phaseA = ((bar % 16) / 16) * eighth;
          for (let i = 0; i < motif.length; i++) {
            playMarimba(ctx, b.music, t + i * eighth + phaseA, mtof(motif[i]! + 12), eighth * 1.1, {
              level: 0.055, pan: 0.55,
            });
          }
          // Center voice — even slower phase
          const phaseB = ((bar % 32) / 32) * eighth * 2;
          for (let i = 0; i < motif.length; i++) {
            playMarimba(ctx, b.music, t + i * eighth + phaseB, mtof(motif[i]! + 7), eighth * 1.1, {
              level: 0.04, pan: 0,
            });
          }
          if (bar % 4 === 0) {
            playBell(ctx, b.music, t, mtof([72, 76, 79][Math.floor(bar / 4) % 3]!), 2.4, { level: 0.045 });
          }
        },
      },
      {
        name: "outro",
        bars: 4,
        progression: [C_MAJ],
        render: ({ ctx, busses: b, startAt: t, secPerBar, secPerBeat, bar }) => {
          playPad(ctx, b.music, t, mtof(48), secPerBar * 1.05, { level: 0.04, brightness: 1.0 });
          // Voices fade out one by one
          const motif = [60, 64, 67, 64, 60, 67, 71, 67];
          const eighth = secPerBar / 8;
          const fade = Math.max(0, 1 - bar * 0.3);
          for (let i = 0; i < motif.length; i++) {
            playMarimba(ctx, b.music, t + i * eighth, mtof(motif[i]!), eighth * 1.1, {
              level: 0.07 * fade, pan: -0.4,
            });
          }
          if (bar === 3) playBell(ctx, b.music, t, mtof(72), 4.5, { level: 0.05 });
        },
      },
    ],
  };
})();

// ---------------------------------------------------------------------------
// 11. Cathedral Glow — pipe organ hymn (5-star celebration)
// ---------------------------------------------------------------------------
const CATHEDRAL_GLOW: Track = (() => {
  // D — A/C# — Bm — G  (Pachelbel-ish)
  const A_PROG = [
    [50, 54, 57, 62], [49, 52, 57, 61], [47, 50, 54, 59], [55, 59, 62, 67],
  ];
  // Em — A — D — Bm
  const B_PROG = [
    [52, 55, 59, 62], [45, 49, 52, 57], [50, 54, 57, 62], [47, 50, 54, 59],
  ];
  return {
    id: "cathedral-glow",
    title: "Cathedral Glow",
    mood: "cathedral",
    bpm: 60,
    tags: ["celebrate", "stars:5", "ceremony"],
    blurb: "Buntglas und Pfeifenorgel — wenn der Turm seinen Ritus findet.",
    sections: [
      {
        name: "intro",
        bars: 4,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          // Pedal note + slow rising bell
          playOrgan(ctx, b.music, t, mtof(38), secPerBar * 1.02, { level: 0.06 });
          if (bar >= 1) {
            playBell(ctx, b.music, t + secPerBeat * 1, mtof(74 + bar * 2), 3.0, { level: 0.04 });
          }
          if (bar === 3) {
            // Lead-in chord
            for (const m of c) playOrgan(ctx, b.music, t + secPerBeat * 2, mtof(m), secPerBeat * 2, { level: 0.04 });
          }
        },
      },
      {
        name: "A",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, chordIndex }) => {
          for (const m of c) playOrgan(ctx, b.music, t, mtof(m), secPerBar * 1.02, { level: 0.045 });
          playOrgan(ctx, b.music, t, mtof(c[0]! - 12), secPerBar * 1.02, { level: 0.06 });
          if (bar % 4 === 0) playBell(ctx, b.music, t, mtof(74), 3.0, { level: 0.05 });
          // Hymnal melody — composed for each chord, one note per beat
          if (bar >= 4) {
            const melodies: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
              [[74, 1], [76, 1], [78, 1], [74, 1]],   // D E F# D over Dmaj
              [[73, 1], [76, 1], [73, 1], [69, 1]],   // C# E C# A over A
              [[71, 1], [74, 1], [73, 1], [71, 1]],   // B D C# B over Bm
              [[71, 1], [74, 1], [76, 1], [74, 1]],   // B D E D over G
            ];
            playPhrase(ctx, b.music, playOrgan, t, melodies[chordIndex]!, secPerBeat, { level: 0.05 });
          }
        },
      },
      {
        name: "B",
        bars: 8,
        progression: B_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, chordIndex }) => {
          for (const m of c) playOrgan(ctx, b.music, t, mtof(m), secPerBar * 1.02, { level: 0.045 });
          playOrgan(ctx, b.music, t, mtof(c[0]! - 12), secPerBar * 1.02, { level: 0.06 });
          // Mallet descant — counter-melody above the organ
          const melodies: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
            [[83, 1], [81, 1], [79, 1], [76, 1]],
            [[81, 1], [78, 1], [76, 1], [73, 1]],
            [[78, 1], [81, 1], [83, 1], [86, 1]],
            [[83, 1], [81, 1], [78, 1], [74, 1]],
          ];
          playPhrase(ctx, b.music, playMallet, t, melodies[chordIndex]!, secPerBeat, { level: 0.045 });
          if (bar % 2 === 0) playBell(ctx, b.music, t + secPerBeat * 2.5, mtof(c[2]! + 12), 2.4, { level: 0.045 });
        },
      },
      {
        name: "A'",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, chordIndex }) => {
          for (const m of c) playOrgan(ctx, b.music, t, mtof(m), secPerBar * 1.02, { level: 0.05 });
          playOrgan(ctx, b.music, t, mtof(c[0]! - 12), secPerBar * 1.02, { level: 0.07 });
          if (bar % 2 === 0) playBell(ctx, b.music, t, mtof(74), 3.0, { level: 0.05 });
          // Hymnal melody octave higher
          const melodies: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
            [[86, 1], [88, 1], [90, 1], [86, 1]],
            [[85, 1], [88, 1], [85, 1], [81, 1]],
            [[83, 1], [86, 1], [85, 1], [83, 1]],
            [[83, 1], [86, 1], [88, 1], [86, 1]],
          ];
          playPhrase(ctx, b.music, playOrgan, t, melodies[chordIndex]!, secPerBeat, { level: 0.04 });
        },
      },
      {
        name: "outro",
        bars: 8,
        progression: [A_PROG[0]!, A_PROG[3]!, A_PROG[0]!, A_PROG[0]!, A_PROG[0]!, A_PROG[0]!, A_PROG[0]!, A_PROG[0]!],
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          // Grand tag — slow plagal cadence
          for (const m of c) playOrgan(ctx, b.music, t, mtof(m), secPerBar * 1.05, { level: 0.05 });
          playOrgan(ctx, b.music, t, mtof(c[0]! - 12), secPerBar * 1.05, { level: 0.07 });
          if (bar === 0 || bar === 4) playBell(ctx, b.music, t, mtof(74), 4.0, { level: 0.06 });
          if (bar === 7) {
            // Grand final chord
            playBell(ctx, b.music, t, mtof(86), 5.0, { level: 0.06 });
            playBell(ctx, b.music, t, mtof(81), 5.0, { level: 0.05, pan: -0.4 });
            playBell(ctx, b.music, t, mtof(78), 5.0, { level: 0.04, pan: 0.4 });
          }
        },
      },
    ],
  };
})();

// ---------------------------------------------------------------------------
// 12. Skyline Pulse — driving, modern rush-hour 2
// ---------------------------------------------------------------------------
const SKYLINE_PULSE: Track = (() => {
  // Bm — G — D — A
  const A_PROG = [
    [59, 62, 66, 71], [55, 59, 62, 67], [50, 54, 57, 62], [57, 61, 64, 69],
  ];
  // Em — Bm — G — D
  const B_PROG = [
    [52, 55, 59, 64], [59, 62, 66, 71], [55, 59, 62, 67], [50, 54, 57, 62],
  ];
  return {
    id: "skyline-pulse",
    title: "Skyline Pulse",
    mood: "rush",
    bpm: 128,
    tags: ["weekday", "busy"],
    blurb: "16tel-Hi-Hat, Stadtfluchten zur Sonnenwende.",
    sections: [
      {
        name: "intro",
        bars: 4,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.025, brightness: 1.2 });
          if (bar >= 1) {
            for (let i = 0; i < 4; i++) {
              playKick(ctx, b.drum, t + i * secPerBeat, { level: 0.18 + bar * 0.04 });
            }
          }
          if (bar >= 2) {
            for (let i = 0; i < 8; i++) {
              playHat(ctx, b.drum, t + i * secPerBeat * 0.5, { level: 0.04 });
            }
          }
          if (bar === 3) {
            // Snare crescendo into A
            for (let i = 0; i < 4; i++) {
              playSnare(ctx, b.drum, t + secPerBeat * 3 + i * secPerBeat * 0.25, { level: 0.08 + i * 0.04 });
            }
          }
        },
      },
      {
        name: "A",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, chordIndex }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.03, brightness: 1.2 });
          const root = c[0]! - 24;
          for (let i = 0; i < 4; i++) {
            playBass(ctx, b.music, t + i * secPerBeat, mtof(root), secPerBeat * 0.9, { level: 0.13, punchy: true });
          }
          // Kick: 1, 1.75, 2.5, 3.5
          playKick(ctx, b.drum, t, { level: 0.3 });
          playKick(ctx, b.drum, t + secPerBeat * 1.75, { level: 0.22 });
          playKick(ctx, b.drum, t + secPerBeat * 2.5, { level: 0.3 });
          playKick(ctx, b.drum, t + secPerBeat * 3.5, { level: 0.22 });
          playSnare(ctx, b.drum, t + secPerBeat, { level: 0.16 });
          playSnare(ctx, b.drum, t + secPerBeat * 3, { level: 0.16 });
          for (let i = 0; i < 16; i++) {
            const lvl = i % 4 === 0 ? 0.06 : 0.035;
            playHat(ctx, b.drum, t + i * secPerBeat * 0.25, { level: lvl, open: i === 14 });
          }
          // Lead motif on bars 4-7
          if (bar >= 4) {
            const motif = [c[2]! + 12, c[3]! + 12, c[2]! + 12, c[1]! + 12];
            for (let i = 0; i < motif.length; i++) {
              playLead(ctx, b.music, t + i * secPerBeat, mtof(motif[i]!), secPerBeat * 0.9, { level: 0.055 });
            }
          }
        },
      },
      {
        name: "B",
        bars: 8,
        progression: B_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.034, brightness: 1.3 });
          // Half-time feel
          playKick(ctx, b.drum, t, { level: 0.32 });
          playKick(ctx, b.drum, t + secPerBeat * 2, { level: 0.28 });
          playSnare(ctx, b.drum, t + secPerBeat * 2, { level: 0.18 });
          for (let i = 0; i < 8; i++) {
            playHat(ctx, b.drum, t + i * secPerBeat * 0.5, { level: 0.04 });
          }
          const root = c[0]! - 24;
          for (let i = 0; i < 4; i++) {
            playBass(ctx, b.music, t + i * secPerBeat, mtof(root), secPerBeat * 0.9, { level: 0.13, punchy: true });
          }
          // Sustained lead — soaring
          const phrases: Array<Array<[number | null, number]>> = [
            [[c[0]! + 12, 1], [c[0]! + 14, 1], [c[0]! + 16, 2]],
            [[c[0]! + 19, 1], [c[0]! + 16, 1], [c[0]! + 14, 2]],
            [[c[0]! + 12, 0.5], [c[0]! + 14, 0.5], [c[0]! + 16, 1], [c[0]! + 19, 2]],
            [[c[0]! + 17, 1], [c[0]! + 16, 1], [c[0]! + 12, 2]],
          ];
          playPhrase(ctx, b.music, playLead, t + secPerBeat * 0.5, phrases[bar % 4]!, secPerBeat, { level: 0.06, vibrato: 8 });
        },
      },
      {
        name: "A'",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.032, brightness: 1.2 });
          const root = c[0]! - 24;
          for (let i = 0; i < 8; i++) {
            const lvl = i % 2 === 0 ? 0.13 : 0.08;
            playBass(ctx, b.music, t + i * secPerBeat * 0.5, mtof(root), secPerBeat * 0.45, { level: lvl, punchy: true });
          }
          playKick(ctx, b.drum, t, { level: 0.32 });
          playKick(ctx, b.drum, t + secPerBeat * 1.75, { level: 0.24 });
          playKick(ctx, b.drum, t + secPerBeat * 2.5, { level: 0.32 });
          playKick(ctx, b.drum, t + secPerBeat * 3.5, { level: 0.24 });
          playSnare(ctx, b.drum, t + secPerBeat, { level: 0.18 });
          playSnare(ctx, b.drum, t + secPerBeat * 3, { level: 0.18 });
          for (let i = 0; i < 16; i++) {
            playHat(ctx, b.drum, t + i * secPerBeat * 0.25, {
              level: i % 4 === 0 ? 0.07 : 0.04, open: i === 14,
            });
          }
          // Both lead AND counter-pluck
          const motif = [c[2]! + 12, c[3]! + 12, c[2]! + 12, c[1]! + 12];
          for (let i = 0; i < motif.length; i++) {
            playLead(ctx, b.music, t + i * secPerBeat, mtof(motif[i]!), secPerBeat * 0.9, { level: 0.05 });
          }
          if (bar % 2 === 1) {
            const counter = [c[0]! + 19, c[1]! + 19, c[2]! + 19, c[3]! + 19];
            for (let i = 0; i < counter.length; i++) {
              playPluck(ctx, b.music, t + i * secPerBeat + secPerBeat * 0.5, mtof(counter[i]!), secPerBeat * 0.4, { level: 0.04 });
            }
          }
        },
      },
      {
        name: "outro",
        bars: 4,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.034, brightness: 1.1 });
          const root = c[0]! - 24;
          for (let i = 0; i < 4; i++) {
            playBass(ctx, b.music, t + i * secPerBeat, mtof(root), secPerBeat * 0.9, { level: 0.12, punchy: true });
          }
          if (bar < 3) {
            playKick(ctx, b.drum, t, { level: 0.3 });
            playKick(ctx, b.drum, t + secPerBeat * 2, { level: 0.28 });
            playSnare(ctx, b.drum, t + secPerBeat, { level: 0.16 });
            playSnare(ctx, b.drum, t + secPerBeat * 3, { level: 0.16 });
          }
          if (bar === 3) {
            playKick(ctx, b.drum, t, { level: 0.34 });
            for (const m of c) playPad(ctx, b.music, t, mtof(m), secPerBar * 1.4, { level: 0.05 });
          }
        },
      },
    ],
  };
})();

// ---------------------------------------------------------------------------
// 13. Twilight Lounge — jazz, evening
// ---------------------------------------------------------------------------
const TWILIGHT_LOUNGE: Track = (() => {
  // Cm7 — Fm7 — Bb7 — Ebmaj7  (jazz cycle)
  const A_PROG = [
    [60, 63, 67, 70], [53, 56, 60, 63], [58, 62, 65, 68], [51, 55, 58, 62],
  ];
  // Abmaj7 — Dm7b5 — G7 — Cm7  (turnaround)
  const B_PROG = [
    [56, 60, 63, 67], [50, 53, 56, 60], [55, 59, 62, 65], [60, 63, 67, 70],
  ];
  return {
    id: "twilight-lounge",
    title: "Twilight Lounge",
    mood: "jazz",
    bpm: 92,
    tags: ["evening", "vibe:bohemian", "lounge"],
    blurb: "Sechs Akkorde, ein Cocktail, draußen schaltet die Stadt das Licht.",
    sections: [
      {
        name: "intro",
        bars: 4,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, rand }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.028, brightness: 0.9 });
          // Walking bass alone first 2 bars
          walkingBass(ctx, b.music, t, c, secPerBeat, rand, { level: 0.13 });
          if (bar >= 2) {
            brushedKit(ctx, b.drum, t, secPerBeat, { snare: 0.04 });
            rhodesComp(ctx, b.music, t, c.slice(1), [0], secPerBeat, { level: 0.04, durBeats: 2.0 });
          }
        },
      },
      {
        name: "A",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, chordIndex, rand }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.03, brightness: 0.95 });
          rhodesComp(ctx, b.music, t, c.slice(1), [0, 2.5], secPerBeat, { level: 0.045 });
          walkingBass(ctx, b.music, t, c, secPerBeat, rand, { level: 0.13 });
          brushedKit(ctx, b.drum, t, secPerBeat, { snare: 0.05, hat: 0.04 });
          // Composed jazz lead — flute, second half
          if (bar >= 4) {
            const root = c[0]!;
            const phrases: Array<Array<[number | null, number]>> = [
              [[root + 12, 1], [root + 15, 0.5], [root + 17, 0.5], [root + 15, 1], [root + 12, 1]],
              [[root + 15, 0.5], [root + 14, 0.5], [root + 12, 1], [root + 10, 2]],
              [[root + 14, 0.5], [root + 17, 0.5], [root + 15, 1], [root + 12, 2]],
              [[root + 12, 1], [root + 11, 1], [root + 9, 2]],
            ];
            playPhrase(ctx, b.music, playFlute, t + secPerBeat * 0.5, phrases[chordIndex]!, secPerBeat, { level: 0.06 });
          }
        },
      },
      {
        name: "B",
        bars: 8,
        progression: B_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, chordIndex, rand }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.032, brightness: 1.0 });
          rhodesComp(ctx, b.music, t, c.slice(1), [0, 1.5, 2.5, 3.5], secPerBeat, { level: 0.04, durBeats: 0.8 });
          walkingBass(ctx, b.music, t, c, secPerBeat, rand, { level: 0.13 });
          brushedKit(ctx, b.drum, t, secPerBeat, { snare: 0.06, hat: 0.045 });
          // Flute climbs through the turnaround
          const root = c[0]!;
          const phrases: Array<Array<[number | null, number]>> = [
            [[root + 12, 1.5], [root + 14, 0.5], [root + 16, 1], [root + 14, 1]],
            [[root + 17, 1], [root + 15, 1], [root + 12, 2]],
            [[root + 14, 0.5], [root + 17, 0.5], [root + 19, 1], [root + 17, 2]],
            [[root + 15, 1], [root + 12, 1], [root + 10, 1], [root + 7, 1]],
          ];
          playPhrase(ctx, b.music, playFlute, t + secPerBeat * 0.5, phrases[bar % 4]!, secPerBeat, { level: 0.06 });
        },
      },
      {
        name: "A'",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, chordIndex, rand }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.032, brightness: 0.95 });
          rhodesComp(ctx, b.music, t, c.slice(1), [0, 1.5, 2.5], secPerBeat, { level: 0.045, durBeats: 1.0 });
          walkingBass(ctx, b.music, t, c, secPerBeat, rand, { level: 0.13 });
          brushedKit(ctx, b.drum, t, secPerBeat, { snare: 0.06, hat: 0.045 });
          // Flute melody — same A_MEL but octave higher and rhythmically denser
          const root = c[0]!;
          const phrases: Array<Array<[number | null, number]>> = [
            [[root + 24, 0.5], [root + 27, 0.5], [root + 29, 1], [root + 27, 1], [root + 24, 1]],
            [[root + 27, 0.5], [root + 26, 0.5], [root + 24, 1], [root + 22, 2]],
            [[root + 26, 0.5], [root + 29, 0.5], [root + 27, 1], [root + 24, 2]],
            [[root + 24, 1], [root + 23, 1], [root + 21, 2]],
          ];
          playPhrase(ctx, b.music, playFlute, t + secPerBeat * 0.5, phrases[chordIndex]!, secPerBeat, { level: 0.055 });
          if (bar === 7) {
            playRimshot(ctx, b.drum, t + secPerBeat * 3.25, { level: 0.08 });
            playRimshot(ctx, b.drum, t + secPerBeat * 3.75, { level: 0.1 });
          }
        },
      },
      {
        name: "outro",
        bars: 4,
        progression: [B_PROG[1]!, B_PROG[2]!, A_PROG[0]!, A_PROG[0]!],
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, rand }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.032, brightness: 0.9 });
          rhodesComp(ctx, b.music, t, c.slice(1), [0], secPerBeat, { level: 0.05, durBeats: 3.5 });
          walkingBass(ctx, b.music, t, c, secPerBeat, rand, { level: 0.12 });
          if (bar < 3) brushedKit(ctx, b.drum, t, secPerBeat, { snare: 0.04 });
          if (bar === 3) {
            playSnare(ctx, b.drum, t, { brushed: true, level: 0.07 });
            for (const m of c) playRhodes(ctx, b.music, t, mtof(m), secPerBar * 1.5, { level: 0.06 });
          }
        },
      },
    ],
  };
})();

// ---------------------------------------------------------------------------
// 14. Zenith Drift — deep night ambient
// ---------------------------------------------------------------------------
const ZENITH_DRIFT: Track = (() => {
  // F#m9 — Em9 — Bm9 — A6
  const A_PROG = [
    [54, 57, 61, 64, 68], [52, 55, 59, 62, 66], [47, 50, 54, 57, 61], [45, 49, 52, 57],
  ];
  // Dmaj7 — A6 — Em9 — F#m9
  const B_PROG = [
    [50, 54, 57, 61], [45, 49, 52, 57], [52, 55, 59, 62, 66], [54, 57, 61, 64, 68],
  ];
  return {
    id: "zenith-drift",
    title: "Zenith Drift",
    mood: "night",
    bpm: 56,
    tags: ["night", "deep", "ambient"],
    blurb: "Sterne über dem Penthouse, Pads atmen langsam.",
    sections: [
      {
        name: "intro",
        bars: 4,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.04, brightness: 0.5 });
          playPad(ctx, b.music, t, mtof(c[0]! - 12), secPerBar, { level: 0.05, brightness: 0.4 });
        },
      },
      {
        name: "A",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, rand }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.04, brightness: 0.6 });
          playPad(ctx, b.music, t, mtof(c[0]! - 12), secPerBar, { level: 0.05, brightness: 0.4 });
          // Drifting bell melody — composed sequence over 8 bars
          const phraseNotes = [73, 76, 78, 73, 71, 73, 78, 81];
          if (bar % 2 === 0) {
            const m = phraseNotes[bar]!;
            playBell(ctx, b.music, t + secPerBar * 0.4, mtof(m), 4.0, {
              level: 0.045, pan: bar % 4 === 0 ? -0.5 : 0.5,
            });
          }
        },
      },
      {
        name: "B",
        bars: 8,
        progression: B_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.045, brightness: 0.7 });
          playPad(ctx, b.music, t, mtof(c[0]! - 12), secPerBar, { level: 0.05, brightness: 0.45 });
          // Flute breath — extremely slow melody
          const phraseNotes = [78, 81, 78, 74, 73, 74, 78, 81];
          const m = phraseNotes[bar]!;
          playFlute(ctx, b.music, t + secPerBeat * 0.5, mtof(m), secPerBeat * 3.0, { level: 0.05 });
          if (bar === 3) {
            playBell(ctx, b.music, t + secPerBar * 0.6, mtof(85), 4.5, { level: 0.045, pan: 0.6 });
          }
        },
      },
      {
        name: "A'",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, rand }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.045, brightness: 0.65 });
          playPad(ctx, b.music, t, mtof(c[0]! - 12), secPerBar, { level: 0.05, brightness: 0.4 });
          // Both bell + flute in counterpoint
          const bellNotes = [73, 76, 78, 81, 78, 76, 74, 73];
          const fluteNotes = [85, 83, 81, 78, 76, 78, 81, 85];
          if (bar % 2 === 0) {
            playBell(ctx, b.music, t + secPerBar * 0.3, mtof(bellNotes[bar]!), 4.0, {
              level: 0.04, pan: -0.5,
            });
          }
          playFlute(ctx, b.music, t + secPerBeat * 1, mtof(fluteNotes[bar]!), secPerBeat * 2.5, { level: 0.04 });
        },
      },
      {
        name: "outro",
        bars: 4,
        progression: [A_PROG[1]!, A_PROG[3]!, A_PROG[0]!, A_PROG[0]!],
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar, { level: 0.04, brightness: 0.5 });
          playPad(ctx, b.music, t, mtof(c[0]! - 12), secPerBar, { level: 0.05, brightness: 0.35 });
          if (bar === 3) {
            playBell(ctx, b.music, t, mtof(73), 6.0, { level: 0.045 });
            playBell(ctx, b.music, t + 1.2, mtof(78), 6.0, { level: 0.04, pan: 0.5 });
          }
        },
      },
    ],
  };
})();

// ---------------------------------------------------------------------------
// 15. Crystal Atrium — slow, sparkling ambient
// ---------------------------------------------------------------------------
const CRYSTAL_ATRIUM: Track = (() => {
  // Abmaj7 ↔ Cm7
  const A_PROG = [
    [56, 60, 63, 67], [60, 63, 67, 70],
  ];
  // Fm9 — Bbmaj7
  const B_PROG = [
    [53, 56, 60, 63, 67], [58, 62, 65, 69],
  ];
  return {
    id: "crystal-atrium",
    title: "Crystal Atrium",
    mood: "ambient",
    bpm: 68,
    tags: ["day", "calm", "minimal"],
    blurb: "Glasskulptur im Atrium, Töne wie Tropfen auf Stein.",
    sections: [
      {
        name: "intro",
        bars: 4,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar * 1.1, { level: 0.045, brightness: 1.0 });
          if (bar === 1) playBell(ctx, b.music, t, mtof(72), 4.5, { level: 0.05 });
          if (bar === 3) playBell(ctx, b.music, t, mtof(75), 4.5, { level: 0.05, pan: 0.5 });
        },
      },
      {
        name: "A",
        bars: 16,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, rand }) => {
          padChord(ctx, b.music, t, c, secPerBar * 1.1, { level: 0.045, brightness: 1.0 });
          // Random bell drops at non-grid times — eno-style
          const drops = 2 + Math.floor(rand() * 2);
          for (let i = 0; i < drops; i++) {
            const m = c[Math.floor(rand() * c.length)]! + (rand() > 0.5 ? 12 : 24);
            playBell(ctx, b.music, t + rand() * secPerBar, mtof(m), 2.2 + rand() * 1.5, {
              level: 0.04 + rand() * 0.02, pan: (rand() - 0.5) * 0.9,
            });
          }
        },
      },
      {
        name: "B",
        bars: 8,
        progression: B_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, rand }) => {
          padChord(ctx, b.music, t, c, secPerBar * 1.1, { level: 0.05, brightness: 1.05 });
          // Marimba motif introduces rhythm
          const arp = [c[0]!, c[2]!, c[3]!, c[2]!];
          for (let i = 0; i < arp.length; i++) {
            playMarimba(ctx, b.music, t + i * secPerBeat * 0.85, mtof(arp[i]! + 12), secPerBeat * 0.7, {
              level: 0.045, pan: i % 2 === 0 ? -0.4 : 0.4,
            });
          }
          if (bar % 2 === 1) {
            const m = c[c.length - 1]! + 12;
            playBell(ctx, b.music, t + secPerBeat * 1.5, mtof(m), 3.0, { level: 0.045 });
          }
        },
      },
      {
        name: "A'",
        bars: 16,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar, rand }) => {
          padChord(ctx, b.music, t, c, secPerBar * 1.1, { level: 0.045, brightness: 1.05 });
          // More bell drops + occasional marimba
          const drops = 3 + Math.floor(rand() * 2);
          for (let i = 0; i < drops; i++) {
            const m = c[Math.floor(rand() * c.length)]! + (rand() > 0.5 ? 12 : 24);
            playBell(ctx, b.music, t + rand() * secPerBar, mtof(m), 2.2 + rand() * 1.5, {
              level: 0.04 + rand() * 0.02, pan: (rand() - 0.5) * 0.9,
            });
          }
          if (bar % 4 === 2) {
            const arp = [c[0]!, c[2]!, c[3]!];
            for (let i = 0; i < arp.length; i++) {
              playMarimba(ctx, b.music, t + i * secPerBeat * 0.85, mtof(arp[i]! + 12), secPerBeat * 0.7, {
                level: 0.04, pan: 0.3,
              });
            }
          }
        },
      },
      {
        name: "outro",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, bar, rand }) => {
          padChord(ctx, b.music, t, c, secPerBar * 1.1, { level: 0.045, brightness: 0.95 });
          if (bar % 2 === 0) {
            const m = c[Math.floor(rand() * c.length)]! + 12;
            playBell(ctx, b.music, t + rand() * secPerBar * 0.5, mtof(m), 4.5, {
              level: 0.045, pan: (rand() - 0.5) * 0.8,
            });
          }
        },
      },
    ],
  };
})();

// ---------------------------------------------------------------------------
// 16. Crisis Pulse — urgent, tense (fire / blackout / storm)
// ---------------------------------------------------------------------------
const CRISIS_PULSE: Track = (() => {
  // Dm — Bb — F — Gm
  const A_PROG = [
    [50, 53, 57], [58, 62, 65], [53, 57, 60], [55, 58, 62],
  ];
  // Am — Em — Dm — A7
  const B_PROG = [
    [57, 60, 64], [52, 55, 59], [50, 53, 57], [57, 61, 64],
  ];
  return {
    id: "crisis-pulse",
    title: "Crisis Pulse",
    mood: "tense",
    bpm: 132,
    tags: ["event:fire", "event:blackout", "event:storm", "urgent"],
    blurb: "Pulsierende Sirenen, Hektik in den Korridoren.",
    sections: [
      {
        name: "intro",
        bars: 2,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar * 0.95, { level: 0.03, brightness: 1.4 });
          // Snare crescendo
          for (let i = 0; i < 8; i++) {
            playSnare(ctx, b.drum, t + i * secPerBeat * 0.5, { level: 0.06 + i * 0.02 + bar * 0.02 });
          }
        },
      },
      {
        name: "A",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar * 0.95, { level: 0.035, brightness: 1.3 });
          const root = c[0]! - 24;
          for (let i = 0; i < 8; i++) {
            playBass(ctx, b.music, t + i * secPerBeat * 0.5, mtof(root), secPerBeat * 0.45, { level: 0.13, punchy: true });
          }
          for (let i = 0; i < 4; i++) playKick(ctx, b.drum, t + i * secPerBeat, { level: 0.3 });
          playSnare(ctx, b.drum, t + secPerBeat, { level: 0.18 });
          playSnare(ctx, b.drum, t + secPerBeat * 3, { level: 0.18 });
          for (let i = 0; i < 16; i++) {
            playHat(ctx, b.drum, t + i * secPerBeat * 0.25, { level: i % 4 === 0 ? 0.05 : 0.03 });
          }
          if (bar % 2 === 1) {
            // Alarm motif — tritone
            const motif = [c[0]! + 12, c[0]! + 18, c[0]! + 12, c[0]! + 18];
            for (let i = 0; i < motif.length; i++) {
              playLead(ctx, b.music, t + i * secPerBeat, mtof(motif[i]!), secPerBeat * 0.9, {
                level: 0.05, vibrato: 12,
              });
            }
          }
        },
      },
      {
        name: "B",
        bars: 8,
        progression: B_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar * 0.95, { level: 0.035, brightness: 1.4 });
          const root = c[0]! - 24;
          for (let i = 0; i < 8; i++) {
            playBass(ctx, b.music, t + i * secPerBeat * 0.5, mtof(root), secPerBeat * 0.45, { level: 0.13, punchy: true });
          }
          for (let i = 0; i < 4; i++) playKick(ctx, b.drum, t + i * secPerBeat, { level: 0.32 });
          playSnare(ctx, b.drum, t + secPerBeat, { level: 0.2 });
          playSnare(ctx, b.drum, t + secPerBeat * 3, { level: 0.2 });
          // Sustained alarm — swirling
          const root2 = c[0]!;
          const phrases: Array<Array<[number | null, number]>> = [
            [[root2 + 12, 1], [root2 + 15, 1], [root2 + 12, 1], [root2 + 18, 1]],
            [[root2 + 18, 0.5], [root2 + 15, 0.5], [root2 + 12, 1], [root2 + 18, 2]],
          ];
          playPhrase(ctx, b.music, playLead, t, phrases[bar % 2]!, secPerBeat, { level: 0.055, vibrato: 14 });
          for (let i = 0; i < 16; i++) {
            playHat(ctx, b.drum, t + i * secPerBeat * 0.25, { level: i % 2 === 0 ? 0.05 : 0.03 });
          }
        },
      },
      {
        name: "A'",
        bars: 8,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar * 0.95, { level: 0.038, brightness: 1.4 });
          const root = c[0]! - 24;
          for (let i = 0; i < 8; i++) {
            playBass(ctx, b.music, t + i * secPerBeat * 0.5, mtof(root), secPerBeat * 0.45, { level: 0.14, punchy: true });
          }
          for (let i = 0; i < 4; i++) playKick(ctx, b.drum, t + i * secPerBeat, { level: 0.32 });
          playSnare(ctx, b.drum, t + secPerBeat, { level: 0.2 });
          playSnare(ctx, b.drum, t + secPerBeat * 3, { level: 0.2 });
          for (let i = 0; i < 16; i++) {
            playHat(ctx, b.drum, t + i * secPerBeat * 0.25, { level: i % 4 === 0 ? 0.06 : 0.035 });
          }
          // Alarm motif every bar now
          const motif = [c[0]! + 12, c[0]! + 18, c[0]! + 12, c[0]! + 18];
          for (let i = 0; i < motif.length; i++) {
            playLead(ctx, b.music, t + i * secPerBeat, mtof(motif[i]!), secPerBeat * 0.9, {
              level: 0.06, vibrato: 14,
            });
          }
        },
      },
      {
        name: "outro",
        bars: 4,
        progression: A_PROG,
        render: ({ ctx, busses: b, startAt: t, chord: c, secPerBar, secPerBeat, bar }) => {
          padChord(ctx, b.music, t, c, secPerBar * 0.95, { level: 0.035, brightness: 1.3 });
          const root = c[0]! - 24;
          for (let i = 0; i < 4; i++) {
            playBass(ctx, b.music, t + i * secPerBeat, mtof(root), secPerBeat * 0.9, { level: 0.13, punchy: true });
          }
          if (bar < 3) {
            for (let i = 0; i < 4; i++) playKick(ctx, b.drum, t + i * secPerBeat, { level: 0.3 - bar * 0.05 });
          }
          if (bar === 3) {
            playKick(ctx, b.drum, t, { level: 0.32 });
            playSnare(ctx, b.drum, t, { level: 0.18 });
          }
        },
      },
    ],
  };
})();

// ---------------------------------------------------------------------------
// Track registry
// ---------------------------------------------------------------------------
export const TRACKS: Track[] = [
  LOBBY_SUNRISE,
  BOULEVARD_BRUNCH,
  ATRIUM_GLOW,
  RUSH_HOUR,
  BOARDROOM_HUM,
  GARDEN_COURT,
  NEON_PROMENADE,
  DATACENTER_DRIFT,
  PENTHOUSE_VELVET,
  CONCRETE_BLOOM,
  CATHEDRAL_GLOW,
  SKYLINE_PULSE,
  TWILIGHT_LOUNGE,
  ZENITH_DRIFT,
  CRYSTAL_ATRIUM,
  CRISIS_PULSE,
];

export function trackById(id: string): Track | undefined {
  return TRACKS.find((t) => t.id === id);
}

/** Per-track + per-section + per-bar deterministic seed — used by the engine. */
export function makeBarRng(trackId: string, sectionName: string, bar: number): () => number {
  return rng(hashStr(trackId + ":" + sectionName) ^ (bar * 0x9e3779b1));
}
