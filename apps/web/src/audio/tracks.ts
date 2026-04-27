/**
 * Track library for the procedural music engine.
 *
 * A "track" is a pure data structure with an `arrangeBar()` function that
 * schedules WebAudio events for one bar of music. The engine drives playback:
 * it advances the bar counter, calls `arrangeBar()` for each upcoming bar
 * inside a lookahead window, and crossfades to a new track when the
 * `durationSec` budget has elapsed.
 *
 * Tracks are designed to be 2–3 minutes long and span a wide stylistic range,
 * from minimalist marimba phasing to synthwave to jazz lounge to pipe-organ
 * cathedral. Adaptive selection is driven by `mood` and `tags`:
 *   - `mood` is the dominant emotional fit (used as the primary filter).
 *   - `tags` express secondary affinities (`weekend`, `night`, `vibe:luxe`, …).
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

export interface Track {
  id: string;
  title: string;
  mood: TrackMood;
  /** Target playthrough length in seconds (engine fades after this). */
  durationSec: number;
  bpm: number;
  /** Free-form descriptors for adaptive selection. */
  tags?: string[];
  /** Optional one-line description shown in the HUD on hover. */
  blurb?: string;
  /** Arrange one bar of music. Bar is 0-based per playthrough. */
  arrangeBar: (
    ctx: AudioContext,
    busses: TrackBusses,
    startAt: number,
    bar: number,
    secondsPerBar: number,
  ) => void;
}

// ---------------------------------------------------------------------------
// Per-bar deterministic RNG so melodies vary but replay identically.
// ---------------------------------------------------------------------------
function rng(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Chord helper — given a list of MIDI offsets, return Hz for each.
// ---------------------------------------------------------------------------
function chord(rootMidi: number, offsets: number[]): number[] {
  return offsets.map((o) => mtof(rootMidi + o));
}

// ---------------------------------------------------------------------------
// 1. Lobby Sunrise — bright, optimistic, morning
// ---------------------------------------------------------------------------
const LOBBY_SUNRISE: Track = {
  id: "lobby-sunrise",
  title: "Lobby Sunrise",
  mood: "morning",
  bpm: 84,
  durationSec: 168,
  tags: ["morning", "weekday", "bright"],
  blurb: "Erstes Licht, warme Foyerlampen, der Tag beginnt sanft.",
  arrangeBar(ctx, b, t, bar, secPerBar) {
    // Cmaj7 — Fmaj7 — Am7 — G7sus4
    const progression = [
      [60, 64, 67, 71], // Cmaj7: C E G B
      [65, 69, 72, 76], // Fmaj7: F A C E
      [57, 60, 64, 67], // Am7: A C E G
      [55, 60, 62, 65], // G7sus4: G C D F
    ];
    const c = progression[bar % progression.length]!;
    for (const m of c) {
      playPad(ctx, b.music, t, mtof(m), secPerBar, { level: 0.04, brightness: 1.2 });
    }
    // Sub-bass on root each bar
    playBass(ctx, b.music, t, mtof(c[0]! - 24), secPerBar * 0.95, { level: 0.13 });
    // Sparkly bell motif: 3 notes per bar, scaled to chord tones one octave up
    const r = rng(bar * 7919);
    const beat = secPerBar / 4;
    for (let i = 0; i < 3; i++) {
      if (r() > 0.35) {
        const noteMidi = c[Math.floor(r() * c.length)]! + 12;
        playBell(ctx, b.music, t + i * beat * 1.3, mtof(noteMidi), 1.4, {
          level: 0.05 + r() * 0.02,
          pan: (r() - 0.5) * 0.6,
        });
      }
    }
    // Soft brushed pulse on beats 2 and 4
    playSnare(ctx, b.drum, t + beat * 1, { brushed: true, level: 0.05 });
    playSnare(ctx, b.drum, t + beat * 3, { brushed: true, level: 0.05 });
    playHat(ctx, b.drum, t + beat * 0.5, { level: 0.025 });
    playHat(ctx, b.drum, t + beat * 2.5, { level: 0.025 });
  },
};

// ---------------------------------------------------------------------------
// 2. Boulevard Brunch — bossa-tinged, weekend
// ---------------------------------------------------------------------------
const BOULEVARD_BRUNCH: Track = {
  id: "boulevard-brunch",
  title: "Boulevard Brunch",
  mood: "weekend",
  bpm: 96,
  durationSec: 156,
  tags: ["weekend", "day", "lounge"],
  blurb: "Spätes Frühstück mit Rhodes-Akkorden und Brushed-Becken.",
  arrangeBar(ctx, b, t, bar, secPerBar) {
    // Dm7 — G7 — Cmaj7 — A7  (ii–V–I–VI of C)
    const progression = [
      [62, 65, 69, 72], // Dm7
      [55, 59, 62, 65], // G7 (lower G)
      [60, 64, 67, 71], // Cmaj7
      [57, 61, 64, 67], // A7
    ];
    const c = progression[bar % progression.length]!;
    // Rhodes block-chord on beat 1 + 3 ("comp")
    const beat = secPerBar / 4;
    for (const m of c) {
      playRhodes(ctx, b.music, t + beat * 0, mtof(m), beat * 1.6, { level: 0.05 });
      playRhodes(ctx, b.music, t + beat * 2.5, mtof(m), beat * 1.4, { level: 0.04 });
    }
    // Walking upright bass: root → 5 → root+oct → 3
    const root = c[0]! - 12;
    const walk = [root, root + 7, root + 12, root + 4];
    for (let i = 0; i < 4; i++) {
      playUpright(ctx, b.music, t + i * beat, mtof(walk[i]!), beat * 0.95, { level: 0.13 });
    }
    // Brushed snare + hats — bossa pattern
    playHat(ctx, b.drum, t + beat * 0.5, { level: 0.04 });
    playHat(ctx, b.drum, t + beat * 1.5, { level: 0.04 });
    playHat(ctx, b.drum, t + beat * 2.5, { level: 0.04 });
    playHat(ctx, b.drum, t + beat * 3.5, { level: 0.04 });
    playSnare(ctx, b.drum, t + beat * 1, { brushed: true, level: 0.06 });
    playSnare(ctx, b.drum, t + beat * 3, { brushed: true, level: 0.05 });
    playKick(ctx, b.drum, t, { soft: true, level: 0.16 });
    playKick(ctx, b.drum, t + beat * 2.5, { soft: true, level: 0.12 });
    // Sparse Rhodes melody high
    if (bar % 2 === 1) {
      const r = rng(bar * 21947);
      const targets = [c[1]! + 12, c[2]! + 12, c[3]! + 12];
      const noteAt = t + Math.floor(r() * 3) * beat;
      const m = targets[Math.floor(r() * targets.length)]!;
      playRhodes(ctx, b.music, noteAt, mtof(m), beat * 1.4, { level: 0.05 });
    }
  },
};

// ---------------------------------------------------------------------------
// 3. Atrium Glow — calm, slow, sparse
// ---------------------------------------------------------------------------
const ATRIUM_GLOW: Track = {
  id: "atrium-glow",
  title: "Atrium Glow",
  mood: "ambient",
  bpm: 72,
  durationSec: 174,
  tags: ["calm", "day", "minimal"],
  blurb: "Glasdach, schwebende Pads, gelegentliche Glocken.",
  arrangeBar(ctx, b, t, bar, secPerBar) {
    // Em9 — Am9 — Dmaj7 — Bm7
    const progression = [
      [52, 55, 59, 62, 66], // Em9
      [57, 60, 64, 67, 71], // Am9
      [50, 54, 57, 61], // Dmaj7
      [47, 50, 54, 57], // Bm7
    ];
    const c = progression[bar % progression.length]!;
    for (const m of c) {
      playPad(ctx, b.music, t, mtof(m), secPerBar, { level: 0.038, brightness: 0.85 });
    }
    playBass(ctx, b.music, t, mtof(c[0]! - 12), secPerBar * 0.95, { level: 0.1 });
    // Bell on bar 2 of each progression cycle
    if (bar % 4 === 1 || bar % 4 === 3) {
      const r = rng(bar * 13);
      const m = c[1 + Math.floor(r() * (c.length - 1))]! + 12;
      playBell(ctx, b.music, t + secPerBar * 0.4, mtof(m), 2.6, {
        level: 0.045,
        pan: (r() - 0.5) * 0.4,
      });
    }
  },
};

// ---------------------------------------------------------------------------
// 4. Rush Hour — driving, busy weekday
// ---------------------------------------------------------------------------
const RUSH_HOUR: Track = {
  id: "rush-hour",
  title: "Rush Hour",
  mood: "rush",
  bpm: 124,
  durationSec: 138,
  tags: ["weekday", "busy", "office"],
  blurb: "Aufzüge im Akkord, Fahrstuhltanz im Foyer.",
  arrangeBar(ctx, b, t, bar, secPerBar) {
    // Am — F — G — E (rhythm)
    const progression = [
      [57, 60, 64], // Am
      [53, 57, 60], // F
      [55, 59, 62], // G
      [52, 56, 59], // E
    ];
    const c = progression[bar % progression.length]!;
    for (const m of c) {
      playPad(ctx, b.music, t, mtof(m), secPerBar, { level: 0.035, brightness: 1 });
    }
    const beat = secPerBar / 4;
    const sixteenth = beat / 4;
    // Pulsing 16th-note bass on root
    const root = c[0]! - 24;
    for (let i = 0; i < 16; i++) {
      const lvl = i % 4 === 0 ? 0.13 : i % 2 === 0 ? 0.09 : 0.06;
      playBass(ctx, b.music, t + i * sixteenth, mtof(root), sixteenth * 0.9, {
        level: lvl,
        punchy: true,
      });
    }
    // Four-on-the-floor kick + offbeat hat
    for (let i = 0; i < 4; i++) {
      playKick(ctx, b.drum, t + i * beat, { level: 0.32 });
      playHat(ctx, b.drum, t + i * beat + beat / 2, { level: 0.07 });
      playHat(ctx, b.drum, t + i * beat + beat / 4, { level: 0.04 });
      playHat(ctx, b.drum, t + i * beat + (3 * beat) / 4, { level: 0.04 });
    }
    // Snare on 2 and 4
    playSnare(ctx, b.drum, t + beat, { level: 0.18 });
    playSnare(ctx, b.drum, t + beat * 3, { level: 0.18 });
    // Square-wave riff on bar 0,2 of each cycle
    if (bar % 2 === 0) {
      const r = rng(bar * 7);
      const motif = [c[0]! + 12, c[2]! + 12, c[1]! + 12, c[0]! + 19];
      for (let i = 0; i < motif.length; i++) {
        if (r() > 0.25) {
          playPluck(ctx, b.music, t + i * beat, mtof(motif[i]!), beat * 0.85, {
            level: 0.06,
          });
        }
      }
    }
  },
};

// ---------------------------------------------------------------------------
// 5. Boardroom Hum — corporate, calm, sophisticated
// ---------------------------------------------------------------------------
const BOARDROOM_HUM: Track = {
  id: "boardroom-hum",
  title: "Boardroom Hum",
  mood: "day",
  bpm: 86,
  durationSec: 162,
  tags: ["weekday", "vibe:corporate", "calm"],
  blurb: "Glaswände, gedämpfte Stimmen, ruhige Aussicht.",
  arrangeBar(ctx, b, t, bar, secPerBar) {
    // Bbmaj7 — Cm7 — Fm7 — Eb7
    const progression = [
      [58, 62, 65, 69], // Bbmaj7
      [60, 63, 67, 70], // Cm7
      [53, 56, 60, 63], // Fm7
      [51, 55, 58, 61], // Eb7
    ];
    const c = progression[bar % progression.length]!;
    for (const m of c) {
      playPad(ctx, b.music, t, mtof(m), secPerBar, { level: 0.035, brightness: 0.95 });
    }
    const beat = secPerBar / 4;
    // Rhodes comp on 1 and 3
    for (const m of c.slice(1)) {
      playRhodes(ctx, b.music, t + beat * 0.0, mtof(m), beat * 1.3, { level: 0.04 });
      playRhodes(ctx, b.music, t + beat * 2.5, mtof(m), beat * 1.0, { level: 0.035 });
    }
    // Soft kick on 1, brushed snare on 3
    playKick(ctx, b.drum, t, { soft: true, level: 0.16 });
    playSnare(ctx, b.drum, t + beat * 2, { brushed: true, level: 0.05 });
    playHat(ctx, b.drum, t + beat * 1, { level: 0.03 });
    playHat(ctx, b.drum, t + beat * 3, { level: 0.03 });
    // Bass: root–5 alternating
    const root = c[0]! - 12;
    playUpright(ctx, b.music, t, mtof(root), beat * 1.8, { level: 0.13 });
    playUpright(ctx, b.music, t + beat * 2, mtof(root + 7), beat * 1.8, { level: 0.12 });
  },
};

// ---------------------------------------------------------------------------
// 6. Garden Court — pastoral, eco
// ---------------------------------------------------------------------------
const GARDEN_COURT: Track = {
  id: "garden-court",
  title: "Garden Court",
  mood: "pastoral",
  bpm: 78,
  durationSec: 168,
  tags: ["day", "vibe:eco", "outdoor"],
  blurb: "Dachgarten im Sommerwind, Flötentupfer im Geäst.",
  arrangeBar(ctx, b, t, bar, secPerBar) {
    // G — D/F# — Em — C
    const progression = [
      [55, 59, 62, 67], // Gmaj
      [54, 57, 62, 66], // D/F#
      [52, 55, 59, 64], // Em
      [60, 64, 67, 72], // Cmaj
    ];
    const c = progression[bar % progression.length]!;
    for (const m of c) {
      playPad(ctx, b.music, t, mtof(m), secPerBar, { level: 0.035, brightness: 1.1 });
    }
    const beat = secPerBar / 4;
    // Harp-ish arp ascending across the bar
    const arp = [c[0]!, c[1]!, c[2]!, c[3]!, c[2]! + 12, c[1]! + 12, c[2]!, c[1]!];
    for (let i = 0; i < arp.length; i++) {
      playPluck(
        ctx,
        b.music,
        t + (i * secPerBar) / arp.length,
        mtof(arp[i]!),
        beat * 0.6,
        { level: 0.045, pan: i % 2 === 0 ? -0.2 : 0.2 },
      );
    }
    // Flute melody every other bar — chord-tone phrases
    if (bar % 2 === 1) {
      const r = rng(bar * 911);
      const motif = [c[2]! + 12, c[3]! + 12, c[2]! + 12, c[1]! + 12];
      let cursor = t + beat * 0.5;
      for (const m of motif) {
        const dur = 0.45 + r() * 0.4;
        playFlute(ctx, b.music, cursor, mtof(m), dur, { level: 0.06 });
        cursor += dur + 0.05;
      }
    }
    // No drums — purely pastoral.
  },
};

// ---------------------------------------------------------------------------
// 7. Neon Promenade — synthwave, evening
// ---------------------------------------------------------------------------
const NEON_PROMENADE: Track = {
  id: "neon-promenade",
  title: "Neon Promenade",
  mood: "synthwave",
  bpm: 100,
  durationSec: 156,
  tags: ["evening", "vibe:luxe", "neon"],
  blurb: "Lichterketten am Boulevard, der Bass zieht durch die Nacht.",
  arrangeBar(ctx, b, t, bar, secPerBar) {
    // Em — Cmaj — Gmaj — Bm
    const progression = [
      [52, 55, 59, 64], // Em
      [60, 64, 67, 72], // C
      [55, 59, 62, 67], // G
      [59, 62, 66, 71], // Bm
    ];
    const c = progression[bar % progression.length]!;
    for (const m of c) {
      playPad(ctx, b.music, t, mtof(m), secPerBar, { level: 0.035 });
    }
    const beat = secPerBar / 4;
    // Driving bass — root on 1+3, fifth on 2+4 (syncopated 8ths between)
    const root = c[0]! - 24;
    const bassPattern = [
      [0, root, 0.95],
      [0.75, root, 0.45],
      [1, root + 7, 0.95],
      [2, root, 0.95],
      [2.75, root, 0.45],
      [3, root + 7, 0.95],
    ] as const;
    for (const [pos, m, dl] of bassPattern) {
      playBass(ctx, b.music, t + pos * beat, mtof(m), beat * dl, { level: 0.14, punchy: true });
    }
    // Drum kit: kick on 1+3, gated clap on 2+4, off-beat hats
    playKick(ctx, b.drum, t, { level: 0.3 });
    playKick(ctx, b.drum, t + beat * 2, { level: 0.3 });
    playClap(ctx, b.drum, t + beat * 1, { level: 0.16 });
    playClap(ctx, b.drum, t + beat * 3, { level: 0.16 });
    for (let i = 0; i < 8; i++) {
      playHat(ctx, b.drum, t + i * beat * 0.5 + beat * 0.25, { level: 0.04 });
    }
    // Lead arp on bar 1,3
    if (bar % 2 === 1) {
      const arp = [c[1]! + 12, c[2]! + 12, c[3]! + 12, c[2]! + 12];
      for (let i = 0; i < 8; i++) {
        const m = arp[i % arp.length]!;
        playLead(ctx, b.music, t + (i * secPerBar) / 8, mtof(m), beat * 0.45, {
          level: 0.05,
          vibrato: 8,
        });
      }
    }
  },
};

// ---------------------------------------------------------------------------
// 8. Datacenter Drift — dub-techno, hypnotic
// ---------------------------------------------------------------------------
const DATACENTER_DRIFT: Track = {
  id: "datacenter-drift",
  title: "Datacenter Drift",
  mood: "minimal",
  bpm: 120,
  durationSec: 168,
  tags: ["night", "vibe:corporate", "tech"],
  blurb: "Ozeanblauer Cluster, blinkende LEDs auf 16tel-Raster.",
  arrangeBar(ctx, b, t, bar, secPerBar) {
    // Static Am chord, pulsing — dub-techno style
    const c = [57, 60, 64, 67]; // Am7
    const beat = secPerBar / 4;
    // Off-beat chord stab, swelling and ducking
    if (bar % 1 === 0) {
      for (const m of c) {
        playPad(ctx, b.music, t + beat * 0.5, mtof(m), beat * 1.2, {
          level: 0.04,
          brightness: 0.7 + (bar % 8) * 0.05,
        });
      }
    }
    // Slow, deep filter-pad on root every 2 bars
    if (bar % 2 === 0) {
      playPad(ctx, b.music, t, mtof(33), secPerBar * 2, { level: 0.05, brightness: 0.4 });
    }
    // Four-on-the-floor with subtle variation
    for (let i = 0; i < 4; i++) {
      playKick(ctx, b.drum, t + i * beat, { level: 0.28 });
    }
    for (let i = 0; i < 8; i++) {
      playHat(ctx, b.drum, t + i * beat * 0.5 + beat * 0.25, {
        level: i === 6 ? 0.07 : 0.04,
        open: i === 6,
      });
    }
    // Sparse rim accent on bar 4 of every 8
    if (bar % 8 === 3) playRimshot(ctx, b.drum, t + beat * 2.75, { level: 0.1 });
    // Bell motif drifting in pan, every 4 bars
    if (bar % 4 === 0) {
      const r = rng(bar);
      const m = c[1 + Math.floor(r() * 3)]! + 12;
      playBell(ctx, b.music, t + beat * 0.5, mtof(m), 1.8, {
        level: 0.045,
        pan: r() - 0.5,
      });
    }
  },
};

// ---------------------------------------------------------------------------
// 9. Penthouse Velvet — slow lounge, luxe
// ---------------------------------------------------------------------------
const PENTHOUSE_VELVET: Track = {
  id: "penthouse-velvet",
  title: "Penthouse Velvet",
  mood: "lounge",
  bpm: 70,
  durationSec: 168,
  tags: ["night", "vibe:luxe", "slow"],
  blurb: "Marmorboden, Whiskyglas, Skyline draußen vor der Wand.",
  arrangeBar(ctx, b, t, bar, secPerBar) {
    // Fm7 — Bb7 — Ebmaj7 — Abmaj7
    const progression = [
      [53, 56, 60, 63], // Fm7
      [58, 62, 65, 68], // Bb7
      [51, 55, 58, 62], // Ebmaj7
      [56, 60, 63, 67], // Abmaj7
    ];
    const c = progression[bar % progression.length]!;
    for (const m of c) {
      playPad(ctx, b.music, t, mtof(m), secPerBar, { level: 0.035, brightness: 0.85 });
    }
    const beat = secPerBar / 4;
    // Rhodes voicing on beat 1
    for (const m of c) {
      playRhodes(ctx, b.music, t, mtof(m), beat * 2, { level: 0.045 });
    }
    // Walking upright bass: root, 3, 5, 7
    const walk = [c[0]! - 12, c[1]! - 12, c[2]! - 12, c[3]! - 12];
    for (let i = 0; i < 4; i++) {
      playUpright(ctx, b.music, t + i * beat, mtof(walk[i]!), beat * 0.95, { level: 0.13 });
    }
    // Brushed kit
    playKick(ctx, b.drum, t, { soft: true, level: 0.13 });
    playSnare(ctx, b.drum, t + beat * 2, { brushed: true, level: 0.05 });
    playHat(ctx, b.drum, t + beat * 1, { level: 0.03 });
    playHat(ctx, b.drum, t + beat * 3, { level: 0.03 });
    // Sax-like flute lead, sparse
    if (bar % 4 === 1) {
      const motif = [c[3]! + 12, c[2]! + 12, c[1]! + 12, c[2]! + 12];
      let cursor = t + beat * 1.5;
      for (const m of motif) {
        playFlute(ctx, b.music, cursor, mtof(m), beat * 0.9, { level: 0.07 });
        cursor += beat * 1.0;
      }
    }
  },
};

// ---------------------------------------------------------------------------
// 10. Concrete Bloom — minimalist marimba phasing (Reich-inspired)
// ---------------------------------------------------------------------------
const CONCRETE_BLOOM: Track = {
  id: "concrete-bloom",
  title: "Concrete Bloom",
  mood: "minimal",
  bpm: 110,
  durationSec: 150,
  tags: ["day", "minimal"],
  blurb: "Wiederkehrendes Marimba-Muster, leicht verschoben gegen sich selbst.",
  arrangeBar(ctx, b, t, bar, secPerBar) {
    // Static C major harmony — Cmaj9
    const cm = [60, 64, 67, 71, 74];
    // Slow background pad
    playPad(ctx, b.music, t, mtof(48), secPerBar * 1.05, { level: 0.04, brightness: 1.1 });
    playPad(ctx, b.music, t, mtof(64), secPerBar * 1.05, { level: 0.025 });

    // Two phasing voices on the same motif, slightly different speeds
    const motifA = [60, 64, 67, 64, 60, 67, 71, 67];
    const motifB = [60, 64, 67, 64, 60, 67, 71, 67];
    const eighth = secPerBar / 8;
    for (let i = 0; i < motifA.length; i++) {
      playMarimba(ctx, b.music, t + i * eighth, mtof(motifA[i]!), eighth * 1.1, {
        level: 0.07,
        pan: -0.55,
      });
    }
    // Phase shift: B plays slightly slower than A — every 4 bars it lags ~1/16
    const phaseDelay = ((bar % 32) * eighth) / 32;
    for (let i = 0; i < motifB.length; i++) {
      playMarimba(ctx, b.music, t + i * eighth + phaseDelay, mtof(motifB[i]! + 12), eighth * 1.1, {
        level: 0.05,
        pan: 0.55,
      });
    }
    // Mark every 4 bars with a soft bell
    if (bar % 4 === 0) {
      const m = cm[2 + Math.floor((bar / 4) % 3)]! + 12;
      playBell(ctx, b.music, t, mtof(m), 2.4, { level: 0.04 });
    }
  },
};

// ---------------------------------------------------------------------------
// 11. Cathedral Glow — pipe organ, hymnal (5-star celebratory)
// ---------------------------------------------------------------------------
const CATHEDRAL_GLOW: Track = {
  id: "cathedral-glow",
  title: "Cathedral Glow",
  mood: "cathedral",
  bpm: 60,
  durationSec: 168,
  tags: ["celebrate", "stars:5", "ceremony"],
  blurb: "Buntglas und Pfeifenorgel — wenn der Turm seinen Ritus findet.",
  arrangeBar(ctx, b, t, bar, secPerBar) {
    // D — A/C# — Bm — Gmaj  (canon-like)
    const progression = [
      [50, 54, 57, 62], // Dmaj
      [49, 52, 57, 61], // A/C#
      [47, 50, 54, 59], // Bm
      [55, 59, 62, 67], // G
    ];
    const c = progression[bar % progression.length]!;
    for (const m of c) {
      playOrgan(ctx, b.music, t, mtof(m), secPerBar * 1.02, { level: 0.045 });
    }
    // Bass pedal — root one octave down, sustained
    playOrgan(ctx, b.music, t, mtof(c[0]! - 12), secPerBar * 1.02, { level: 0.06 });
    // Tower bell on bar 1+3 of each cycle
    if (bar % 4 === 0) {
      playBell(ctx, b.music, t, mtof(74), 3.0, { level: 0.05 });
    }
    // Sparse mallet "chime" descant on every 4th bar
    if (bar % 4 === 2) {
      const motif = [c[3]! + 12, c[2]! + 12, c[1]! + 12, c[0]! + 12];
      const beat = secPerBar / motif.length;
      for (let i = 0; i < motif.length; i++) {
        playMallet(ctx, b.music, t + i * beat, mtof(motif[i]!), beat * 0.9, { level: 0.05 });
      }
    }
  },
};

// ---------------------------------------------------------------------------
// 12. Skyline Pulse — driving, modern rush-hour 2
// ---------------------------------------------------------------------------
const SKYLINE_PULSE: Track = {
  id: "skyline-pulse",
  title: "Skyline Pulse",
  mood: "rush",
  bpm: 128,
  durationSec: 144,
  tags: ["weekday", "busy"],
  blurb: "16tel-Hi-Hat, Stadtfluchten zur Sonnenwende.",
  arrangeBar(ctx, b, t, bar, secPerBar) {
    // Bm — Gmaj — Dmaj — Amaj
    const progression = [
      [59, 62, 66, 71], // Bm
      [55, 59, 62, 67], // G
      [50, 54, 57, 62], // D
      [57, 61, 64, 69], // A
    ];
    const c = progression[bar % progression.length]!;
    for (const m of c) {
      playPad(ctx, b.music, t, mtof(m), secPerBar, { level: 0.03, brightness: 1.2 });
    }
    const beat = secPerBar / 4;
    const sixteenth = beat / 4;
    // Punchy bass on each beat
    const root = c[0]! - 24;
    for (let i = 0; i < 4; i++) {
      playBass(ctx, b.music, t + i * beat, mtof(root), beat * 0.9, { level: 0.13, punchy: true });
    }
    // Kick: 1, 1.75, 2.5, 3.5
    playKick(ctx, b.drum, t, { level: 0.3 });
    playKick(ctx, b.drum, t + beat * 1.75, { level: 0.22 });
    playKick(ctx, b.drum, t + beat * 2.5, { level: 0.3 });
    playKick(ctx, b.drum, t + beat * 3.5, { level: 0.22 });
    // Snare on 2, 4
    playSnare(ctx, b.drum, t + beat, { level: 0.16 });
    playSnare(ctx, b.drum, t + beat * 3, { level: 0.16 });
    // 16th hats with accent every 4
    for (let i = 0; i < 16; i++) {
      const lvl = i % 4 === 0 ? 0.06 : 0.035;
      playHat(ctx, b.drum, t + i * sixteenth, { level: lvl, open: i === 14 });
    }
    // Lead motif on bar 0 + 2
    if (bar % 2 === 0) {
      const arp = [c[2]! + 12, c[3]! + 12, c[2]! + 12, c[1]! + 12];
      for (let i = 0; i < arp.length; i++) {
        playLead(ctx, b.music, t + i * beat, mtof(arp[i]!), beat * 0.9, { level: 0.055 });
      }
    }
  },
};

// ---------------------------------------------------------------------------
// 13. Twilight Lounge — jazz, evening
// ---------------------------------------------------------------------------
const TWILIGHT_LOUNGE: Track = {
  id: "twilight-lounge",
  title: "Twilight Lounge",
  mood: "jazz",
  bpm: 92,
  durationSec: 162,
  tags: ["evening", "vibe:bohemian", "lounge"],
  blurb: "Sechs Akkorde, ein Cocktail, draußen schaltet die Stadt das Licht.",
  arrangeBar(ctx, b, t, bar, secPerBar) {
    // Cm7 — Fm7 — Bb7 — Ebmaj7 — Abmaj7 — Dm7b5 — G7 — Cm7
    const progression = [
      [60, 63, 67, 70], // Cm7
      [53, 56, 60, 63], // Fm7
      [58, 62, 65, 68], // Bb7
      [51, 55, 58, 62], // Ebmaj7
      [56, 60, 63, 67], // Abmaj7
      [50, 53, 56, 60], // Dm7b5
      [55, 59, 62, 65], // G7
      [60, 63, 67, 70], // Cm7
    ];
    const c = progression[bar % progression.length]!;
    for (const m of c) {
      playPad(ctx, b.music, t, mtof(m), secPerBar, { level: 0.03, brightness: 0.9 });
    }
    const beat = secPerBar / 4;
    // Rhodes comping on 1 and 3
    for (const m of c.slice(1)) {
      playRhodes(ctx, b.music, t, mtof(m), beat * 1.3, { level: 0.045 });
      playRhodes(ctx, b.music, t + beat * 2.5, mtof(m), beat * 0.9, { level: 0.04 });
    }
    // Walking bass every quarter
    const r = rng(bar * 1009);
    const root = c[0]! - 12;
    const tones = [root, root + 3, root + 5, root + 7, root + 10];
    for (let i = 0; i < 4; i++) {
      const m = i === 0 ? root : tones[1 + Math.floor(r() * (tones.length - 1))]!;
      playUpright(ctx, b.music, t + i * beat, mtof(m), beat * 0.95, { level: 0.13 });
    }
    // Brushed kit + ride hat
    playKick(ctx, b.drum, t, { soft: true, level: 0.14 });
    playSnare(ctx, b.drum, t + beat, { brushed: true, level: 0.05 });
    playSnare(ctx, b.drum, t + beat * 3, { brushed: true, level: 0.06 });
    for (let i = 0; i < 4; i++) {
      playHat(ctx, b.drum, t + i * beat + beat * 0.66, { level: 0.04 });
    }
    // Sparse jazz lead — flute on bar 1,5
    if (bar % 4 === 1) {
      const motif = [c[3]! + 12, c[2]! + 12, c[1]! + 12, c[2]! + 7];
      let cursor = t + beat * 0.5;
      for (const m of motif) {
        playFlute(ctx, b.music, cursor, mtof(m), beat * 0.9, { level: 0.06 });
        cursor += beat * 1;
      }
    }
  },
};

// ---------------------------------------------------------------------------
// 14. Zenith Drift — deep night ambient
// ---------------------------------------------------------------------------
const ZENITH_DRIFT: Track = {
  id: "zenith-drift",
  title: "Zenith Drift",
  mood: "night",
  bpm: 56,
  durationSec: 174,
  tags: ["night", "deep", "ambient"],
  blurb: "Sterne über dem Penthouse, Pads atmen langsam.",
  arrangeBar(ctx, b, t, bar, secPerBar) {
    // F#m9 — Em9 — Bm9 — A6
    const progression = [
      [54, 57, 61, 64, 68], // F#m9
      [52, 55, 59, 62, 66], // Em9
      [47, 50, 54, 57, 61], // Bm9
      [45, 49, 52, 57], // A6
    ];
    const c = progression[bar % progression.length]!;
    for (const m of c) {
      playPad(ctx, b.music, t, mtof(m), secPerBar, { level: 0.04, brightness: 0.6 });
    }
    playPad(ctx, b.music, t, mtof(c[0]! - 12), secPerBar, { level: 0.05, brightness: 0.4 });
    // Rare drifting bell
    if (bar % 3 === 0) {
      const r = rng(bar * 31);
      const m = c[2 + Math.floor(r() * 2)]! + 12;
      playBell(ctx, b.music, t + secPerBar * r() * 0.7, mtof(m), 3.6, {
        level: 0.04,
        pan: (r() - 0.5) * 0.9,
      });
    }
  },
};

// ---------------------------------------------------------------------------
// 15. Crisis Pulse — urgent, tense (fire / blackout / storm)
// ---------------------------------------------------------------------------
const CRISIS_PULSE: Track = {
  id: "crisis-pulse",
  title: "Crisis Pulse",
  mood: "tense",
  bpm: 132,
  durationSec: 132,
  tags: ["event:fire", "event:blackout", "event:storm", "urgent"],
  blurb: "Pulsierende Sirenen, Hektik in den Korridoren.",
  arrangeBar(ctx, b, t, bar, secPerBar) {
    // Dm — Bb — F — Gm  — minor key
    const progression = [
      [50, 53, 57], // Dm
      [58, 62, 65], // Bb
      [53, 57, 60], // F
      [55, 58, 62], // Gm
    ];
    const c = progression[bar % progression.length]!;
    for (const m of c) {
      playPad(ctx, b.music, t, mtof(m), secPerBar * 0.95, { level: 0.035, brightness: 1.3 });
    }
    const beat = secPerBar / 4;
    const sixteenth = beat / 4;
    // Driving bass — pulsing 8ths on root
    const root = c[0]! - 24;
    for (let i = 0; i < 8; i++) {
      playBass(ctx, b.music, t + i * beat * 0.5, mtof(root), beat * 0.45, {
        level: 0.13,
        punchy: true,
      });
    }
    // Heavy kick on each beat
    for (let i = 0; i < 4; i++) {
      playKick(ctx, b.drum, t + i * beat, { level: 0.3 });
    }
    playSnare(ctx, b.drum, t + beat, { level: 0.18 });
    playSnare(ctx, b.drum, t + beat * 3, { level: 0.18 });
    for (let i = 0; i < 16; i++) {
      playHat(ctx, b.drum, t + i * sixteenth, { level: i % 4 === 0 ? 0.05 : 0.03 });
    }
    // Square-wave alarm motif — rising tritone on bar 1 of every 2
    if (bar % 2 === 1) {
      const motif = [c[0]! + 12, c[0]! + 18, c[0]! + 12, c[0]! + 18];
      for (let i = 0; i < motif.length; i++) {
        playLead(ctx, b.music, t + i * beat, mtof(motif[i]!), beat * 0.9, {
          level: 0.05,
          vibrato: 12,
        });
      }
    }
  },
};

// ---------------------------------------------------------------------------
// 16. Crystal Atrium — slow, sparkling, eno-esque
// ---------------------------------------------------------------------------
const CRYSTAL_ATRIUM: Track = {
  id: "crystal-atrium",
  title: "Crystal Atrium",
  mood: "ambient",
  bpm: 68,
  durationSec: 174,
  tags: ["day", "calm", "minimal"],
  blurb: "Glasskulptur im Atrium, Töne wie Tropfen auf Stein.",
  arrangeBar(ctx, b, t, bar, secPerBar) {
    // Slow oscillation between two chords: A♭maj7 and Cm7
    const progression = [
      [56, 60, 63, 67], // Abmaj7
      [60, 63, 67, 70], // Cm7
    ];
    const c = progression[bar % progression.length]!;
    for (const m of c) {
      playPad(ctx, b.music, t, mtof(m), secPerBar * 1.1, { level: 0.045, brightness: 1.0 });
    }
    // Random bell drops at non-grid times — eno-style
    const r = rng(bar * 17);
    const drops = 2 + Math.floor(r() * 2);
    for (let i = 0; i < drops; i++) {
      const m = c[Math.floor(r() * c.length)]! + (r() > 0.5 ? 12 : 24);
      playBell(ctx, b.music, t + r() * secPerBar, mtof(m), 2.2 + r() * 1.5, {
        level: 0.04 + r() * 0.02,
        pan: (r() - 0.5) * 0.9,
      });
    }
  },
};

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
