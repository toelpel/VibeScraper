/**
 * Track library — composed pieces rendered as MIDI files for SpessaSynth.
 *
 * Each track is a function that builds a Standard MIDI File via the
 * `Composer`. The MIDI bytes are then handed to SpessaSynth's `Sequencer`
 * which plays them back through the GeneralUser GS SoundFont — so we get
 * real sampled instruments (piano, strings, sax, drum kit, etc.) instead
 * of the saw-wave synthesis we had before.
 *
 * Each track has a real song structure (intro / A / B / A' / outro), and
 * MIDI loops infinitely until the engine swaps it out. Lengths target
 * ~50-70 bars (~1.5-2.5 min depending on BPM) so a single playthrough has
 * room to breathe before the engine considers a context change.
 */

import { Composer, GM, DRUM, brushedJazzKit, bossaKit, fourOnFloor, walkingBass, padChord, rng } from "./composer.js";

export type TrackMood =
  | "morning" | "day" | "evening" | "night" | "rush"
  | "celebrate" | "tense" | "cathedral" | "minimal"
  | "jazz" | "synthwave" | "pastoral" | "ambient"
  | "lounge" | "weekend" | "epic" | "title";

/**
 * Where a track can be auto-selected:
 *   - "menu": pool the StartScreen draws from (cinematic title themes)
 *   - "game": pool the GameScreen draws from (everything else)
 * The Jukebox lets the player pick across both pools manually.
 */
export type TrackCategory = "menu" | "game";

export interface Track {
  id: string;
  title: string;
  mood: TrackMood;
  bpm: number;
  category: TrackCategory;
  tags?: string[];
  blurb?: string;
  /** Generates the MIDI bytes for this track. */
  compose: () => Uint8Array;
}

// ===========================================================================
// Channel layout (we keep a consistent assignment across tracks where it makes
// sense, but each track can override; channel 9 is always drums per GM spec).
// ===========================================================================
const CH = {
  PIANO: 0,
  RHODES: 1,
  BASS: 2,
  STRINGS: 3,
  PAD: 4,
  LEAD: 5,        // flute / sax / synth lead
  GUITAR: 6,
  BELL: 7,        // glockenspiel / tubular / vibes
  ORGAN: 8,
  DRUMS: 9,
  EXTRA: 10,      // second melodic voice (counter-melody, harmony)
  EXTRA2: 11,
} as const;

// ===========================================================================
// Building-block helpers — each returns the next start-tick after the section.
// ===========================================================================

/** Sustain a chord across `bars` bars on a given channel. */
function sustainChords(c: Composer, ch: number, startTick: number, progression: number[][], bars: number, velocity = 55): number {
  const barTicks = c.bars(1);
  for (let bar = 0; bar < bars; bar++) {
    const chord = progression[bar % progression.length]!;
    padChord(c, ch, chord, startTick + bar * barTicks, barTicks, velocity);
  }
  return startTick + bars * barTicks;
}

/** Block-chord comp on beats 1+3 each bar (e.g. piano/rhodes comping). */
function compBeats13(c: Composer, ch: number, startTick: number, progression: number[][], bars: number, velocity = 60): number {
  const beat = c.beats(1);
  const barTicks = c.bars(1);
  for (let bar = 0; bar < bars; bar++) {
    const chord = progression[bar % progression.length]!;
    const t = startTick + bar * barTicks;
    c.chord(ch, chord, t, beat * 2, velocity);
    c.chord(ch, chord, t + beat * 2, beat * 2, velocity - 8);
  }
  return startTick + bars * barTicks;
}

/** Bass note on beat 1 each bar (sustained or punchy). */
function bassRoot(c: Composer, ch: number, startTick: number, progression: number[][], bars: number, octaveShift = -12, velocity = 90): number {
  const barTicks = c.bars(1);
  for (let bar = 0; bar < bars; bar++) {
    const chord = progression[bar % progression.length]!;
    c.note(ch, chord[0]! + octaveShift, startTick + bar * barTicks, Math.round(barTicks * 0.95), velocity);
  }
  return startTick + bars * barTicks;
}

/** Pulsing eighth-note bass on root (for driving sections). */
function pulsingBass(c: Composer, ch: number, startTick: number, progression: number[][], bars: number, octaveShift = -12, velocity = 85): number {
  const beat = c.beats(1);
  const barTicks = c.bars(1);
  for (let bar = 0; bar < bars; bar++) {
    const chord = progression[bar % progression.length]!;
    const root = chord[0]! + octaveShift;
    for (let i = 0; i < 8; i++) {
      const v = i % 2 === 0 ? velocity : velocity - 18;
      c.note(ch, root, startTick + bar * barTicks + Math.round(i * beat * 0.5), Math.round(beat * 0.45), v);
    }
  }
  return startTick + bars * barTicks;
}

// ---------------------------------------------------------------------------
// Diatonic-third harmonization. A fixed +4-semitone "echo" creates a major
// third regardless of key, which clashes with chord changes (D# over Bm,
// F over F#m, etc.). `thirdAbove` walks the scale to land on the next
// scale-tone two steps up — sometimes +3 (minor third), sometimes +4
// (major third), but always inside the key. Returns midi+0 fallback if
// the input note is chromatic / not in scale.
//
// Pitch classes: 0=C, 1=C#/Db, 2=D, 3=D#/Eb, 4=E, 5=F, 6=F#, 7=G, 8=G#/Ab,
// 9=A, 10=A#/Bb, 11=B.
// ---------------------------------------------------------------------------
const SCALE_D_MAJOR = [2, 4, 6, 7, 9, 11, 1];   // D E F# G A B C#
const SCALE_C_MAJOR = [0, 2, 4, 5, 7, 9, 11];   // C D E F G A B

function thirdAbove(midi: number, scale: ReadonlyArray<number>): number {
  const pc = ((midi % 12) + 12) % 12;
  const idx = scale.indexOf(pc);
  if (idx < 0) return midi + 4; // chromatic note — fall back to a major third
  const targetPc = scale[(idx + 2) % 7]!;
  // Find the smallest octave that places the result strictly above `midi`.
  const base = midi - pc;
  let target = base + targetPc;
  while (target <= midi) target += 12;
  return target;
}

// ===========================================================================
// 1. Lobby Sunrise — bright, optimistic morning piece
// ===========================================================================
function composeLobbySunrise(): Uint8Array {
  const c = new Composer(86);
  c.setProgram(CH.PIANO, GM.PIANO).setChannel(CH.PIANO, { vol: 100, pan: 60, reverb: 60 });
  c.setProgram(CH.RHODES, GM.RHODES).setChannel(CH.RHODES, { vol: 75, pan: 70, reverb: 65 });
  c.setProgram(CH.STRINGS, GM.STRINGS_2).setChannel(CH.STRINGS, { vol: 70, pan: 64, reverb: 95 });
  c.setProgram(CH.BASS, GM.ACOUSTIC_BASS).setChannel(CH.BASS, { vol: 95, pan: 64, reverb: 30 });
  c.setProgram(CH.BELL, GM.GLOCKENSPIEL).setChannel(CH.BELL, { vol: 75, pan: 80, reverb: 90 });
  c.setProgram(CH.LEAD, GM.FLUTE).setChannel(CH.LEAD, { vol: 80, pan: 50, reverb: 80 });
  c.setChannel(CH.DRUMS, { vol: 65, reverb: 50 });

  // Cmaj7 — Fmaj7 — Am7 — G/B
  const A = [
    [60, 64, 67, 71],
    [65, 69, 72, 76],
    [57, 60, 64, 67],
    [59, 62, 67, 71],
  ];
  // Em7 — Am7 — Dm7 — G7  (relative-minor B section)
  const B = [
    [52, 55, 59, 62],
    [57, 60, 64, 67],
    [50, 53, 57, 60],
    [55, 59, 62, 65],
  ];

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // ---- Intro (4 bars): solo piano arpeggios + strings swell -----------
  for (let b = 0; b < 4; b++) {
    const chord = A[b % A.length]!;
    c.arp(CH.PIANO, [chord[0]!, chord[1]!, chord[2]!, chord[3]!, chord[2]! + 12, chord[1]! + 12], t + b * bar, bar, 60);
    padChord(c, CH.STRINGS, chord, t + b * bar, bar, 35 + b * 5);
  }
  t += 4 * bar;

  // ---- A (8 bars): full band, melody on flute --------------------------
  // Background: piano comp + bass + soft brushes + strings pad
  compBeats13(c, CH.RHODES, t, A, 8, 55);
  bassRoot(c, CH.BASS, t, A, 8, -12, 85);
  sustainChords(c, CH.STRINGS, t, A, 8, 40);
  for (let b = 0; b < 8; b++) {
    const tt = t + b * bar;
    c.drum(DRUM.SIDE_STICK, tt + beat, 50);
    c.drum(DRUM.SIDE_STICK, tt + beat * 3, 50);
    c.drum(DRUM.HAT_CLOSED, tt + Math.round(beat * 0.5), 35);
    c.drum(DRUM.HAT_CLOSED, tt + Math.round(beat * 2.5), 35);
  }
  // Flute melody (4-bar motif, repeat with variation)
  const flute1: Array<[number | null, number]> = [
    [76, 1.5], [79, 0.5], [76, 1], [72, 1],          // E G E C over Cmaj7
    [77, 1.5], [81, 0.5], [77, 1], [72, 1],          // F A F C over Fmaj7
    [76, 1], [72, 0.5], [69, 0.5], [76, 1], [72, 1], // E C A E C over Am7
    [74, 1], [71, 1], [74, 2],                       // D B D - turnaround
  ];
  c.phrase(CH.LEAD, t, flute1, 75);
  // Repeat with octave variation in second half
  const flute2: Array<[number | null, number]> = [
    [88, 1], [86, 1], [83, 1], [79, 1],
    [89, 1], [88, 1], [84, 1], [81, 1],
    [88, 1], [84, 1], [81, 1], [76, 1],
    [83, 1], [79, 0.5], [76, 0.5], [74, 2],
  ];
  c.phrase(CH.LEAD, t + 4 * bar, flute2, 65);
  t += 8 * bar;

  // ---- B (8 bars): bridge on relative-minor with bell descant ---------
  sustainChords(c, CH.STRINGS, t, B, 8, 50);
  bassRoot(c, CH.BASS, t, B, 8, -12, 80);
  // Light marimba arp on rhodes channel (we re-use it as marimba via program change isn't easy mid-track; use piano)
  for (let b = 0; b < 8; b++) {
    const chord = B[b % B.length]!;
    c.arp(CH.PIANO, [chord[0]!, chord[2]!, chord[3]!, chord[2]!, chord[1]! + 12, chord[2]! + 12], t + b * bar, bar, 50);
  }
  // Glockenspiel motif (sparser, sweeter)
  const bell: Array<[number | null, number]> = [
    [88, 1], [83, 1], [79, 2],
    [88, 1], [84, 1], [81, 2],
    [86, 1], [83, 1], [79, 2],
    [83, 1], [79, 1], [76, 2],
    [88, 1], [86, 1], [83, 2],
    [88, 1], [86, 1], [84, 2],   // Am7: was [89=F, 88=E, 86=D] — F is ♭6 over Am, replaced with E D C (5,4,3)
    [86, 1], [83, 1], [79, 2],
    [88, 2], [83, 2],
  ];
  c.phrase(CH.BELL, t, bell, 70);
  t += 8 * bar;

  // ---- A' (8 bars): full arrangement, both flute + bell ---------------
  compBeats13(c, CH.RHODES, t, A, 8, 60);
  bassRoot(c, CH.BASS, t, A, 8, -12, 90);
  sustainChords(c, CH.STRINGS, t, A, 8, 50);
  for (let b = 0; b < 8; b++) {
    const tt = t + b * bar;
    for (let i = 0; i < 4; i++) c.drum(DRUM.HAT_CLOSED, tt + i * beat + Math.round(beat * 0.5), 38);
    c.drum(DRUM.SIDE_STICK, tt + beat, 55);
    c.drum(DRUM.SIDE_STICK, tt + beat * 3, 55);
    c.drum(DRUM.KICK_SOFT, tt, 55);
  }
  // Bell carries the melody now
  c.phrase(CH.BELL, t, flute1, 70);
  // Flute weaves a counter-melody underneath
  const counter: Array<[number | null, number]> = [
    [null, 2], [72, 1], [71, 1],
    [null, 2], [74, 1], [72, 1],
    [null, 2], [76, 1], [74, 1],
    [null, 2], [72, 1], [71, 1],
    [null, 2], [72, 1], [71, 1],
    [null, 2], [74, 1], [72, 1],
    [null, 2], [76, 1], [74, 1],
    [null, 2], [72, 2],
  ];
  c.phrase(CH.LEAD, t, counter, 60);
  t += 8 * bar;

  // ---- Outro (4 bars): resolve on tonic with tag ----------------------
  for (let b = 0; b < 4; b++) {
    const chord = (b === 3 ? A[0] : A[b])!;
    padChord(c, CH.STRINGS, chord, t + b * bar, bar, 50);
    c.note(CH.BASS, chord[0]! - 12, t + b * bar, Math.round(bar * 0.95), 80);
    c.chord(CH.PIANO, chord, t + b * bar, Math.round(bar * 0.6), 65);
  }
  // Final bell tag
  c.note(CH.BELL, 84, t, c.beats(2), 75);
  c.note(CH.BELL, 88, t + c.beats(1), c.beats(3), 70);

  return c.build();
}

// ===========================================================================
// 2. Boulevard Brunch — bossa-tinged weekend lounge
// ===========================================================================
function composeBoulevardBrunch(): Uint8Array {
  const c = new Composer(96);
  c.setProgram(CH.RHODES, GM.RHODES).setChannel(CH.RHODES, { vol: 90, pan: 60, reverb: 70 });
  c.setProgram(CH.BASS, GM.ACOUSTIC_BASS).setChannel(CH.BASS, { vol: 95, pan: 64, reverb: 35 });
  c.setProgram(CH.GUITAR, GM.NYLON_GUITAR).setChannel(CH.GUITAR, { vol: 70, pan: 80, reverb: 70 });
  c.setProgram(CH.LEAD, GM.FLUTE).setChannel(CH.LEAD, { vol: 80, pan: 45, reverb: 75 });
  c.setProgram(CH.STRINGS, GM.STRINGS_2).setChannel(CH.STRINGS, { vol: 50, pan: 64, reverb: 95 });
  c.setChannel(CH.DRUMS, { vol: 70, reverb: 40 });

  // Dm7 — G7 — Cmaj7 — A7  (ii-V-I-VI in C)
  const A = [
    [62, 65, 69, 72],
    [55, 59, 62, 65],
    [60, 64, 67, 71],
    [57, 61, 64, 67],
  ];
  // Em7 — A7 — Dmaj7 — G7  (modulation up a step then back)
  const B = [
    [52, 55, 59, 62],
    [57, 61, 64, 67],
    [50, 54, 57, 61],
    [55, 59, 62, 65],
  ];

  const bar = c.bars(1);
  const beat = c.beats(1);
  const r = rng(96);
  let t = 0;

  // ---- Intro (4 bars): bass + bossa kit, guitar comps in last bar ----
  walkingBass(c, CH.BASS, t, 50, 4, r, 80);  // Dm root area
  bossaKit(c, t, 4, { kick: 60, snare: 50, hat: 40 });
  // Guitar pickup chord on bar 4
  c.chord(CH.GUITAR, A[3]!.map((m) => m + 12), t + 3 * bar + Math.round(beat * 3.5), beat * 0.5, 60);
  t += 4 * bar;

  // ---- A (8 bars): full bossa with rhodes melody --------------------
  // Rhodes block-chord on beats 1 + 2.5
  for (let b = 0; b < 8; b++) {
    const chord = A[b % A.length]!;
    const tt = t + b * bar;
    c.chord(CH.RHODES, chord, tt, Math.round(beat * 1.5), 60);
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 2.5), Math.round(beat * 1.5), 55);
  }
  // Walking upright
  for (let b = 0; b < 8; b++) {
    const chord = A[b % A.length]!;
    const root = chord[0]! - 12;
    walkingBass(c, CH.BASS, t + b * bar, root, 1, r, 80);
  }
  // Nylon guitar comping (whole-note chord)
  for (let b = 0; b < 8; b++) {
    const chord = A[b % A.length]!;
    c.chord(CH.GUITAR, chord.map((m) => m + 12), t + b * bar, bar - beat, 50);
  }
  // Bossa kit
  bossaKit(c, t, 8);
  // Strings pad subtly underneath in second half
  for (let b = 4; b < 8; b++) {
    const chord = A[b % A.length]!;
    padChord(c, CH.STRINGS, chord, t + b * bar, bar, 30);
  }
  // Flute melody — singable, descending answers
  const fluteA: Array<[number | null, number]> = [
    [81, 0.5], [83, 0.5], [81, 1], [77, 1], [74, 1],     // A B A F D over Dm7
    [null, 0.5], [83, 0.5], [79, 0.5], [77, 0.5], [74, 1], [71, 1], // - B G F D B over G7
    [72, 1], [76, 1], [79, 1], [76, 1],                  // C E G E over Cmaj7
    [73, 0.5], [76, 0.5], [73, 1], [69, 2],              // C# E C# A over A7
  ];
  c.phrase(CH.LEAD, t + 4 * bar, fluteA, 75);
  t += 8 * bar;

  // ---- B (8 bars): turnaround bridge, no flute, rhodes melody -------
  for (let b = 0; b < 8; b++) {
    const chord = B[b % B.length]!;
    const tt = t + b * bar;
    c.chord(CH.RHODES, chord, tt, Math.round(beat * 1.5), 60);
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 2.5), Math.round(beat * 1.5), 55);
  }
  for (let b = 0; b < 8; b++) {
    const chord = B[b % B.length]!;
    walkingBass(c, CH.BASS, t + b * bar, chord[0]! - 12, 1, r, 80);
  }
  bossaKit(c, t, 8, { kick: 60, snare: 45 });
  // Rhodes solo
  const rhodesSolo: Array<[number | null, number]> = [
    [76, 1], [79, 1], [83, 1], [79, 1],     // over Em7
    [81, 0.5], [79, 0.5], [76, 1], [73, 2], // over A7
    [78, 1], [81, 1], [85, 2],              // over Dmaj7
    [83, 1], [79, 1], [76, 2],              // over G7
    [76, 1], [83, 1], [79, 1], [76, 1],
    [81, 1], [79, 1], [76, 2],
    [78, 0.5], [81, 0.5], [85, 1], [82, 2],
    [83, 1], [79, 1], [76, 2],
  ];
  c.phrase(CH.RHODES, t, rhodesSolo, 80);
  t += 8 * bar;

  // ---- A' (8 bars): full ensemble, flute octave up ------------------
  for (let b = 0; b < 8; b++) {
    const chord = A[b % A.length]!;
    const tt = t + b * bar;
    c.chord(CH.RHODES, chord, tt, Math.round(beat * 1.5), 65);
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 2.5), Math.round(beat * 1.5), 60);
    c.chord(CH.GUITAR, chord.map((m) => m + 12), tt, bar - beat, 55);
    walkingBass(c, CH.BASS, tt, chord[0]! - 12, 1, r, 85);
    padChord(c, CH.STRINGS, chord, tt, bar, 38);
  }
  bossaKit(c, t, 8, { kick: 65, snare: 55 });
  // Flute melody an octave up
  const fluteAp = fluteA.map(([m, b]) => [m === null ? null : m + 12, b] as [number | null, number]);
  c.phrase(CH.LEAD, t, fluteAp, 70);
  t += 8 * bar;

  // ---- Outro (4 bars): resolve --------------------------------------
  const outro = [A[0]!, A[1]!, A[2]!, A[2]!];
  for (let b = 0; b < 4; b++) {
    const chord = outro[b]!;
    c.chord(CH.RHODES, chord, t + b * bar, Math.round(bar * 0.7), 65);
    walkingBass(c, CH.BASS, t + b * bar, chord[0]! - 12, 1, r, 75);
    padChord(c, CH.STRINGS, chord, t + b * bar, bar, 45);
    if (b < 3) {
      c.drum(DRUM.SIDE_STICK, t + b * bar + beat, 50);
      c.drum(DRUM.SIDE_STICK, t + b * bar + beat * 3, 50);
    }
  }
  // Final cymbal-ish accent + rhodes hit
  c.drum(DRUM.RIDE, t + 3 * bar, 70);
  c.chord(CH.RHODES, A[2]!.concat([72 + 12]), t + 3 * bar, bar, 75);

  return c.build();
}

// ===========================================================================
// 3. Atrium Glow — calm daytime ambient (strings + marimba + bell)
// ===========================================================================
function composeAtriumGlow(): Uint8Array {
  const c = new Composer(72);
  c.setProgram(CH.STRINGS, GM.STRINGS_2).setChannel(CH.STRINGS, { vol: 90, pan: 64, reverb: 110 });
  c.setProgram(CH.PAD, GM.WARM_PAD).setChannel(CH.PAD, { vol: 60, pan: 64, reverb: 100 });
  c.setProgram(CH.BASS, GM.ACOUSTIC_BASS).setChannel(CH.BASS, { vol: 70, pan: 64, reverb: 50 });
  c.setProgram(CH.PIANO, GM.MARIMBA).setChannel(CH.PIANO, { vol: 75, pan: 50, reverb: 80 });
  c.setProgram(CH.BELL, GM.GLOCKENSPIEL).setChannel(CH.BELL, { vol: 70, pan: 78, reverb: 110 });
  c.setProgram(CH.LEAD, GM.FLUTE).setChannel(CH.LEAD, { vol: 75, pan: 55, reverb: 95 });

  // Em9 — Am9 — Dmaj7 — Bm7
  const A = [
    [52, 55, 59, 62, 66],
    [57, 60, 64, 67, 71],
    [50, 54, 57, 61, 64],
    [47, 50, 54, 57, 61],
  ];
  // Cmaj9 — G/B — Am9 — F#m7b5
  const B = [
    [48, 52, 55, 59, 62],
    [47, 50, 55, 62, 67],
    [45, 48, 52, 55, 59],
    [42, 45, 48, 52, 56],
  ];

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // ---- Intro (4 bars): just strings + bass --------------------------
  sustainChords(c, CH.STRINGS, t, A, 4, 65);
  sustainChords(c, CH.PAD, t, A, 4, 40);
  bassRoot(c, CH.BASS, t, A, 4, -12, 65);
  t += 4 * bar;

  // ---- A (8 bars): add marimba arp + occasional bell ---------------
  sustainChords(c, CH.STRINGS, t, A, 8, 70);
  sustainChords(c, CH.PAD, t, A, 8, 45);
  bassRoot(c, CH.BASS, t, A, 8, -12, 70);
  for (let b = 0; b < 8; b++) {
    const chord = A[b % A.length]!;
    const tt = t + b * bar;
    if (b % 2 === 0) {
      c.arp(CH.PIANO, [chord[0]! + 12, chord[2]! + 12, chord[3]! + 12, chord[2]! + 12], tt, bar, 55);
    }
    if (b % 3 === 1) {
      c.note(CH.BELL, chord[3]! + 12, tt + Math.round(beat * 1.5), beat * 3, 65);
    }
  }
  t += 8 * bar;

  // ---- B (8 bars): modulation + flute melody -----------------------
  sustainChords(c, CH.STRINGS, t, B, 8, 75);
  sustainChords(c, CH.PAD, t, B, 8, 45);
  bassRoot(c, CH.BASS, t, B, 8, -12, 70);
  // Slow flute melody — chord-tone landings on every strong beat
  const fluteB: Array<[number | null, number]> = [
    [76, 2], [79, 2],   // Cmaj9: E G (chord tones)
    [74, 2], [71, 2],   // G/B: D B (chord tones)
    [72, 2], [76, 2],   // Am9: C E (chord tones)
    [69, 2], [66, 2],   // F#m7b5: A F# (chord tones — was B-G which clashed)
    [76, 2], [79, 2],   // Cmaj9: E G
    [78, 2], [74, 2],   // G/B: F# (Gmaj7 color) — D
    [76, 2], [72, 2],   // Am9: E C
    [69, 4],            // F#m7b5: A held (chord tone — was B which is the 4th)
  ];
  c.phrase(CH.LEAD, t, fluteB, 65);
  // Marimba droplet on bar 3, 5
  c.note(CH.PIANO, B[2]![3]! + 12, t + 2 * bar + beat, beat * 2, 50);
  c.note(CH.PIANO, B[0]![3]! + 12, t + 4 * bar + beat, beat * 2, 50);
  t += 8 * bar;

  // ---- A' (8 bars): denser marimba + bell + flute counterpoint -----
  sustainChords(c, CH.STRINGS, t, A, 8, 75);
  sustainChords(c, CH.PAD, t, A, 8, 50);
  bassRoot(c, CH.BASS, t, A, 8, -12, 70);
  for (let b = 0; b < 8; b++) {
    const chord = A[b % A.length]!;
    const tt = t + b * bar;
    // Marimba arpeggio every bar (denser)
    c.arp(CH.PIANO, [chord[0]! + 12, chord[2]! + 12, chord[3]! + 12, chord[2]! + 12, chord[1]! + 12, chord[2]! + 12, chord[3]! + 12, chord[2]! + 12], tt, bar, 50);
  }
  // Bell every 4 bars
  for (let b = 0; b < 8; b += 4) {
    c.note(CH.BELL, A[b % A.length]![3]! + 12, t + b * bar, beat * 4, 60);
  }
  // Flute counter-melody — chord-tone landings (was: G over Dmaj7, C natural
  // over Bm7, G over Bm7 — all clashed with the chord thirds)
  const fluteAp: Array<[number | null, number]> = [
    [83, 4],            // Em9: B (5th)
    [81, 4],            // Am9: A (root)
    [78, 2], [74, 2],   // Dmaj7: F# D (3rd, root)
    [74, 4],            // Bm7: D (3rd)
    [78, 4],            // Em9: F# (9th color)
    [76, 4],            // Am9: E (5th)
    [74, 2], [71, 2],   // Dmaj7: D B (root, 13)
    [71, 4],            // Bm7: B (root)
  ];
  c.phrase(CH.LEAD, t, fluteAp, 60);
  t += 8 * bar;

  // ---- Outro (4 bars): wind down -----------------------------------
  const outro = [A[0]!, A[2]!, A[3]!, A[0]!];
  for (let b = 0; b < 4; b++) {
    const chord = outro[b]!;
    padChord(c, CH.STRINGS, chord, t + b * bar, bar, 65);
    padChord(c, CH.PAD, chord, t + b * bar, bar, 40);
    c.note(CH.BASS, chord[0]! - 12, t + b * bar, Math.round(bar * 0.95), 60);
  }
  // Final bell pair — keep within the 4-bar outro so the loop is seamless
  c.note(CH.BELL, 76, t + 3 * bar, c.beats(4), 70);
  c.note(CH.BELL, 81, t + 3 * bar + c.beats(1), c.beats(3), 65);

  return c.build();
}

// ===========================================================================
// 4. Rush Hour — driving weekday energy
// ===========================================================================
function composeRushHour(): Uint8Array {
  const c = new Composer(124);
  c.setProgram(CH.PIANO, GM.PIANO).setChannel(CH.PIANO, { vol: 80, pan: 50, reverb: 50 });
  c.setProgram(CH.BASS, GM.SYNTH_BASS_1).setChannel(CH.BASS, { vol: 100, pan: 64, reverb: 25 });
  c.setProgram(CH.PAD, GM.WARM_PAD).setChannel(CH.PAD, { vol: 55, pan: 64, reverb: 80 });
  c.setProgram(CH.LEAD, GM.SAW_LEAD).setChannel(CH.LEAD, { vol: 78, pan: 60, reverb: 60 });
  c.setProgram(CH.EXTRA, GM.BRASS_SECTION).setChannel(CH.EXTRA, { vol: 70, pan: 60, reverb: 60 });
  c.setChannel(CH.DRUMS, { vol: 95, reverb: 40 });

  // Am — F — G — E
  const A = [
    [57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 56, 59],
  ];
  // Dm — Am — F — G
  const B = [
    [50, 53, 57], [57, 60, 64], [53, 57, 60], [55, 59, 62],
  ];

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // ---- Intro (4 bars): kick + bass build ---------------------------
  pulsingBass(c, CH.BASS, t, A, 4, -24, 90);
  for (let b = 0; b < 4; b++) {
    const tt = t + b * bar;
    for (let i = 0; i < 4; i++) c.drum(DRUM.KICK, tt + i * beat, b < 2 ? 75 : 95);
    if (b >= 2) {
      for (let i = 0; i < 8; i++) c.drum(DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.5 + beat * 0.25), 50);
    }
  }
  // Snare crescendo into A
  c.drum(DRUM.SNARE, t + 3 * bar + beat * 3, 70);
  c.drum(DRUM.SNARE, t + 3 * bar + Math.round(beat * 3.5), 90);
  c.drum(DRUM.SNARE, t + 3 * bar + Math.round(beat * 3.75), 105);
  sustainChords(c, CH.PAD, t, A, 4, 30);
  t += 4 * bar;

  // ---- A (8 bars): full kit + pluck riff bars 4-7 -------------------
  pulsingBass(c, CH.BASS, t, A, 8, -24, 95);
  fourOnFloor(c, t, 8, { kick: 100, snare: 95, hat: 50 });
  sustainChords(c, CH.PAD, t, A, 8, 40);
  // Piano stabs on beat 1+3
  for (let b = 0; b < 8; b++) {
    const chord = A[b % A.length]!;
    const tt = t + b * bar;
    c.chord(CH.PIANO, chord, tt, Math.round(beat * 0.5), 70);
    c.chord(CH.PIANO, chord, tt + beat * 2, Math.round(beat * 0.5), 70);
  }
  // Lead riff in bars 4-7 (the "hook")
  const leadA: Array<[number | null, number]> = [
    [69, 0.5], [72, 0.5], [76, 1], [72, 1], [69, 1],   // Am
    [65, 0.5], [69, 0.5], [72, 1], [69, 1], [65, 1],   // F
    [67, 0.5], [71, 0.5], [74, 1], [71, 1], [67, 1],   // G
    [64, 0.5], [68, 0.5], [71, 1], [68, 1], [64, 1],   // E
  ];
  c.phrase(CH.LEAD, t + 4 * bar, leadA, 80);
  t += 8 * bar;

  // ---- B (8 bars): half-time bridge with brass call ----------------
  pulsingBass(c, CH.BASS, t, B, 8, -24, 90);
  for (let b = 0; b < 8; b++) {
    const tt = t + b * bar;
    c.drum(DRUM.KICK, tt, 100);
    c.drum(DRUM.KICK, tt + beat * 2, 85);
    c.drum(DRUM.SNARE, tt + beat * 2, 95);
    for (let i = 0; i < 8; i++) c.drum(DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.5 + beat * 0.25), 45);
  }
  sustainChords(c, CH.PAD, t, B, 8, 50);
  // Brass call-and-response
  for (let b = 0; b < 8; b++) {
    const chord = B[b % B.length]!;
    const tt = t + b * bar;
    if (b % 2 === 0) {
      c.chord(CH.EXTRA, chord.map((m) => m + 12), tt + beat, beat * 2, 80);
    }
  }
  // Lead sax-like over the bridge (Dm-Am-F-G ×2)
  const leadB: Array<[number | null, number]> = [
    [62, 2], [65, 1], [69, 1],          // Dm
    [72, 1.5], [69, 0.5], [64, 2],      // Am: was [65=F held] = ♭6 over Am — now E (5th)
    [69, 1], [65, 1], [62, 2],          // F
    [67, 1], [69, 1], [71, 2],          // G
    [62, 2], [65, 1], [69, 1],          // Dm
    [72, 1.5], [69, 0.5], [64, 2],      // Am: same fix — E (5th) instead of F
    [67, 1], [69, 1], [65, 2],          // F
    [62, 4],                            // G
  ];
  c.phrase(CH.LEAD, t + Math.round(beat * 0.5), leadB, 75);
  t += 8 * bar;

  // ---- A' (8 bars): full energy, lead + brass --------------------
  pulsingBass(c, CH.BASS, t, A, 8, -24, 100);
  fourOnFloor(c, t, 8, { kick: 105, snare: 100, hat: 55, open: 75 });
  sustainChords(c, CH.PAD, t, A, 8, 40);
  for (let b = 0; b < 8; b++) {
    const chord = A[b % A.length]!;
    const tt = t + b * bar;
    c.chord(CH.PIANO, chord, tt, Math.round(beat * 0.5), 75);
    c.chord(CH.PIANO, chord, tt + beat * 2, Math.round(beat * 0.5), 75);
    // Brass stabs on offbeats
    c.chord(CH.EXTRA, chord.map((m) => m + 12), tt + Math.round(beat * 1.5), Math.round(beat * 0.5), 70);
    c.chord(CH.EXTRA, chord.map((m) => m + 12), tt + Math.round(beat * 3.5), Math.round(beat * 0.5), 70);
  }
  // Lead the whole section now, octave up
  const leadAp = leadA.map(([m, b]) => [m === null ? null : m + 12, b] as [number | null, number]);
  c.phrase(CH.LEAD, t, leadAp, 80);
  c.phrase(CH.LEAD, t + 4 * bar, leadA, 75);
  // Fill on last bar
  c.drum(DRUM.SNARE, t + 7 * bar + Math.round(beat * 3.5), 100);
  c.drum(DRUM.SNARE, t + 7 * bar + Math.round(beat * 3.75), 110);
  c.drum(DRUM.CRASH, t + 7 * bar + beat * 3, 90);
  t += 8 * bar;

  // ---- Outro (4 bars): cut + sustain ---------------------------
  for (let b = 0; b < 4; b++) {
    const chord = A[b]!;
    pulsingBass(c, CH.BASS, t + b * bar, [chord], 1, -24, 90);
    if (b < 3) {
      fourOnFloor(c, t + b * bar, 1, { kick: 95, snare: 90, hat: 48 });
      c.chord(CH.PIANO, chord, t + b * bar, Math.round(beat * 0.5), 70);
    } else {
      c.drum(DRUM.KICK, t + b * bar, 110);
      c.drum(DRUM.CRASH, t + b * bar, 100);
      c.chord(CH.PIANO, chord, t + b * bar, bar, 90);
      c.chord(CH.EXTRA, chord.map((m) => m + 12), t + b * bar, bar, 80);
      padChord(c, CH.PAD, chord, t + b * bar, bar, 60);
    }
  }

  return c.build();
}

// ===========================================================================
// 5. Boardroom Hum — corporate, calm, sophisticated
// ===========================================================================
function composeBoardroomHum(): Uint8Array {
  const c = new Composer(86);
  c.setProgram(CH.RHODES, GM.RHODES).setChannel(CH.RHODES, { vol: 95, pan: 60, reverb: 70 });
  c.setProgram(CH.BASS, GM.ACOUSTIC_BASS).setChannel(CH.BASS, { vol: 90, pan: 64, reverb: 35 });
  c.setProgram(CH.STRINGS, GM.STRINGS_2).setChannel(CH.STRINGS, { vol: 75, pan: 64, reverb: 100 });
  c.setProgram(CH.LEAD, GM.FLUTE).setChannel(CH.LEAD, { vol: 80, pan: 55, reverb: 85 });
  c.setProgram(CH.PIANO, GM.VIBES).setChannel(CH.PIANO, { vol: 65, pan: 75, reverb: 90 });
  c.setChannel(CH.DRUMS, { vol: 60, reverb: 50 });

  // Bbmaj7 — Cm7 — Fm7 — Eb7
  const A = [
    [58, 62, 65, 69],
    [60, 63, 67, 70],
    [53, 56, 60, 63],
    [51, 55, 58, 61],
  ];
  // Eb — Ab — Bb — Bb7
  const B = [
    [51, 55, 58, 62],
    [56, 60, 63, 67],
    [58, 62, 65, 69],
    [58, 62, 65, 68],
  ];

  const bar = c.bars(1);
  const beat = c.beats(1);
  const r = rng(86);
  let t = 0;

  // ---- Intro (4 bars): solo rhodes + walking bass last 2 bars -----
  for (let b = 0; b < 4; b++) {
    const chord = A[b]!;
    c.chord(CH.RHODES, chord.slice(1), t + b * bar, Math.round(beat * 1.6), 60);
    c.chord(CH.RHODES, chord.slice(1), t + b * bar + Math.round(beat * 2.5), Math.round(beat * 1.6), 55);
    if (b >= 2) {
      walkingBass(c, CH.BASS, t + b * bar, chord[0]! - 12, 1, r, 80);
    }
  }
  t += 4 * bar;

  // ---- A (8 bars): full ensemble, flute melody bars 4-7 ----------
  compBeats13(c, CH.RHODES, t, A.map((ch) => ch.slice(1)), 8, 60);
  for (let b = 0; b < 8; b++) {
    walkingBass(c, CH.BASS, t + b * bar, A[b % A.length]![0]! - 12, 1, r, 80);
  }
  sustainChords(c, CH.STRINGS, t, A, 8, 55);
  for (let b = 0; b < 8; b++) {
    const tt = t + b * bar;
    c.drum(DRUM.KICK_SOFT, tt, 50);
    c.drum(DRUM.SIDE_STICK, tt + beat * 2, 45);
    c.drum(DRUM.HAT_CLOSED, tt + beat, 32);
    c.drum(DRUM.HAT_CLOSED, tt + beat * 3, 32);
  }
  // Flute "topline" enters in second half
  const fluteA: Array<[number | null, number]> = [
    [70, 2], [72, 1], [70, 1],         // Bb C Bb over Bbmaj7
    [72, 1], [70, 1], [68, 2],         // C Bb Ab over Cm7
    [72, 1], [75, 1], [77, 2],         // C Eb F over Fm7
    [74, 0.5], [72, 0.5], [70, 1], [67, 2], // D C Bb G over Eb7
  ];
  c.phrase(CH.LEAD, t + 4 * bar + Math.round(beat * 0.5), fluteA, 70);
  t += 8 * bar;

  // ---- B (8 bars): bridge with vibes counter-melody --------------
  compBeats13(c, CH.RHODES, t, B.map((ch) => ch.slice(1)), 8, 65);
  for (let b = 0; b < 8; b++) {
    walkingBass(c, CH.BASS, t + b * bar, B[b % B.length]![0]! - 12, 1, r, 80);
  }
  sustainChords(c, CH.STRINGS, t, B, 8, 60);
  // Vibes arpeggio
  for (let b = 0; b < 8; b++) {
    const chord = B[b % B.length]!;
    c.arp(CH.PIANO, [chord[0]! + 12, chord[2]! + 12, chord[3]! + 12, chord[2]! + 12], t + b * bar, bar, 55);
  }
  for (let b = 0; b < 8; b++) {
    const tt = t + b * bar;
    c.drum(DRUM.KICK_SOFT, tt, 55);
    c.drum(DRUM.SIDE_STICK, tt + beat * 2, 50);
  }
  t += 8 * bar;

  // ---- A' (8 bars): flute throughout -----------------------------
  compBeats13(c, CH.RHODES, t, A.map((ch) => ch.slice(1)), 8, 65);
  for (let b = 0; b < 8; b++) {
    walkingBass(c, CH.BASS, t + b * bar, A[b % A.length]![0]! - 12, 1, r, 82);
  }
  sustainChords(c, CH.STRINGS, t, A, 8, 60);
  for (let b = 0; b < 8; b++) {
    const tt = t + b * bar;
    c.drum(DRUM.KICK_SOFT, tt, 55);
    c.drum(DRUM.SIDE_STICK, tt + beat * 2, 50);
    c.drum(DRUM.HAT_CLOSED, tt + beat, 38);
    c.drum(DRUM.HAT_CLOSED, tt + beat * 3, 38);
  }
  // Flute melody throughout, octave higher in the second half
  c.phrase(CH.LEAD, t + Math.round(beat * 0.5), fluteA, 70);
  const fluteAp = fluteA.map(([m, b]) => [m === null ? null : m + 12, b] as [number | null, number]);
  c.phrase(CH.LEAD, t + 4 * bar + Math.round(beat * 0.5), fluteAp, 65);
  t += 8 * bar;

  // ---- Outro (4 bars): IV - V - I - I tag -----------------------
  const outro = [A[2]!, A[3]!, A[0]!, A[0]!];
  for (let b = 0; b < 4; b++) {
    const chord = outro[b]!;
    c.chord(CH.RHODES, chord.slice(1), t + b * bar, Math.round(bar * 0.95), 65);
    walkingBass(c, CH.BASS, t + b * bar, chord[0]! - 12, 1, r, 75);
    padChord(c, CH.STRINGS, chord, t + b * bar, bar, 65);
  }
  c.chord(CH.RHODES, A[0]!, t + 3 * bar, bar, 80);

  return c.build();
}

// ===========================================================================
// 6. Garden Court — pastoral (nylon guitar + flute + strings)
// ===========================================================================
function composeGardenCourt(): Uint8Array {
  const c = new Composer(78);
  c.setProgram(CH.GUITAR, GM.NYLON_GUITAR).setChannel(CH.GUITAR, { vol: 95, pan: 55, reverb: 80 });
  c.setProgram(CH.LEAD, GM.FLUTE).setChannel(CH.LEAD, { vol: 80, pan: 70, reverb: 90 });
  c.setProgram(CH.STRINGS, GM.STRINGS_2).setChannel(CH.STRINGS, { vol: 65, pan: 64, reverb: 105 });
  c.setProgram(CH.PIANO, GM.HARP).setChannel(CH.PIANO, { vol: 70, pan: 45, reverb: 95 });
  c.setProgram(CH.BASS, GM.ACOUSTIC_BASS).setChannel(CH.BASS, { vol: 70, pan: 64, reverb: 50 });
  c.setProgram(CH.EXTRA, GM.OBOE).setChannel(CH.EXTRA, { vol: 65, pan: 35, reverb: 95 });

  // G — D/F# — Em — C
  const A = [
    [55, 59, 62, 67],
    [54, 57, 62, 66],
    [52, 55, 59, 64],
    [60, 64, 67, 72],
  ];
  // C — D — Em — Bm
  const B = [
    [60, 64, 67, 72],
    [50, 54, 57, 62],
    [52, 55, 59, 64],
    [47, 50, 54, 59],
  ];

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // ---- Intro (4 bars): pad + harp + flute call --------------------
  sustainChords(c, CH.STRINGS, t, A, 4, 55);
  for (let b = 0; b < 4; b++) {
    const chord = A[b]!;
    c.arp(CH.PIANO, [chord[0]!, chord[1]!, chord[2]!, chord[3]!, chord[2]! + 12, chord[3]! + 12], t + b * bar, bar, 55);
  }
  c.note(CH.LEAD, 79, t + bar + Math.round(beat * 0.5), beat * 1.2, 65);
  c.note(CH.LEAD, 81, t + bar + beat * 2, beat * 1.6, 70);
  c.note(CH.LEAD, 83, t + 3 * bar + Math.round(beat * 0.5), beat * 2.5, 70);
  bassRoot(c, CH.BASS, t, A, 4, -12, 65);
  t += 4 * bar;

  // ---- A (8 bars): full pastoral, flute melody --------------------
  sustainChords(c, CH.STRINGS, t, A, 8, 60);
  // Nylon guitar arpeggio (8 notes per bar)
  for (let b = 0; b < 8; b++) {
    const chord = A[b % A.length]!;
    const tt = t + b * bar;
    const arp = [chord[0]!, chord[1]!, chord[2]!, chord[3]!, chord[2]! + 12, chord[3]! + 12, chord[2]!, chord[1]!];
    c.arp(CH.GUITAR, arp, tt, bar, 60, 0.85);
  }
  bassRoot(c, CH.BASS, t, A, 8, -12, 70);
  // Flute melody — different per chord
  const fluteA: Array<[number | null, number]> = [
    [79, 1], [78, 0.5], [76, 1.5], [74, 1],         // over G
    [78, 1], [76, 0.5], [74, 0.5], [73, 1], [71, 1], // over D/F#
    [76, 1], [74, 1], [71, 2],                       // over Em
    [72, 0.5], [76, 0.5], [79, 1], [76, 1], [72, 1], // over C
  ];
  c.phrase(CH.LEAD, t + 2 * bar + Math.round(beat * 0.25), fluteA, 75);
  c.phrase(CH.LEAD, t + 6 * bar + Math.round(beat * 0.25), fluteA, 70);
  t += 8 * bar;

  // ---- B (8 bars): bridge with oboe counter-melody ---------------
  sustainChords(c, CH.STRINGS, t, B, 8, 65);
  bassRoot(c, CH.BASS, t, B, 8, -12, 70);
  for (let b = 0; b < 8; b++) {
    const chord = B[b % B.length]!;
    const tt = t + b * bar;
    const arp = [chord[0]!, chord[2]!, chord[3]!, chord[2]!];
    c.arp(CH.PIANO, arp, tt, bar, 50);
    c.arp(CH.GUITAR, [chord[0]!, chord[2]!, chord[1]!, chord[3]!], tt, bar, 55, 0.85);
  }
  // Oboe + flute duet
  const oboe: Array<[number | null, number]> = [
    [72, 2], [76, 2],   // C E over C
    [74, 2], [78, 2],   // D F# over D
    [76, 2], [79, 2],   // E G over Em
    [78, 2], [74, 2],   // F# D over Bm
    [79, 2], [76, 2],
    [78, 2], [74, 2],
    [76, 2], [72, 2],
    [71, 4],
  ];
  c.phrase(CH.EXTRA, t, oboe, 65);
  // Flute weaves above
  const fluteB: Array<[number | null, number]> = [
    [null, 1], [84, 1], [83, 2],
    [null, 1], [83, 1], [81, 2],
    [null, 1], [81, 1], [79, 2],
    [null, 1], [78, 1], [76, 2],
    [null, 1], [83, 1], [81, 2],
    [null, 1], [81, 1], [79, 2],
    [null, 1], [79, 1], [76, 2],
    [74, 4],
  ];
  c.phrase(CH.LEAD, t, fluteB, 60);
  t += 8 * bar;

  // ---- A' (8 bars): two harp voices in counterpoint --------------
  sustainChords(c, CH.STRINGS, t, A, 8, 65);
  bassRoot(c, CH.BASS, t, A, 8, -12, 70);
  for (let b = 0; b < 8; b++) {
    const chord = A[b % A.length]!;
    const tt = t + b * bar;
    // Harp voice 1 (low)
    const arp1 = [chord[0]!, chord[2]!, chord[1]!, chord[3]!];
    c.arp(CH.PIANO, arp1, tt, bar, 60);
    // Guitar voice (high counter)
    const arp2 = [chord[1]! + 12, chord[3]! + 12, chord[2]! + 12, chord[0]! + 12];
    c.arp(CH.GUITAR, arp2, tt + Math.round(beat * 0.5), bar, 50, 0.7);
  }
  // Flute in upper register, simpler line
  const flutePeak: Array<[number | null, number]> = [
    [83, 2], [86, 2], [83, 2], [78, 2],
    [81, 2], [83, 2], [81, 2], [76, 2],
    [83, 2], [86, 2], [83, 2], [79, 2],
    [78, 2], [76, 2], [72, 4],
  ];
  c.phrase(CH.LEAD, t, flutePeak, 70);
  t += 8 * bar;

  // ---- Outro (4 bars): descending arp ---------------------------
  const outro = [A[3]!, A[2]!, A[1]!, A[0]!];
  for (let b = 0; b < 4; b++) {
    const chord = outro[b]!;
    padChord(c, CH.STRINGS, chord, t + b * bar, bar, 60);
    c.note(CH.BASS, chord[0]! - 12, t + b * bar, Math.round(bar * 0.95), 65);
    c.arp(CH.PIANO, [chord[3]!, chord[2]!, chord[1]!, chord[0]!], t + b * bar, bar, 55);
  }
  // Final flute long note — kept within the outro bar so the loop is seamless
  c.note(CH.LEAD, 79, t + 3 * bar, c.beats(4), 70);

  return c.build();
}

// ===========================================================================
// 7. Neon Promenade — synthwave evening
// ===========================================================================
function composeNeonPromenade(): Uint8Array {
  const c = new Composer(100);
  c.setProgram(CH.LEAD, GM.SAW_LEAD).setChannel(CH.LEAD, { vol: 80, pan: 64, reverb: 80 });
  c.setProgram(CH.BASS, GM.SYNTH_BASS_1).setChannel(CH.BASS, { vol: 105, pan: 64, reverb: 30 });
  c.setProgram(CH.PAD, GM.WARM_PAD).setChannel(CH.PAD, { vol: 70, pan: 64, reverb: 100 });
  c.setProgram(CH.RHODES, GM.RHODES).setChannel(CH.RHODES, { vol: 60, pan: 60, reverb: 70 });
  c.setProgram(CH.EXTRA, GM.SYNTH_BRASS_1).setChannel(CH.EXTRA, { vol: 75, pan: 60, reverb: 70 });
  c.setChannel(CH.DRUMS, { vol: 90, reverb: 65 });

  // Em — C — G — Bm
  const A = [
    [52, 55, 59, 64],
    [60, 64, 67, 72],
    [55, 59, 62, 67],
    [59, 62, 66, 71],
  ];
  // Am — F — C — G  (uplifting bridge)
  const B = [
    [57, 60, 64, 69],
    [53, 57, 60, 65],
    [60, 64, 67, 72],
    [55, 59, 62, 67],
  ];

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // ---- Intro (4 bars): pad swell, bass joins ---------------------
  sustainChords(c, CH.PAD, t, A, 4, 55);
  for (let b = 2; b < 4; b++) {
    const chord = A[b]!;
    pulsingBass(c, CH.BASS, t + b * bar, [chord], 1, -24, 95);
  }
  // Build with claps
  for (let i = 0; i < 4; i++) {
    c.drum(DRUM.CLAP, t + 3 * bar + i * Math.round(beat * 0.5) + beat * 2, 60 + i * 12);
  }
  t += 4 * bar;

  // ---- A (8 bars): full synthwave -------------------------------
  sustainChords(c, CH.PAD, t, A, 8, 60);
  pulsingBass(c, CH.BASS, t, A, 8, -24, 100);
  for (let b = 0; b < 8; b++) {
    const tt = t + b * bar;
    c.drum(DRUM.KICK, tt, 105);
    c.drum(DRUM.KICK, tt + beat * 2, 105);
    c.drum(DRUM.CLAP, tt + beat, 95);
    c.drum(DRUM.CLAP, tt + beat * 3, 95);
    for (let i = 0; i < 8; i++) c.drum(DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.5 + beat * 0.25), 50);
  }
  // Rhodes comp on offbeats
  for (let b = 0; b < 8; b++) {
    const chord = A[b % A.length]!;
    const tt = t + b * bar;
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 0.5), Math.round(beat * 0.5), 55);
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 2.5), Math.round(beat * 0.5), 55);
  }
  // Lead arpeggio bars 4-7
  for (let b = 4; b < 8; b++) {
    const chord = A[b % A.length]!;
    const arp = [chord[1]! + 12, chord[2]! + 12, chord[3]! + 12, chord[2]! + 12, chord[1]! + 12, chord[2]! + 12, chord[3]! + 12, chord[2]! + 19];
    c.arp(CH.LEAD, arp, t + b * bar, bar, 70);
  }
  t += 8 * bar;

  // ---- B (8 bars): soaring bridge ------------------------------
  sustainChords(c, CH.PAD, t, B, 8, 70);
  pulsingBass(c, CH.BASS, t, B, 8, -24, 100);
  for (let b = 0; b < 8; b++) {
    const tt = t + b * bar;
    c.drum(DRUM.KICK, tt, 110);
    c.drum(DRUM.KICK, tt + beat * 2, 110);
    c.drum(DRUM.CLAP, tt + beat, 100);
    c.drum(DRUM.CLAP, tt + beat * 3, 100);
  }
  // Synth brass stabs every 2 bars
  for (let b = 0; b < 8; b += 2) {
    const chord = B[b % B.length]!;
    c.chord(CH.EXTRA, chord, t + b * bar, beat, 90);
  }
  // Soaring lead — composed over the whole bridge (Am-F-C-G ×2)
  const leadB: Array<[number | null, number]> = [
    [69, 1], [72, 1], [76, 2],          // Am: A C E ✓
    [77, 1], [76, 1], [72, 2],          // F: F E C ✓
    [76, 0.5], [79, 0.5], [81, 1], [84, 2], // C: E G A C ✓
    [79, 1], [76, 1], [74, 2],          // G: G E D — was [72=C held] = perfect 4th over G; now D (5th)
    [69, 1], [72, 1], [76, 1], [79, 1], // Am
    [77, 1], [76, 1], [72, 2],          // F
    [76, 1], [79, 1], [84, 2],          // C
    [79, 1], [76, 1], [74, 2],          // G: same fix — D instead of C
  ];
  c.phrase(CH.LEAD, t + Math.round(beat * 0.5), leadB, 90);
  // Crescendo into A'
  for (let i = 0; i < 4; i++) {
    c.drum(DRUM.SNARE, t + 7 * bar + beat * 3 + i * Math.round(beat * 0.25), 75 + i * 10);
  }
  t += 8 * bar;

  // ---- A' (8 bars): full kit + open hat fills -------------------
  sustainChords(c, CH.PAD, t, A, 8, 60);
  pulsingBass(c, CH.BASS, t, A, 8, -24, 105);
  for (let b = 0; b < 8; b++) {
    const tt = t + b * bar;
    c.drum(DRUM.KICK, tt, 110);
    c.drum(DRUM.KICK, tt + beat * 2, 110);
    c.drum(DRUM.CLAP, tt + beat, 100);
    c.drum(DRUM.CLAP, tt + beat * 3, 100);
    for (let i = 0; i < 16; i++) {
      const isOpen = i === 14;
      c.drum(isOpen ? DRUM.HAT_OPEN : DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.25), isOpen ? 75 : i % 4 === 0 ? 60 : 45);
    }
    c.chord(CH.RHODES, A[b % A.length]!, tt + Math.round(beat * 0.5), Math.round(beat * 0.5), 60);
    c.chord(CH.RHODES, A[b % A.length]!, tt + Math.round(beat * 2.5), Math.round(beat * 0.5), 60);
  }
  // Lead arpeggio throughout
  for (let b = 0; b < 8; b++) {
    const chord = A[b % A.length]!;
    const arp = [chord[1]! + 12, chord[2]! + 12, chord[3]! + 12, chord[2]! + 12, chord[1]! + 12, chord[2]! + 12, chord[3]! + 12, chord[2]! + 19];
    c.arp(CH.LEAD, arp, t + b * bar, bar, 75);
  }
  t += 8 * bar;

  // ---- Outro (4 bars): pad fade with final stabs ----------------
  for (let b = 0; b < 4; b++) {
    const chord = A[b]!;
    padChord(c, CH.PAD, chord, t + b * bar, bar, 60);
    if (b < 2) {
      pulsingBass(c, CH.BASS, t + b * bar, [chord], 1, -24, 95);
      c.drum(DRUM.KICK, t + b * bar, 105);
      c.drum(DRUM.KICK, t + b * bar + beat * 2, 105);
      c.drum(DRUM.CLAP, t + b * bar + beat, 100);
      c.drum(DRUM.CLAP, t + b * bar + beat * 3, 100);
    }
    if (b === 3) {
      c.chord(CH.EXTRA, chord, t + b * bar, bar, 100);
      c.drum(DRUM.CRASH, t + b * bar, 110);
    }
  }

  return c.build();
}

// ===========================================================================
// 8. Datacenter Drift — minimal techno
// ===========================================================================
function composeDatacenterDrift(): Uint8Array {
  const c = new Composer(120);
  c.setProgram(CH.PAD, GM.WARM_PAD).setChannel(CH.PAD, { vol: 75, pan: 64, reverb: 100 });
  c.setProgram(CH.RHODES, GM.RHODES).setChannel(CH.RHODES, { vol: 65, pan: 70, reverb: 75 });
  c.setProgram(CH.BASS, GM.SYNTH_BASS_2).setChannel(CH.BASS, { vol: 95, pan: 64, reverb: 40 });
  c.setProgram(CH.PIANO, GM.MARIMBA).setChannel(CH.PIANO, { vol: 60, pan: 50, reverb: 80 });
  c.setProgram(CH.BELL, GM.GLOCKENSPIEL).setChannel(CH.BELL, { vol: 65, pan: 80, reverb: 110 });
  c.setProgram(CH.LEAD, GM.SAW_LEAD).setChannel(CH.LEAD, { vol: 65, pan: 60, reverb: 75 });
  c.setChannel(CH.DRUMS, { vol: 85, reverb: 50 });

  const A = [[57, 60, 64, 67, 71]];  // Am9
  const B = [[50, 53, 57, 60, 64]];  // Dm9

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // ---- Intro (4 bars): kick + slow bass build --------------------
  for (let b = 0; b < 4; b++) {
    const tt = t + b * bar;
    sustainChords(c, CH.PAD, tt, A, 1, 60 + b * 5);
    for (let i = 0; i < 4; i++) c.drum(DRUM.KICK, tt + i * beat, 60 + b * 12);
    c.note(CH.BASS, 33, tt, bar, 70 + b * 5);
  }
  t += 4 * bar;

  // ---- A (16 bars): main groove ---------------------------------
  for (let b = 0; b < 16; b++) {
    const chord = A[0]!;
    const tt = t + b * bar;
    // Off-beat chord stab
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 0.5), Math.round(beat * 1.2), 55);
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 2.5), Math.round(beat * 1.2), 55);
    if (b % 2 === 0) {
      c.note(CH.BASS, 33, tt, bar, 80);
    }
    // Four-on-the-floor
    for (let i = 0; i < 4; i++) c.drum(DRUM.KICK, tt + i * beat, 95);
    for (let i = 0; i < 8; i++) {
      const isOpen = i === 6;
      c.drum(isOpen ? DRUM.HAT_OPEN : DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.5 + beat * 0.25), isOpen ? 70 : 45);
    }
    if (b % 8 === 3) c.drum(DRUM.SIDE_STICK, tt + Math.round(beat * 2.75), 65);
    // Bell motif every 4 bars
    if (b % 4 === 0) {
      c.note(CH.BELL, chord[1 + Math.floor(b / 4) % 3]! + 12, tt + Math.round(beat * 0.5), beat * 2, 65);
    }
    sustainChords(c, CH.PAD, tt, A, 1, 65);
  }
  t += 16 * bar;

  // ---- B (8 bars): modulation, no kick, focus on melodics --------
  for (let b = 0; b < 8; b++) {
    const chord = B[0]!;
    const tt = t + b * bar;
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 0.5), Math.round(beat * 1.4), 60);
    c.note(CH.BASS, 26, tt, bar, 75);
    sustainChords(c, CH.PAD, tt, B, 1, 70);
    // Half-time kick
    c.drum(DRUM.KICK, tt, 80);
    c.drum(DRUM.KICK, tt + beat * 2, 75);
  }
  // Bell descant — composed
  const bellNotes = [76, 79, 81, 79, 76, 74, 72, 74];
  for (let b = 0; b < 8; b++) {
    c.note(CH.BELL, bellNotes[b]!, t + b * bar + beat, beat * 2.5, 65);
  }
  t += 8 * bar;

  // ---- A' (16 bars): denser, with lead synth riff ---------------
  for (let b = 0; b < 16; b++) {
    const chord = A[0]!;
    const tt = t + b * bar;
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 0.5), Math.round(beat * 1.2), 60);
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 2.5), Math.round(beat * 1.2), 60);
    if (b % 2 === 0) c.note(CH.BASS, 33, tt, bar, 85);
    for (let i = 0; i < 4; i++) c.drum(DRUM.KICK, tt + i * beat, 100);
    for (let i = 0; i < 8; i++) {
      const isOpen = i === 6;
      c.drum(isOpen ? DRUM.HAT_OPEN : DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.5 + beat * 0.25), isOpen ? 75 : 50);
    }
    if (b % 4 === 0) {
      c.note(CH.BELL, chord[1 + Math.floor(b / 4) % 3]! + 12, tt + Math.round(beat * 0.5), beat * 2, 70);
    }
    // Marimba "data packet" every 3 bars
    if (b % 3 === 1) {
      c.note(CH.PIANO, chord[2]! + 12, tt + Math.round(beat * 1.25), Math.round(beat * 0.5), 55);
      c.note(CH.PIANO, chord[3]! + 12, tt + Math.round(beat * 1.75), Math.round(beat * 0.5), 55);
    }
    // Lead saw arp in the second half
    if (b >= 8) {
      const arp = [chord[1]! + 12, chord[2]! + 12, chord[3]! + 12, chord[4]! + 12];
      c.arp(CH.LEAD, arp, tt, bar, 60);
    }
    sustainChords(c, CH.PAD, tt, A, 1, 65);
  }
  t += 16 * bar;

  // ---- Outro (8 bars): kick + bass slowly fade ------------------
  for (let b = 0; b < 8; b++) {
    const chord = A[0]!;
    const tt = t + b * bar;
    sustainChords(c, CH.PAD, tt, A, 1, 65);
    c.note(CH.BASS, 33, tt, bar, 80 - b * 8);
    for (let i = 0; i < 4; i++) c.drum(DRUM.KICK, tt + i * beat, 95 - b * 10);
  }

  return c.build();
}

// ===========================================================================
// 9. Penthouse Velvet — slow lounge with sax
// ===========================================================================
function composePenthouseVelvet(): Uint8Array {
  const c = new Composer(72);
  c.setProgram(CH.RHODES, GM.RHODES).setChannel(CH.RHODES, { vol: 95, pan: 60, reverb: 80 });
  c.setProgram(CH.BASS, GM.ACOUSTIC_BASS).setChannel(CH.BASS, { vol: 90, pan: 64, reverb: 40 });
  c.setProgram(CH.STRINGS, GM.STRINGS_2).setChannel(CH.STRINGS, { vol: 65, pan: 64, reverb: 105 });
  c.setProgram(CH.LEAD, GM.ALTO_SAX).setChannel(CH.LEAD, { vol: 90, pan: 55, reverb: 90 });
  c.setProgram(CH.PIANO, GM.VIBES).setChannel(CH.PIANO, { vol: 60, pan: 75, reverb: 95 });
  c.setChannel(CH.DRUMS, { vol: 55, reverb: 55 });

  // Fm7 — Bb7 — Ebmaj7 — Abmaj7
  const A = [
    [53, 56, 60, 63],
    [58, 62, 65, 68],
    [51, 55, 58, 62],
    [56, 60, 63, 67],
  ];
  // Dm7b5 — G7 — Cm7 — Cm7
  const B = [
    [50, 53, 56, 60],
    [55, 59, 62, 65],
    [60, 63, 67, 70],
    [60, 63, 67, 70],
  ];

  const bar = c.bars(1);
  const beat = c.beats(1);
  const r = rng(70);
  let t = 0;

  // ---- Intro (4 bars): solo rhodes ballad-style ----------------
  for (let b = 0; b < 4; b++) {
    const chord = A[b]!;
    c.chord(CH.RHODES, chord, t + b * bar, beat * 2, 65);
    if (b >= 2) {
      walkingBass(c, CH.BASS, t + b * bar, chord[0]! - 12, 1, r, 75);
    }
  }
  sustainChords(c, CH.STRINGS, t, A, 4, 50);
  t += 4 * bar;

  // ---- A (8 bars): full ensemble, sax bars 4-7 -----------------
  sustainChords(c, CH.STRINGS, t, A, 8, 55);
  for (let b = 0; b < 8; b++) {
    c.chord(CH.RHODES, A[b % A.length]!, t + b * bar, beat * 2, 65);
    walkingBass(c, CH.BASS, t + b * bar, A[b % A.length]![0]! - 12, 1, r, 80);
  }
  brushedJazzKit(c, t, 8);
  // Sax melody
  const saxA: Array<[number | null, number]> = [
    [72, 1.5], [70, 0.5], [68, 1], [65, 1],     // C Bb Ab F over Fm7
    [70, 0.5], [72, 0.5], [70, 1], [68, 1], [65, 1], // Bb C Bb Ab F over Bb7
    [75, 1.5], [72, 0.5], [70, 2],              // Eb C Bb over Ebmaj7
    [68, 1], [70, 1], [72, 2],                  // Ab Bb C over Abmaj7
  ];
  c.phrase(CH.LEAD, t + 4 * bar + Math.round(beat * 0.5), saxA, 80);
  t += 8 * bar;

  // ---- B (8 bars): turnaround with sax climbing ---------------
  sustainChords(c, CH.STRINGS, t, B, 8, 60);
  for (let b = 0; b < 8; b++) {
    const chord = B[b % B.length]!;
    const tt = t + b * bar;
    c.chord(CH.RHODES, chord, tt, beat, 60);
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 1.5), beat, 55);
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 2.5), beat, 60);
    walkingBass(c, CH.BASS, tt, chord[0]! - 12, 1, r, 80);
  }
  brushedJazzKit(c, t, 8, { snare: 50 });
  // Sax climbs through the turnaround
  const saxB: Array<[number | null, number]> = [
    [62, 2], [65, 1], [67, 1],   // over Dm7b5
    [69, 1], [67, 1], [63, 2],   // over G7
    [62, 1], [67, 1], [70, 2],   // over Cm7
    [72, 1], [70, 1], [67, 2],
    [70, 1], [72, 1], [74, 2],
    [75, 1], [72, 1], [70, 2],
    [72, 1], [75, 1], [79, 2],
    [75, 1], [72, 1], [70, 2],
  ];
  c.phrase(CH.LEAD, t + Math.round(beat * 0.5), saxB, 80);
  t += 8 * bar;

  // ---- A' (8 bars): sax climax, octave up ---------------------
  sustainChords(c, CH.STRINGS, t, A, 8, 60);
  for (let b = 0; b < 8; b++) {
    c.chord(CH.RHODES, A[b % A.length]!, t + b * bar, beat * 2.2, 70);
    walkingBass(c, CH.BASS, t + b * bar, A[b % A.length]![0]! - 12, 1, r, 80);
  }
  brushedJazzKit(c, t, 8, { snare: 50 });
  // Vibes counter-melody on top
  for (let b = 0; b < 8; b++) {
    const chord = A[b % A.length]!;
    const tt = t + b * bar;
    c.note(CH.PIANO, chord[3]! + 12, tt, beat * 3.5, 50);
  }
  // Sax octave up — climax
  const saxAp: Array<[number | null, number]> = [
    [84, 1], [82, 1], [80, 1], [77, 1],
    [82, 0.5], [84, 0.5], [82, 1], [80, 1], [77, 1],
    [87, 1.5], [84, 0.5], [82, 2],
    [80, 1], [82, 1], [84, 2],
  ];
  c.phrase(CH.LEAD, t + Math.round(beat * 0.5), saxAp, 75);
  t += 8 * bar;

  // ---- Outro (4 bars): IV-iii-I-I final ---------------------
  const outro = [A[3]!, A[2]!, A[0]!, A[0]!];
  for (let b = 0; b < 4; b++) {
    const chord = outro[b]!;
    c.chord(CH.RHODES, chord, t + b * bar, Math.round(bar * 0.95), 70);
    walkingBass(c, CH.BASS, t + b * bar, chord[0]! - 12, 1, r, 70);
    padChord(c, CH.STRINGS, chord, t + b * bar, bar, 65);
  }
  // Final sax note — kept within the outro bar so the loop is seamless
  c.note(CH.LEAD, 65, t + 3 * bar, c.beats(4), 65);

  return c.build();
}

// ===========================================================================
// 10. Concrete Bloom — Reich-style minimalist phasing (marimba duet)
// ===========================================================================
function composeConcreteBloom(): Uint8Array {
  const c = new Composer(108);
  c.setProgram(CH.PIANO, GM.MARIMBA).setChannel(CH.PIANO, { vol: 95, pan: 30, reverb: 70 });
  c.setProgram(CH.EXTRA, GM.MARIMBA).setChannel(CH.EXTRA, { vol: 80, pan: 95, reverb: 70 });
  c.setProgram(CH.STRINGS, GM.STRINGS_2).setChannel(CH.STRINGS, { vol: 50, pan: 64, reverb: 110 });
  c.setProgram(CH.BELL, GM.GLOCKENSPIEL).setChannel(CH.BELL, { vol: 70, pan: 64, reverb: 110 });
  c.setProgram(CH.BASS, GM.ACOUSTIC_BASS).setChannel(CH.BASS, { vol: 65, pan: 64, reverb: 50 });

  const C_MAJ = [60, 64, 67, 71, 74];
  const A_MIN = [57, 60, 64, 67, 71];
  const motifA = [60, 64, 67, 64, 60, 67, 71, 67];
  const motifAm = [57, 60, 64, 60, 57, 64, 67, 64];

  const bar = c.bars(1);
  const beat = c.beats(1);
  const eighth = c.beats(0.5);
  let t = 0;

  // ---- Intro (4 bars): solo marimba, fading in -----------------
  c.note(CH.BASS, 36, t, c.bars(4), 60);
  for (let b = 0; b < 4; b++) {
    const tt = t + b * bar;
    padChord(c, CH.STRINGS, [48, 60], tt, bar, 30 + b * 8);
    for (let i = 0; i < motifA.length; i++) {
      c.note(CH.PIANO, motifA[i]!, tt + i * eighth, Math.round(eighth * 1.1), 50 + b * 8);
    }
  }
  t += 4 * bar;

  // ---- A (16 bars): two phasing voices --------------------------
  for (let b = 0; b < 16; b++) {
    const tt = t + b * bar;
    padChord(c, CH.STRINGS, [48, 60, 64], tt, bar, 45);
    c.note(CH.BASS, 36, tt, bar, 65);
    // Voice A on grid
    for (let i = 0; i < motifA.length; i++) {
      c.note(CH.PIANO, motifA[i]!, tt + i * eighth, Math.round(eighth * 1.1), 75);
    }
    // Voice B phases — lags 1/16 every bar (16 cycles per phase round-trip)
    const phaseDelay = Math.round((b % 16) * eighth / 16);
    for (let i = 0; i < motifA.length; i++) {
      c.note(CH.EXTRA, motifA[i]! + 12, tt + i * eighth + phaseDelay, Math.round(eighth * 1.1), 60);
    }
    if (b % 4 === 0) {
      c.note(CH.BELL, [72, 76, 79][Math.floor(b / 4) % 3]!, tt, beat * 4, 60);
    }
  }
  t += 16 * bar;

  // ---- B (8 bars): modulation to A minor ------------------------
  for (let b = 0; b < 8; b++) {
    const tt = t + b * bar;
    padChord(c, CH.STRINGS, [45, 57, 60], tt, bar, 50);
    c.note(CH.BASS, 33, tt, bar, 65);
    for (let i = 0; i < motifAm.length; i++) {
      c.note(CH.PIANO, motifAm[i]!, tt + i * eighth, Math.round(eighth * 1.1), 75);
      c.note(CH.EXTRA, motifAm[i]! + 12, tt + i * eighth + eighth, Math.round(eighth * 1.1), 55);
    }
    if (b % 4 === 0) {
      c.note(CH.BELL, 72, tt, beat * 4, 65);
    }
  }
  t += 8 * bar;

  // ---- A' (16 bars): three voices in counterpoint --------------
  for (let b = 0; b < 16; b++) {
    const tt = t + b * bar;
    padChord(c, CH.STRINGS, [48, 60, 64, 67], tt, bar, 55);
    c.note(CH.BASS, 36, tt, bar, 70);
    for (let i = 0; i < motifA.length; i++) {
      c.note(CH.PIANO, motifA[i]!, tt + i * eighth, Math.round(eighth * 1.1), 75);
    }
    const phaseA = Math.round((b % 16) * eighth / 16);
    for (let i = 0; i < motifA.length; i++) {
      c.note(CH.EXTRA, motifA[i]! + 12, tt + i * eighth + phaseA, Math.round(eighth * 1.1), 60);
    }
    // Bell carries a slow line
    if (b % 4 === 0) {
      c.note(CH.BELL, [72, 76, 79, 76][Math.floor(b / 4) % 4]!, tt, beat * 4, 65);
    }
  }
  t += 16 * bar;

  // ---- Outro (4 bars): voices fade out -------------------------
  c.note(CH.BASS, 36, t, c.bars(4), 60);
  for (let b = 0; b < 4; b++) {
    const tt = t + b * bar;
    padChord(c, CH.STRINGS, [48, 60, 64], tt, bar, 50);
    const fade = 75 - b * 18;
    if (fade > 5) {
      for (let i = 0; i < motifA.length; i++) {
        c.note(CH.PIANO, motifA[i]!, tt + i * eighth, Math.round(eighth * 1.1), fade);
      }
    }
    if (b === 3) {
      c.note(CH.BELL, 72, tt, c.beats(4), 70);
    }
  }

  return c.build();
}

// ===========================================================================
// 11. Cathedral Glow — pipe organ hymn (5-star ceremony)
// ===========================================================================
function composeCathedralGlow(): Uint8Array {
  const c = new Composer(60);
  c.setProgram(CH.ORGAN, GM.CHURCH_ORGAN).setChannel(CH.ORGAN, { vol: 100, pan: 64, reverb: 127 });
  c.setProgram(CH.STRINGS, GM.STRINGS_2).setChannel(CH.STRINGS, { vol: 65, pan: 64, reverb: 120 });
  c.setProgram(CH.BELL, GM.TUBULAR_BELLS).setChannel(CH.BELL, { vol: 80, pan: 64, reverb: 127 });
  c.setProgram(CH.EXTRA, GM.CHOIR_AAH).setChannel(CH.EXTRA, { vol: 60, pan: 64, reverb: 127 });
  c.setProgram(CH.BASS, GM.CONTRABASS).setChannel(CH.BASS, { vol: 70, pan: 64, reverb: 90 });

  // D — A/C# — Bm — G  (Pachelbel-ish)
  const A = [
    [50, 54, 57, 62],
    [49, 52, 57, 61],
    [47, 50, 54, 59],
    [55, 59, 62, 67],
  ];
  // Em — A — D — Bm
  const B = [
    [52, 55, 59, 62],
    [45, 49, 52, 57],
    [50, 54, 57, 62],
    [47, 50, 54, 59],
  ];

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // ---- Intro (4 bars): pedal note + rising bell ---------------
  for (let b = 0; b < 4; b++) {
    c.note(CH.ORGAN, 38, t + b * bar, bar, 60);
    if (b >= 1) {
      c.note(CH.BELL, 74 + b * 2, t + b * bar + beat, beat * 3, 70);
    }
  }
  // Lead-in chord
  c.chord(CH.ORGAN, A[0]!, t + 3 * bar + beat * 2, beat * 2, 60);
  t += 4 * bar;

  // ---- A (8 bars): hymnal melody on organ + bell tag ----------
  for (let b = 0; b < 8; b++) {
    const chord = A[b % A.length]!;
    const tt = t + b * bar;
    c.chord(CH.ORGAN, chord, tt, bar, 70);
    c.note(CH.ORGAN, chord[0]! - 12, tt, bar, 85);
    c.note(CH.BASS, chord[0]! - 24, tt, bar, 70);
    if (b % 4 === 0) c.note(CH.BELL, 74, tt, beat * 4, 75);
    if (b >= 4) {
      // Composed hymnal melody (melody on top of organ chord)
      const melodies: Array<Array<[number, number]>> = [
        [[74, 1], [76, 1], [78, 1], [74, 1]],
        [[73, 1], [76, 1], [73, 1], [69, 1]],
        [[71, 1], [74, 1], [73, 1], [71, 1]],
        [[71, 1], [74, 1], [76, 1], [74, 1]],
      ];
      const mel = melodies[b - 4]!;
      let cursor = tt;
      for (const [m, beats] of mel) {
        c.note(CH.ORGAN, m + 12, cursor, c.beats(beats), 75);
        cursor += c.beats(beats);
      }
    }
    sustainChords(c, CH.STRINGS, tt, [chord], 1, 55);
  }
  t += 8 * bar;

  // ---- B (8 bars): bridge with choir + mallet descant --------
  for (let b = 0; b < 8; b++) {
    const chord = B[b % B.length]!;
    const tt = t + b * bar;
    c.chord(CH.ORGAN, chord, tt, bar, 75);
    c.note(CH.ORGAN, chord[0]! - 12, tt, bar, 80);
    c.note(CH.BASS, chord[0]! - 24, tt, bar, 75);
    sustainChords(c, CH.STRINGS, tt, [chord], 1, 60);
    // Choir entrances
    if (b % 2 === 0) {
      padChord(c, CH.EXTRA, chord, tt, bar, 55);
    }
  }
  // Descant (tubular bells) — composed counter-line
  const descant: Array<Array<[number, number]>> = [
    [[83, 1], [81, 1], [79, 1], [76, 1]],
    [[81, 1], [78, 1], [76, 1], [73, 1]],
    [[78, 1], [81, 1], [83, 1], [86, 1]],
    [[83, 1], [81, 1], [78, 1], [74, 1]],
    [[83, 1], [81, 1], [79, 1], [76, 1]],
    [[81, 1], [78, 1], [76, 1], [73, 1]],
    [[78, 1], [81, 1], [83, 1], [86, 1]],
    [[83, 1], [81, 1], [78, 1], [74, 1]],
  ];
  for (let b = 0; b < 8; b++) {
    let cursor = t + b * bar;
    for (const [m, beats] of descant[b]!) {
      c.note(CH.BELL, m, cursor, c.beats(beats), 65);
      cursor += c.beats(beats);
    }
  }
  t += 8 * bar;

  // ---- A' (8 bars): full grandeur, melody octave up ----------
  for (let b = 0; b < 8; b++) {
    const chord = A[b % A.length]!;
    const tt = t + b * bar;
    c.chord(CH.ORGAN, chord, tt, bar, 80);
    c.note(CH.ORGAN, chord[0]! - 12, tt, bar, 95);
    c.note(CH.BASS, chord[0]! - 24, tt, bar, 80);
    if (b % 2 === 0) c.note(CH.BELL, 74, tt, beat * 4, 80);
    sustainChords(c, CH.STRINGS, tt, [chord], 1, 65);
    padChord(c, CH.EXTRA, chord, tt, bar, 55);
    // Melody octave up
    const melodies: Array<Array<[number, number]>> = [
      [[86, 1], [88, 1], [90, 1], [86, 1]],
      [[85, 1], [88, 1], [85, 1], [81, 1]],
      [[83, 1], [86, 1], [85, 1], [83, 1]],
      [[83, 1], [86, 1], [88, 1], [86, 1]],
    ];
    const mel = melodies[b % 4]!;
    let cursor = tt;
    for (const [m, beats] of mel) {
      c.note(CH.ORGAN, m, cursor, c.beats(beats), 70);
      cursor += c.beats(beats);
    }
  }
  t += 8 * bar;

  // ---- Outro (8 bars): grand plagal cadence -------------------
  const outro = [A[0]!, A[3]!, A[0]!, A[0]!, A[0]!, A[0]!, A[0]!, A[0]!];
  for (let b = 0; b < 8; b++) {
    const chord = outro[b]!;
    const tt = t + b * bar;
    c.chord(CH.ORGAN, chord, tt, bar, 80);
    c.note(CH.ORGAN, chord[0]! - 12, tt, bar, 95);
    c.note(CH.BASS, chord[0]! - 24, tt, bar, 75);
    sustainChords(c, CH.STRINGS, tt, [chord], 1, 65);
    if (b === 0 || b === 4) c.note(CH.BELL, 74, tt, beat * 4, 85);
  }
  // Final grand chord — kept within the last bar so the loop is seamless
  c.note(CH.BELL, 86, t + 7 * bar, c.beats(4), 90);
  c.note(CH.BELL, 81, t + 7 * bar, c.beats(4), 80);
  c.note(CH.BELL, 78, t + 7 * bar, c.beats(4), 75);

  return c.build();
}

// ===========================================================================
// 12. Skyline Pulse — modern driving rush-hour 2
// ===========================================================================
function composeSkylinePulse(): Uint8Array {
  const c = new Composer(128);
  c.setProgram(CH.LEAD, GM.SAW_LEAD).setChannel(CH.LEAD, { vol: 80, pan: 64, reverb: 65 });
  c.setProgram(CH.BASS, GM.SYNTH_BASS_1).setChannel(CH.BASS, { vol: 105, pan: 64, reverb: 25 });
  c.setProgram(CH.PAD, GM.WARM_PAD).setChannel(CH.PAD, { vol: 55, pan: 64, reverb: 90 });
  c.setProgram(CH.EXTRA, GM.BRASS_SECTION).setChannel(CH.EXTRA, { vol: 75, pan: 60, reverb: 55 });
  c.setProgram(CH.PIANO, GM.RHODES).setChannel(CH.PIANO, { vol: 60, pan: 70, reverb: 65 });
  c.setChannel(CH.DRUMS, { vol: 100, reverb: 40 });

  // Bm — G — D — A
  const A = [
    [59, 62, 66, 71],
    [55, 59, 62, 67],
    [50, 54, 57, 62],
    [57, 61, 64, 69],
  ];
  // Em — Bm — G — D
  const B = [
    [52, 55, 59, 64],
    [59, 62, 66, 71],
    [55, 59, 62, 67],
    [50, 54, 57, 62],
  ];

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // ---- Intro (4 bars): build ----------------------------------
  sustainChords(c, CH.PAD, t, A, 4, 40);
  for (let b = 1; b < 4; b++) {
    const tt = t + b * bar;
    for (let i = 0; i < 4; i++) c.drum(DRUM.KICK, tt + i * beat, 75 + b * 12);
    if (b >= 2) for (let i = 0; i < 8; i++) c.drum(DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.5), 50);
  }
  for (let i = 0; i < 4; i++) c.drum(DRUM.SNARE, t + 3 * bar + beat * 3 + i * Math.round(beat * 0.25), 65 + i * 12);
  t += 4 * bar;

  // ---- A (8 bars): full driving --------------------------------
  sustainChords(c, CH.PAD, t, A, 8, 50);
  for (let b = 0; b < 8; b++) {
    const chord = A[b % A.length]!;
    const tt = t + b * bar;
    const root = chord[0]! - 24;
    for (let i = 0; i < 4; i++) c.note(CH.BASS, root, tt + i * beat, Math.round(beat * 0.9), 95);
    // Kick: 1, 1.75, 2.5, 3.5
    c.drum(DRUM.KICK, tt, 105);
    c.drum(DRUM.KICK, tt + Math.round(beat * 1.75), 80);
    c.drum(DRUM.KICK, tt + Math.round(beat * 2.5), 105);
    c.drum(DRUM.KICK, tt + Math.round(beat * 3.5), 80);
    c.drum(DRUM.SNARE, tt + beat, 95);
    c.drum(DRUM.SNARE, tt + beat * 3, 95);
    for (let i = 0; i < 16; i++) {
      c.drum(i === 14 ? DRUM.HAT_OPEN : DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.25), i % 4 === 0 ? 60 : 40);
    }
    // Rhodes stab on offbeats
    c.chord(CH.PIANO, chord, tt + Math.round(beat * 0.5), Math.round(beat * 0.5), 55);
    c.chord(CH.PIANO, chord, tt + Math.round(beat * 2.5), Math.round(beat * 0.5), 55);
  }
  // Lead motif bars 4-7
  for (let b = 4; b < 8; b++) {
    const chord = A[b % A.length]!;
    const motif = [chord[2]! + 12, chord[3]! + 12, chord[2]! + 12, chord[1]! + 12];
    let cursor = t + b * bar;
    for (const m of motif) {
      c.note(CH.LEAD, m, cursor, Math.round(beat * 0.9), 75);
      cursor += beat;
    }
  }
  t += 8 * bar;

  // ---- B (8 bars): half-time soaring --------------------------
  sustainChords(c, CH.PAD, t, B, 8, 60);
  for (let b = 0; b < 8; b++) {
    const chord = B[b % B.length]!;
    const tt = t + b * bar;
    const root = chord[0]! - 24;
    for (let i = 0; i < 4; i++) c.note(CH.BASS, root, tt + i * beat, Math.round(beat * 0.9), 95);
    c.drum(DRUM.KICK, tt, 105);
    c.drum(DRUM.KICK, tt + beat * 2, 90);
    c.drum(DRUM.SNARE, tt + beat * 2, 100);
    for (let i = 0; i < 8; i++) c.drum(DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.5), 45);
  }
  // Sustained lead — chord-tone landings (was: G over Bm in bar 1 = b6,
  // C natural over Bm in bar 5 = b9; both now changed to chord tones)
  const phrases: Array<Array<[number | null, number]>> = [
    [[71, 1], [74, 1], [78, 2]],         // Em: B D F# (5, 7, 9)
    [[81, 1], [78, 1], [74, 2]],         // Bm: A F# D (was G→A — 7, 5, 3)
    [[71, 0.5], [74, 0.5], [78, 1], [83, 2]], // G: B D F# B (chord + maj7 color)
    [[81, 1], [78, 1], [74, 2]],         // D: A F# D (chord tones)
    [[78, 1], [83, 1], [86, 2]],         // Em: F# B D
    [[86, 1], [83, 1], [78, 2]],         // Bm: D B F# (was C→D — root, 3, 5)
    [[81, 1], [78, 1], [74, 2]],         // G: A F# D
    [[78, 4]],                            // D: F# (3rd)
  ];
  for (let b = 0; b < 8; b++) {
    let cursor = t + b * bar + Math.round(beat * 0.5);
    for (const [m, beats] of phrases[b]!) {
      if (m !== null) c.note(CH.LEAD, m, cursor, c.beats(beats * 0.9), 80);
      cursor += c.beats(beats);
    }
  }
  // Brass stabs on bar starts
  for (let b = 0; b < 8; b += 2) {
    c.chord(CH.EXTRA, B[b % B.length]!, t + b * bar, beat, 80);
  }
  t += 8 * bar;

  // ---- A' (8 bars): full energy, both lead + counter ----------
  sustainChords(c, CH.PAD, t, A, 8, 50);
  for (let b = 0; b < 8; b++) {
    const chord = A[b % A.length]!;
    const tt = t + b * bar;
    const root = chord[0]! - 24;
    // Pulsing 8th-note bass
    for (let i = 0; i < 8; i++) {
      c.note(CH.BASS, root, tt + Math.round(i * beat * 0.5), Math.round(beat * 0.45), i % 2 === 0 ? 100 : 75);
    }
    c.drum(DRUM.KICK, tt, 110);
    c.drum(DRUM.KICK, tt + Math.round(beat * 1.75), 85);
    c.drum(DRUM.KICK, tt + Math.round(beat * 2.5), 110);
    c.drum(DRUM.KICK, tt + Math.round(beat * 3.5), 85);
    c.drum(DRUM.SNARE, tt + beat, 100);
    c.drum(DRUM.SNARE, tt + beat * 3, 100);
    for (let i = 0; i < 16; i++) {
      c.drum(i === 14 ? DRUM.HAT_OPEN : DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.25), i % 4 === 0 ? 65 : 45);
    }
    c.chord(CH.PIANO, chord, tt + Math.round(beat * 0.5), Math.round(beat * 0.5), 60);
    c.chord(CH.PIANO, chord, tt + Math.round(beat * 2.5), Math.round(beat * 0.5), 60);
    // Brass on every bar
    c.chord(CH.EXTRA, chord.map((m) => m + 12), tt, Math.round(beat * 0.5), 75);
    // Lead motif throughout
    const motif = [chord[2]! + 12, chord[3]! + 12, chord[2]! + 12, chord[1]! + 12];
    let cursor = tt;
    for (const m of motif) {
      c.note(CH.LEAD, m, cursor, Math.round(beat * 0.9), 70);
      cursor += beat;
    }
  }
  t += 8 * bar;

  // ---- Outro (4 bars): cut + sustain --------------------------
  for (let b = 0; b < 4; b++) {
    const chord = A[b]!;
    const tt = t + b * bar;
    const root = chord[0]! - 24;
    for (let i = 0; i < 4; i++) c.note(CH.BASS, root, tt + i * beat, Math.round(beat * 0.9), 90);
    if (b < 3) {
      c.drum(DRUM.KICK, tt, 100);
      c.drum(DRUM.KICK, tt + beat * 2, 95);
      c.drum(DRUM.SNARE, tt + beat, 95);
      c.drum(DRUM.SNARE, tt + beat * 3, 95);
    }
    if (b === 3) {
      c.drum(DRUM.KICK, tt, 115);
      c.drum(DRUM.CRASH, tt, 110);
      c.chord(CH.PAD, chord, tt, bar, 70);
      c.chord(CH.EXTRA, chord, tt, bar, 100);
    }
  }

  return c.build();
}

// ===========================================================================
// 13. Twilight Lounge — jazz, evening (sax)
// ===========================================================================
function composeTwilightLounge(): Uint8Array {
  const c = new Composer(92);
  c.setProgram(CH.PIANO, GM.PIANO).setChannel(CH.PIANO, { vol: 85, pan: 55, reverb: 65 });
  c.setProgram(CH.BASS, GM.ACOUSTIC_BASS).setChannel(CH.BASS, { vol: 92, pan: 64, reverb: 35 });
  c.setProgram(CH.LEAD, GM.ALTO_SAX).setChannel(CH.LEAD, { vol: 85, pan: 60, reverb: 80 });
  c.setProgram(CH.STRINGS, GM.STRINGS_2).setChannel(CH.STRINGS, { vol: 50, pan: 64, reverb: 100 });
  c.setProgram(CH.RHODES, GM.RHODES).setChannel(CH.RHODES, { vol: 65, pan: 70, reverb: 75 });
  c.setChannel(CH.DRUMS, { vol: 65, reverb: 50 });

  // Cm7 — Fm7 — Bb7 — Ebmaj7
  const A = [
    [60, 63, 67, 70],
    [53, 56, 60, 63],
    [58, 62, 65, 68],
    [51, 55, 58, 62],
  ];
  // Abmaj7 — Dm7b5 — G7 — Cm7
  const B = [
    [56, 60, 63, 67],
    [50, 53, 56, 60],
    [55, 59, 62, 65],
    [60, 63, 67, 70],
  ];

  const bar = c.bars(1);
  const beat = c.beats(1);
  const r = rng(92);
  let t = 0;

  // ---- Intro (4 bars): walking bass alone, then kit + piano ---
  for (let b = 0; b < 4; b++) {
    walkingBass(c, CH.BASS, t + b * bar, A[b]![0]! - 12, 1, r, 80);
  }
  for (let b = 2; b < 4; b++) {
    brushedJazzKit(c, t + b * bar, 1, { snare: 45 });
    c.chord(CH.PIANO, A[b]!.slice(1), t + b * bar, beat * 2, 60);
  }
  t += 4 * bar;

  // ---- A (8 bars): full quartet, sax bars 4-7 -----------------
  for (let b = 0; b < 8; b++) {
    walkingBass(c, CH.BASS, t + b * bar, A[b % A.length]![0]! - 12, 1, r, 80);
    c.chord(CH.PIANO, A[b % A.length]!.slice(1), t + b * bar, beat * 1.6, 60);
    c.chord(CH.PIANO, A[b % A.length]!.slice(1), t + b * bar + Math.round(beat * 2.5), beat * 1.6, 55);
  }
  brushedJazzKit(c, t, 8);
  sustainChords(c, CH.STRINGS, t + 4 * bar, A, 4, 45);
  // Sax melody (bebop-ish)
  const saxA: Array<[number | null, number]> = [
    [72, 1], [75, 0.5], [77, 0.5], [75, 1], [72, 1],     // C Eb F Eb C over Cm7
    [75, 0.5], [74, 0.5], [72, 1], [70, 2],              // Eb D C Bb over Fm7
    [74, 0.5], [77, 0.5], [75, 1], [72, 2],              // D F Eb C over Bb7
    [72, 1], [70, 1], [67, 2],                            // C Bb G over Ebmaj7
  ];
  c.phrase(CH.LEAD, t + 4 * bar + Math.round(beat * 0.5), saxA, 80);
  t += 8 * bar;

  // ---- B (8 bars): turnaround, sax climbs --------------------
  for (let b = 0; b < 8; b++) {
    const chord = B[b % B.length]!;
    walkingBass(c, CH.BASS, t + b * bar, chord[0]! - 12, 1, r, 80);
    c.chord(CH.PIANO, chord.slice(1), t + b * bar, beat, 60);
    c.chord(CH.PIANO, chord.slice(1), t + b * bar + Math.round(beat * 1.5), beat, 55);
    c.chord(CH.PIANO, chord.slice(1), t + b * bar + Math.round(beat * 2.5), beat, 60);
  }
  brushedJazzKit(c, t, 8, { snare: 50, hat: 40 });
  sustainChords(c, CH.STRINGS, t, B, 8, 45);
  // Sax climbs through the turnaround
  const saxB: Array<[number | null, number]> = [
    [72, 1.5], [74, 0.5], [76, 1], [74, 1],
    [77, 1], [75, 1], [72, 2],
    [74, 0.5], [77, 0.5], [79, 1], [77, 2],
    [75, 1], [72, 1], [70, 1], [67, 1],
    [72, 1.5], [74, 0.5], [76, 1], [74, 1],
    [77, 1], [75, 1], [72, 2],
    [74, 0.5], [77, 0.5], [79, 1], [77, 2],
    [75, 1], [72, 1], [70, 2],
  ];
  c.phrase(CH.LEAD, t + Math.round(beat * 0.5), saxB, 80);
  t += 8 * bar;

  // ---- A' (8 bars): denser comping + sax octave up ----------
  for (let b = 0; b < 8; b++) {
    walkingBass(c, CH.BASS, t + b * bar, A[b % A.length]![0]! - 12, 1, r, 82);
    c.chord(CH.PIANO, A[b % A.length]!.slice(1), t + b * bar, beat, 65);
    c.chord(CH.PIANO, A[b % A.length]!.slice(1), t + b * bar + Math.round(beat * 1.5), beat, 60);
    c.chord(CH.PIANO, A[b % A.length]!.slice(1), t + b * bar + Math.round(beat * 2.5), beat, 65);
    c.chord(CH.RHODES, A[b % A.length]!, t + b * bar, bar, 50);
  }
  brushedJazzKit(c, t, 8, { snare: 55, hat: 45 });
  sustainChords(c, CH.STRINGS, t, A, 8, 50);
  // Sax octave up — climax
  const saxAp: Array<[number | null, number]> = [
    [84, 0.5], [87, 0.5], [89, 1], [87, 1], [84, 1],
    [87, 0.5], [86, 0.5], [84, 1], [82, 2],
    [86, 0.5], [89, 0.5], [87, 1], [84, 2],
    [84, 1], [83, 1], [79, 2],
  ];
  c.phrase(CH.LEAD, t + Math.round(beat * 0.5), saxAp, 75);
  // Fill on last bar
  c.drum(DRUM.SIDE_STICK, t + 7 * bar + Math.round(beat * 3.25), 65);
  c.drum(DRUM.SIDE_STICK, t + 7 * bar + Math.round(beat * 3.75), 75);
  t += 8 * bar;

  // ---- Outro (4 bars): final cadence ------------------------
  const outro = [B[1]!, B[2]!, A[0]!, A[0]!];
  for (let b = 0; b < 4; b++) {
    walkingBass(c, CH.BASS, t + b * bar, outro[b]![0]! - 12, 1, r, 75);
    c.chord(CH.PIANO, outro[b]!.slice(1), t + b * bar, Math.round(bar * 0.95), 65);
    padChord(c, CH.STRINGS, outro[b]!, t + b * bar, bar, 55);
    if (b < 3) brushedJazzKit(c, t + b * bar, 1, { snare: 45 });
  }
  c.note(CH.LEAD, 60, t + 3 * bar, c.beats(4), 65);

  return c.build();
}

// ===========================================================================
// 14. Zenith Drift — deep night ambient
// ===========================================================================
function composeZenithDrift(): Uint8Array {
  const c = new Composer(56);
  c.setProgram(CH.PAD, GM.WARM_PAD).setChannel(CH.PAD, { vol: 95, pan: 64, reverb: 120 });
  c.setProgram(CH.STRINGS, GM.STRINGS_2).setChannel(CH.STRINGS, { vol: 55, pan: 64, reverb: 120 });
  c.setProgram(CH.LEAD, GM.FLUTE).setChannel(CH.LEAD, { vol: 75, pan: 60, reverb: 110 });
  c.setProgram(CH.BELL, GM.GLOCKENSPIEL).setChannel(CH.BELL, { vol: 70, pan: 70, reverb: 127 });
  c.setProgram(CH.BASS, GM.SYNTH_BASS_2).setChannel(CH.BASS, { vol: 70, pan: 64, reverb: 80 });
  c.setProgram(CH.EXTRA, GM.CHOIR_AAH).setChannel(CH.EXTRA, { vol: 50, pan: 50, reverb: 127 });

  // F#m9 — Em9 — Bm9 — A6
  const A = [
    [54, 57, 61, 64, 68],
    [52, 55, 59, 62, 66],
    [47, 50, 54, 57, 61],
    [45, 49, 52, 57],
  ];
  // Dmaj7 — A6 — Em9 — F#m9
  const B = [
    [50, 54, 57, 61],
    [45, 49, 52, 57],
    [52, 55, 59, 62, 66],
    [54, 57, 61, 64, 68],
  ];

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // ---- Intro (4 bars): pad + bass ----------------------------
  sustainChords(c, CH.PAD, t, A, 4, 75);
  bassRoot(c, CH.BASS, t, A, 4, -12, 65);
  t += 4 * bar;

  // ---- A (8 bars): add bell drifts --------------------------
  sustainChords(c, CH.PAD, t, A, 8, 75);
  sustainChords(c, CH.STRINGS, t, A, 8, 50);
  bassRoot(c, CH.BASS, t, A, 8, -12, 65);
  // Bell melody — composed sequence
  const bellNotes = [73, 76, 78, 73, 71, 73, 78, 81];
  for (let b = 0; b < 8; b++) {
    if (b % 2 === 0) {
      c.note(CH.BELL, bellNotes[b]!, t + b * bar + beat, beat * 4, 65);
    }
  }
  t += 8 * bar;

  // ---- B (8 bars): bridge, flute breath ---------------------
  sustainChords(c, CH.PAD, t, B, 8, 80);
  sustainChords(c, CH.STRINGS, t, B, 8, 55);
  bassRoot(c, CH.BASS, t, B, 8, -12, 65);
  // Choir hint
  for (let b = 0; b < 8; b += 2) {
    padChord(c, CH.EXTRA, B[b % B.length]!, t + b * bar, c.bars(2), 50);
  }
  // Flute — extremely slow melody. Was [78, 81, 78, 74, 73, 74, 78, 81]
  // — bar 3 D over F#m9 was ♭6 (clashed with chord's E/G♯), bar 5 D over A6
  // was a sus 4. Both replaced with chord tones.
  const fluteNotes = [78, 81, 78, 73, 76, 73, 78, 81];
  for (let b = 0; b < 8; b++) {
    c.note(CH.LEAD, fluteNotes[b]!, t + b * bar + Math.round(beat * 0.5), beat * 3, 70);
  }
  // Bell drift
  c.note(CH.BELL, 85, t + 3 * bar + Math.round(beat * 2.5), beat * 4, 60);
  t += 8 * bar;

  // ---- A' (8 bars): bell + flute counterpoint --------------
  sustainChords(c, CH.PAD, t, A, 8, 80);
  sustainChords(c, CH.STRINGS, t, A, 8, 55);
  bassRoot(c, CH.BASS, t, A, 8, -12, 65);
  padChord(c, CH.EXTRA, [54, 61, 66], t, c.bars(8), 45);
  const bellNotesB = [73, 76, 78, 81, 78, 76, 74, 73];
  const fluteNotesB = [85, 83, 81, 78, 76, 78, 81, 85];
  for (let b = 0; b < 8; b++) {
    if (b % 2 === 0) {
      c.note(CH.BELL, bellNotesB[b]!, t + b * bar + beat, beat * 4, 60);
    }
    c.note(CH.LEAD, fluteNotesB[b]!, t + b * bar + beat, beat * 3, 60);
  }
  t += 8 * bar;

  // ---- Outro (4 bars): final pad + bell --------------------
  const outro = [A[1]!, A[3]!, A[0]!, A[0]!];
  for (let b = 0; b < 4; b++) {
    padChord(c, CH.PAD, outro[b]!, t + b * bar, bar, 75);
    padChord(c, CH.STRINGS, outro[b]!, t + b * bar, bar, 50);
    c.note(CH.BASS, outro[b]![0]! - 12, t + b * bar, bar, 60);
  }
  // Final pair of bells — kept within the outro bar so the loop is seamless
  c.note(CH.BELL, 73, t + 3 * bar, c.beats(4), 70);
  c.note(CH.BELL, 78, t + 3 * bar + beat, c.beats(3), 65);

  return c.build();
}

// ===========================================================================
// 15. Crystal Atrium — sparkling ambient (glock + strings + marimba)
// ===========================================================================
function composeCrystalAtrium(): Uint8Array {
  const c = new Composer(68);
  c.setProgram(CH.STRINGS, GM.STRINGS_2).setChannel(CH.STRINGS, { vol: 90, pan: 64, reverb: 120 });
  c.setProgram(CH.PAD, GM.WARM_PAD).setChannel(CH.PAD, { vol: 55, pan: 64, reverb: 100 });
  c.setProgram(CH.BELL, GM.GLOCKENSPIEL).setChannel(CH.BELL, { vol: 90, pan: 70, reverb: 127 });
  c.setProgram(CH.PIANO, GM.MARIMBA).setChannel(CH.PIANO, { vol: 65, pan: 50, reverb: 90 });
  c.setProgram(CH.BASS, GM.ACOUSTIC_BASS).setChannel(CH.BASS, { vol: 60, pan: 64, reverb: 60 });

  // Abmaj7 ↔ Cm7
  const A = [
    [56, 60, 63, 67],
    [60, 63, 67, 70],
  ];
  // Fm9 — Bbmaj7
  const B = [
    [53, 56, 60, 63, 67],
    [58, 62, 65, 69],
  ];

  const bar = c.bars(1);
  const beat = c.beats(1);
  const r = rng(68);
  let t = 0;

  // ---- Intro (4 bars): just strings + bass + intro bells ----
  sustainChords(c, CH.STRINGS, t, A, 4, 75);
  sustainChords(c, CH.PAD, t, A, 4, 40);
  bassRoot(c, CH.BASS, t, A, 4, -12, 55);
  c.note(CH.BELL, 72, t + bar, c.beats(4), 75);
  c.note(CH.BELL, 75, t + 3 * bar, c.beats(4), 75);
  t += 4 * bar;

  // ---- A (16 bars): random bell drops, strings sustain -----
  sustainChords(c, CH.STRINGS, t, A, 16, 75);
  sustainChords(c, CH.PAD, t, A, 16, 45);
  bassRoot(c, CH.BASS, t, A, 16, -12, 55);
  for (let b = 0; b < 16; b++) {
    const chord = A[b % A.length]!;
    const tt = t + b * bar;
    const drops = 2 + Math.floor(r() * 2);
    for (let i = 0; i < drops; i++) {
      const m = chord[Math.floor(r() * chord.length)]! + (r() > 0.5 ? 12 : 24);
      const offset = Math.round(r() * c.beats(3.5));
      c.note(CH.BELL, m, tt + offset, c.beats(2 + r() * 1.5), 50 + Math.floor(r() * 25));
    }
  }
  t += 16 * bar;

  // ---- B (8 bars): marimba motif introduces rhythm --------
  sustainChords(c, CH.STRINGS, t, B, 8, 80);
  sustainChords(c, CH.PAD, t, B, 8, 50);
  bassRoot(c, CH.BASS, t, B, 8, -12, 60);
  for (let b = 0; b < 8; b++) {
    const chord = B[b % B.length]!;
    const tt = t + b * bar;
    const arp = [chord[0]! + 12, chord[2]! + 12, chord[3]! + 12, chord[2]! + 12];
    c.arp(CH.PIANO, arp, tt, bar, 55, 0.7);
    if (b % 2 === 1) {
      c.note(CH.BELL, chord[chord.length - 1]! + 12, tt + Math.round(beat * 1.5), beat * 3, 65);
    }
  }
  t += 8 * bar;

  // ---- A' (16 bars): more bells, occasional marimba ------
  sustainChords(c, CH.STRINGS, t, A, 16, 75);
  sustainChords(c, CH.PAD, t, A, 16, 50);
  bassRoot(c, CH.BASS, t, A, 16, -12, 55);
  for (let b = 0; b < 16; b++) {
    const chord = A[b % A.length]!;
    const tt = t + b * bar;
    const drops = 3 + Math.floor(r() * 2);
    for (let i = 0; i < drops; i++) {
      const m = chord[Math.floor(r() * chord.length)]! + (r() > 0.5 ? 12 : 24);
      const offset = Math.round(r() * c.beats(3.5));
      c.note(CH.BELL, m, tt + offset, c.beats(2 + r() * 1.5), 50 + Math.floor(r() * 25));
    }
    if (b % 4 === 2) {
      const arp = [chord[0]! + 12, chord[2]! + 12, chord[3]! + 12];
      c.arp(CH.PIANO, arp, tt, bar, 50);
    }
  }
  t += 16 * bar;

  // ---- Outro (8 bars): bell decay -----------------------
  sustainChords(c, CH.STRINGS, t, A, 8, 70);
  sustainChords(c, CH.PAD, t, A, 8, 45);
  for (let b = 0; b < 8; b++) {
    if (b % 2 === 0) {
      const chord = A[b % A.length]!;
      const m = chord[Math.floor(r() * chord.length)]! + 12;
      c.note(CH.BELL, m, t + b * bar + Math.round(r() * c.beats(2)), c.beats(4), 55);
    }
  }

  return c.build();
}

// ===========================================================================
// 16. Crisis Pulse — urgent (fire/blackout/storm)
// ===========================================================================
function composeCrisisPulse(): Uint8Array {
  const c = new Composer(132);
  c.setProgram(CH.LEAD, GM.SAW_LEAD).setChannel(CH.LEAD, { vol: 80, pan: 64, reverb: 60 });
  c.setProgram(CH.BASS, GM.SYNTH_BASS_1).setChannel(CH.BASS, { vol: 105, pan: 64, reverb: 25 });
  c.setProgram(CH.PAD, GM.HALO_PAD).setChannel(CH.PAD, { vol: 60, pan: 64, reverb: 90 });
  c.setProgram(CH.EXTRA, GM.BRASS_SECTION).setChannel(CH.EXTRA, { vol: 90, pan: 64, reverb: 50 });
  c.setProgram(CH.STRINGS, GM.TREMOLO_STRINGS).setChannel(CH.STRINGS, { vol: 70, pan: 64, reverb: 70 });
  c.setChannel(CH.DRUMS, { vol: 105, reverb: 35 });

  // Dm — Bb — F — Gm
  const A = [
    [50, 53, 57], [58, 62, 65], [53, 57, 60], [55, 58, 62],
  ];
  // Am — Em — Dm — A7
  const B = [
    [57, 60, 64], [52, 55, 59], [50, 53, 57], [57, 61, 64],
  ];

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // ---- Intro (2 bars): snare crescendo ----------------------
  sustainChords(c, CH.PAD, t, A, 2, 50);
  for (let b = 0; b < 2; b++) {
    for (let i = 0; i < 8; i++) {
      c.drum(DRUM.SNARE, t + b * bar + i * Math.round(beat * 0.5), 50 + i * 6 + b * 12);
    }
  }
  t += 2 * bar;

  // ---- A (8 bars): full alarm ------------------------------
  sustainChords(c, CH.PAD, t, A, 8, 60);
  sustainChords(c, CH.STRINGS, t, A, 8, 65);
  pulsingBass(c, CH.BASS, t, A, 8, -24, 100);
  for (let b = 0; b < 8; b++) {
    const tt = t + b * bar;
    for (let i = 0; i < 4; i++) c.drum(DRUM.KICK, tt + i * beat, 100);
    c.drum(DRUM.SNARE, tt + beat, 100);
    c.drum(DRUM.SNARE, tt + beat * 3, 100);
    for (let i = 0; i < 16; i++) {
      c.drum(DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.25), i % 4 === 0 ? 55 : 35);
    }
  }
  // Klaxon alarm motif on bars 1, 3, 5, 7 — root + perfect 5th oscillation
  // (was root + tritone, which created random ♭5 clashes with the chord)
  for (let b = 1; b < 8; b += 2) {
    const chord = A[b % A.length]!;
    const motif = [chord[0]! + 12, chord[2]! + 12, chord[0]! + 12, chord[2]! + 12];
    let cursor = t + b * bar;
    for (const m of motif) {
      c.note(CH.LEAD, m, cursor, Math.round(beat * 0.9), 80);
      cursor += beat;
    }
  }
  t += 8 * bar;

  // ---- B (8 bars): brass swell + sustained alarm ----------
  sustainChords(c, CH.PAD, t, B, 8, 65);
  sustainChords(c, CH.STRINGS, t, B, 8, 70);
  pulsingBass(c, CH.BASS, t, B, 8, -24, 100);
  for (let b = 0; b < 8; b++) {
    const tt = t + b * bar;
    for (let i = 0; i < 4; i++) c.drum(DRUM.KICK, tt + i * beat, 105);
    c.drum(DRUM.SNARE, tt + beat, 105);
    c.drum(DRUM.SNARE, tt + beat * 3, 105);
    for (let i = 0; i < 16; i++) {
      c.drum(DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.25), i % 2 === 0 ? 55 : 35);
    }
  }
  // Brass swell every 2 bars
  for (let b = 0; b < 8; b += 2) {
    c.chord(CH.EXTRA, B[b % B.length]!.map((m) => m + 12), t + b * bar, bar * 2, 95);
  }
  // Alarm — swirling, but chord-fitting now. phrases[0] plays over Am/Dm
  // bars (B_PROG[0]+B_PROG[2]); phrases[1] plays over Em/A7 bars (B_PROG[1]+B_PROG[3]).
  // Was using Eb across all chords which clashed with E (Em root) and was
  // a ♭9 over Dm. Now uses chord-tone oscillations that still feel siren-like.
  const phrases: Array<Array<[number | null, number]>> = [
    [[69, 1], [72, 1], [69, 1], [72, 1]], // A C A C — works as Am triad and Dm7
    [[71, 0.5], [76, 0.5], [71, 1], [76, 2]], // B E B E — Em (5th-root) and A7 (9-5 color)
  ];
  for (let b = 0; b < 8; b++) {
    let cursor = t + b * bar;
    for (const [m, beats] of phrases[b % 2]!) {
      if (m !== null) c.note(CH.LEAD, m, cursor, c.beats(beats * 0.9), 85);
      cursor += c.beats(beats);
    }
  }
  t += 8 * bar;

  // ---- A' (8 bars): full energy, alarm every bar ---------
  sustainChords(c, CH.PAD, t, A, 8, 65);
  sustainChords(c, CH.STRINGS, t, A, 8, 70);
  pulsingBass(c, CH.BASS, t, A, 8, -24, 105);
  for (let b = 0; b < 8; b++) {
    const tt = t + b * bar;
    for (let i = 0; i < 4; i++) c.drum(DRUM.KICK, tt + i * beat, 105);
    c.drum(DRUM.SNARE, tt + beat, 105);
    c.drum(DRUM.SNARE, tt + beat * 3, 105);
    for (let i = 0; i < 16; i++) {
      c.drum(DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.25), i % 4 === 0 ? 60 : 40);
    }
    if (b % 4 === 3) c.drum(DRUM.CRASH, tt, 95);
    // Klaxon every bar — root + 5th oscillation (was tritone)
    const chord = A[b % A.length]!;
    const motif = [chord[0]! + 12, chord[2]! + 12, chord[0]! + 12, chord[2]! + 12];
    let cursor = tt;
    for (const m of motif) {
      c.note(CH.LEAD, m, cursor, Math.round(beat * 0.9), 85);
      cursor += beat;
    }
  }
  t += 8 * bar;

  // ---- Outro (4 bars): wind down -------------------------
  sustainChords(c, CH.PAD, t, A, 4, 55);
  for (let b = 0; b < 4; b++) {
    const chord = A[b]!;
    const tt = t + b * bar;
    for (let i = 0; i < 4; i++) c.note(CH.BASS, chord[0]! - 24, tt + i * beat, Math.round(beat * 0.9), 95);
    if (b < 3) {
      for (let i = 0; i < 4; i++) c.drum(DRUM.KICK, tt + i * beat, 100 - b * 15);
    }
    if (b === 3) {
      c.drum(DRUM.KICK, tt, 110);
      c.drum(DRUM.CRASH, tt, 100);
      c.chord(CH.EXTRA, A[0]!, tt, bar, 95);
    }
  }

  return c.build();
}

// ===========================================================================
// 19. Server Pulse — dub-techno (B♭m minor, 124 BPM)
// ===========================================================================
function composeServerPulse(): Uint8Array {
  const c = new Composer(124);
  c.setProgram(CH.PAD, GM.WARM_PAD).setChannel(CH.PAD, { vol: 80, pan: 64, reverb: 105 });
  c.setProgram(CH.RHODES, GM.RHODES).setChannel(CH.RHODES, { vol: 70, pan: 70, reverb: 80 });
  c.setProgram(CH.BASS, GM.SYNTH_BASS_2).setChannel(CH.BASS, { vol: 100, pan: 64, reverb: 35 });
  c.setProgram(CH.PIANO, GM.MARIMBA).setChannel(CH.PIANO, { vol: 65, pan: 50, reverb: 85 });
  c.setProgram(CH.BELL, GM.GLOCKENSPIEL).setChannel(CH.BELL, { vol: 70, pan: 78, reverb: 115 });
  c.setProgram(CH.LEAD, GM.SAW_LEAD).setChannel(CH.LEAD, { vol: 70, pan: 60, reverb: 75 });
  c.setProgram(CH.STRINGS, GM.METALLIC_PAD).setChannel(CH.STRINGS, { vol: 60, pan: 64, reverb: 110 });
  c.setChannel(CH.DRUMS, { vol: 90, reverb: 55 });

  // Static Bbm9: 58=Bb, 61=Db, 65=F, 68=Ab, 72=C
  const A = [[58, 61, 65, 68, 72]];
  // Modulation to Ebm9 in B: 51=Eb, 54=Gb(F#), 58=Bb, 61=Db, 65=F
  const B = [[51, 54, 58, 61, 65]];

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // ---- Intro (4 bars) — kick + bass build ---------------------
  for (let b = 0; b < 4; b++) {
    const tt = t + b * bar;
    sustainChords(c, CH.PAD, tt, A, 1, 60 + b * 5);
    for (let i = 0; i < 4; i++) c.drum(DRUM.KICK, tt + i * beat, 65 + b * 12);
    c.note(CH.BASS, 34, tt, bar, 75 + b * 5);
  }
  t += 4 * bar;

  // ---- A (16 bars) — main groove ------------------------------
  for (let b = 0; b < 16; b++) {
    const chord = A[0]!;
    const tt = t + b * bar;
    // Off-beat chord stabs (rhodes) — the dub-techno staple
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 0.5), Math.round(beat * 1.2), 60);
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 2.5), Math.round(beat * 1.2), 60);
    // Sub bass on each bar
    if (b % 2 === 0) c.note(CH.BASS, 34, tt, bar, 85);
    // 4-on-the-floor kick
    for (let i = 0; i < 4; i++) c.drum(DRUM.KICK, tt + i * beat, 100);
    // Hat pattern with one open hat per bar
    for (let i = 0; i < 8; i++) {
      const isOpen = i === 6;
      c.drum(isOpen ? DRUM.HAT_OPEN : DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.5 + beat * 0.25), isOpen ? 75 : 50);
    }
    // Side stick accent every 8 bars
    if (b % 8 === 5) c.drum(DRUM.SIDE_STICK, tt + Math.round(beat * 2.75), 65);
    // Bell motif every 4 bars — Bb minor pentatonic figure
    if (b % 4 === 0) {
      const bellTones = [70, 72, 75, 72]; // Bb5, C6, Eb6, C6 — all in Bbm scale
      c.note(CH.BELL, bellTones[Math.floor(b / 4) % 4]!, tt + Math.round(beat * 0.5), beat * 2, 65);
    }
    // Metallic pad swell every 8 bars
    if (b % 8 === 0) padChord(c, CH.STRINGS, chord, tt, c.bars(8), 50);
    sustainChords(c, CH.PAD, tt, A, 1, 70);
  }
  t += 16 * bar;

  // ---- B (8 bars) — modulation, drop kick, focus on melodics --
  for (let b = 0; b < 8; b++) {
    const chord = B[0]!;
    const tt = t + b * bar;
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 0.5), Math.round(beat * 1.4), 65);
    c.note(CH.BASS, 27, tt, bar, 80);
    sustainChords(c, CH.PAD, tt, B, 1, 75);
    padChord(c, CH.STRINGS, chord, tt, bar, 55);
    // Half-time kick
    c.drum(DRUM.KICK, tt, 85);
    c.drum(DRUM.KICK, tt + beat * 2, 80);
    // Sparse hat
    for (let i = 0; i < 4; i++) c.drum(DRUM.HAT_CLOSED, tt + i * beat + Math.round(beat * 0.5), 40);
  }
  // Lead "modem signal" — pentatonic phrase in Eb minor (Eb F Gb Bb Db)
  // All notes are chord tones of Ebm9 (Eb Gb Bb Db F)
  const leadB: Array<[number | null, number]> = [
    [75, 1], [78, 1], [82, 2],   // Eb F Bb (root, 9, 5)
    [80, 1], [78, 1], [75, 2],   // Ab F Eb (color, 9, root) — wait Ab=80 — Ab is in Eb minor scale (b7)? Eb minor has Eb F Gb Ab Bb Cb Db. Yes Ab is in scale.
    [82, 1], [85, 1], [87, 2],   // Bb Db Eb (5, 7, 8) — Db = b7 of Eb
    [80, 1], [78, 1], [75, 2],   // Ab F Eb
    [75, 1], [78, 1], [82, 2],
    [80, 1], [78, 1], [75, 2],
    [82, 1], [85, 1], [87, 2],
    [78, 4],                      // F (9th)
  ];
  c.phrase(CH.LEAD, t, leadB, 75);
  t += 8 * bar;

  // ---- A' (16 bars) — denser, with lead saw arp ---------------
  for (let b = 0; b < 16; b++) {
    const chord = A[0]!;
    const tt = t + b * bar;
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 0.5), Math.round(beat * 1.2), 65);
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 2.5), Math.round(beat * 1.2), 65);
    if (b % 2 === 0) c.note(CH.BASS, 34, tt, bar, 90);
    for (let i = 0; i < 4; i++) c.drum(DRUM.KICK, tt + i * beat, 105);
    for (let i = 0; i < 8; i++) {
      const isOpen = i === 6;
      c.drum(isOpen ? DRUM.HAT_OPEN : DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.5 + beat * 0.25), isOpen ? 80 : 55);
    }
    if (b % 4 === 0) {
      const bellTones = [70, 72, 75, 72];
      c.note(CH.BELL, bellTones[Math.floor(b / 4) % 4]!, tt + Math.round(beat * 0.5), beat * 2, 70);
    }
    // Marimba "data packet" every 3rd bar
    if (b % 3 === 1) {
      c.note(CH.PIANO, chord[2]! + 12, tt + Math.round(beat * 1.25), Math.round(beat * 0.5), 60);
      c.note(CH.PIANO, chord[3]! + 12, tt + Math.round(beat * 1.75), Math.round(beat * 0.5), 60);
    }
    // Lead saw arp in second half — Bbm chord-tone arpeggio
    if (b >= 8) {
      const arp = [chord[1]! + 12, chord[2]! + 12, chord[3]! + 12, chord[4]! + 12];
      c.arp(CH.LEAD, arp, tt, bar, 60);
    }
    sustainChords(c, CH.PAD, tt, A, 1, 70);
    if (b % 8 === 0) padChord(c, CH.STRINGS, chord, tt, c.bars(8), 55);
  }
  t += 16 * bar;

  // ---- Outro (8 bars) — kick + bass slowly fade ---------------
  for (let b = 0; b < 8; b++) {
    const chord = A[0]!;
    const tt = t + b * bar;
    sustainChords(c, CH.PAD, tt, A, 1, 70);
    c.note(CH.BASS, 34, tt, bar, 85 - b * 9);
    for (let i = 0; i < 4; i++) c.drum(DRUM.KICK, tt + i * beat, 100 - b * 11);
    if (b < 4) {
      c.chord(CH.RHODES, chord, tt + Math.round(beat * 0.5), Math.round(beat * 1.0), 60 - b * 8);
    }
  }

  return c.build();
}

// ===========================================================================
// 20. Quantum Cascade — deep minimal techno (F minor, 128 BPM)
// ===========================================================================
function composeQuantumCascade(): Uint8Array {
  const c = new Composer(128);
  c.setProgram(CH.PAD, GM.WARM_PAD).setChannel(CH.PAD, { vol: 85, pan: 64, reverb: 110 });
  c.setProgram(CH.STRINGS, GM.METALLIC_PAD).setChannel(CH.STRINGS, { vol: 70, pan: 64, reverb: 115 });
  c.setProgram(CH.BASS, GM.SYNTH_BASS_2).setChannel(CH.BASS, { vol: 100, pan: 64, reverb: 35 });
  c.setProgram(CH.RHODES, GM.RHODES).setChannel(CH.RHODES, { vol: 60, pan: 70, reverb: 80 });
  c.setProgram(CH.BELL, GM.GLOCKENSPIEL).setChannel(CH.BELL, { vol: 75, pan: 80, reverb: 120 });
  c.setProgram(CH.LEAD, GM.SAW_LEAD).setChannel(CH.LEAD, { vol: 65, pan: 60, reverb: 80 });
  c.setProgram(CH.PIANO, GM.MARIMBA).setChannel(CH.PIANO, { vol: 55, pan: 45, reverb: 90 });
  c.setChannel(CH.DRUMS, { vol: 85, reverb: 50 });

  // Fm9: 53=F, 56=Ab, 60=C, 63=Eb, 67=G
  const A = [[53, 56, 60, 63, 67]];
  // Cm9 (the v): 48=C, 51=Eb, 55=G, 58=Bb, 62=D
  const B = [[48, 51, 55, 58, 62]];

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // ---- Intro (4 bars) — pad swell, kick fades in --------------
  for (let b = 0; b < 4; b++) {
    const tt = t + b * bar;
    sustainChords(c, CH.PAD, tt, A, 1, 60 + b * 8);
    sustainChords(c, CH.STRINGS, tt, A, 1, 40 + b * 8);
    c.note(CH.BASS, 29, tt, bar, 70 + b * 5);
    for (let i = 0; i < 4; i++) c.drum(DRUM.KICK, tt + i * beat, 50 + b * 14);
  }
  t += 4 * bar;

  // ---- A (16 bars) — driving, hypnotic ------------------------
  for (let b = 0; b < 16; b++) {
    const chord = A[0]!;
    const tt = t + b * bar;
    sustainChords(c, CH.PAD, tt, A, 1, 80);
    sustainChords(c, CH.STRINGS, tt, A, 1, 55);
    c.note(CH.BASS, 29, tt, bar, 90);
    // Pulsing 8th-note bass on root
    for (let i = 1; i < 8; i++) {
      if (i % 2 === 1) c.note(CH.BASS, 29, tt + Math.round(i * beat * 0.5), Math.round(beat * 0.45), 65);
    }
    for (let i = 0; i < 4; i++) c.drum(DRUM.KICK, tt + i * beat, 105);
    // Hat pattern
    for (let i = 0; i < 8; i++) {
      const isOpen = i === 6 && b % 4 === 3;
      c.drum(isOpen ? DRUM.HAT_OPEN : DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.5 + beat * 0.25), isOpen ? 70 : 45);
    }
    // Subtle clap on 2 and 4 every other bar
    if (b % 2 === 1) {
      c.drum(DRUM.CLAP, tt + beat, 60);
      c.drum(DRUM.CLAP, tt + beat * 3, 55);
    }
    // Off-beat rhodes stabs every 4 bars (sparse, dub-techno feel)
    if (b % 4 === 1) {
      c.chord(CH.RHODES, chord, tt + Math.round(beat * 0.5), Math.round(beat * 1.4), 55);
      c.chord(CH.RHODES, chord, tt + Math.round(beat * 2.5), Math.round(beat * 1.4), 55);
    }
    // Bell drift every 8 bars
    if (b % 8 === 4) {
      c.note(CH.BELL, 75, tt + Math.round(beat * 1.5), beat * 2.5, 70); // Eb6
    }
  }
  t += 16 * bar;

  // ---- B (8 bars) — modulation, drop the kick, melodic --------
  for (let b = 0; b < 8; b++) {
    const chord = B[0]!;
    const tt = t + b * bar;
    sustainChords(c, CH.PAD, tt, B, 1, 80);
    sustainChords(c, CH.STRINGS, tt, B, 1, 60);
    c.note(CH.BASS, 24, tt, bar, 80);
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 0.5), Math.round(beat * 1.4), 60);
    // Sparse kick
    c.drum(DRUM.KICK, tt, 80);
    if (b >= 4) c.drum(DRUM.KICK, tt + beat * 2, 75);
  }
  // Lead motif over Cm9 — pentatonic descent (C Eb G Bb F → all chord tones)
  const leadB: Array<[number | null, number]> = [
    [72, 1.5], [75, 0.5], [79, 2],     // C Eb G (root, b3, 5)
    [82, 1], [79, 1], [75, 2],         // Bb G Eb
    [75, 1], [79, 1], [82, 2],         // Eb G Bb
    [75, 1], [72, 1], [70, 2],         // Eb C Bb (5 of Cm9 + ...) — wait 70 = Bb, in C minor scale ✓
    [72, 1.5], [75, 0.5], [79, 2],
    [82, 1], [79, 1], [75, 2],
    [75, 1], [79, 1], [82, 2],
    [72, 4],                           // C held (root)
  ];
  c.phrase(CH.LEAD, t + Math.round(beat * 0.5), leadB, 75);
  t += 8 * bar;

  // ---- A' (16 bars) — back to F minor, denser groove ----------
  for (let b = 0; b < 16; b++) {
    const chord = A[0]!;
    const tt = t + b * bar;
    sustainChords(c, CH.PAD, tt, A, 1, 80);
    sustainChords(c, CH.STRINGS, tt, A, 1, 60);
    c.note(CH.BASS, 29, tt, bar, 95);
    for (let i = 1; i < 8; i++) {
      if (i % 2 === 1) c.note(CH.BASS, 29, tt + Math.round(i * beat * 0.5), Math.round(beat * 0.45), 70);
    }
    for (let i = 0; i < 4; i++) c.drum(DRUM.KICK, tt + i * beat, 110);
    for (let i = 0; i < 8; i++) {
      const isOpen = i === 6;
      c.drum(isOpen ? DRUM.HAT_OPEN : DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.5 + beat * 0.25), isOpen ? 75 : 50);
    }
    if (b % 2 === 1) {
      c.drum(DRUM.CLAP, tt + beat, 70);
      c.drum(DRUM.CLAP, tt + beat * 3, 65);
    }
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 0.5), Math.round(beat * 1.2), 60);
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 2.5), Math.round(beat * 1.2), 60);
    // Saw lead arp in second half — Fm9 arpeggio
    if (b >= 8) {
      const arp = [chord[1]! + 12, chord[2]! + 12, chord[3]! + 12, chord[4]! + 12];
      c.arp(CH.LEAD, arp, tt, bar, 60);
    }
    if (b % 4 === 0) {
      c.note(CH.BELL, [72, 75, 79, 75][Math.floor(b / 4) % 4]!, tt + Math.round(beat * 0.5), beat * 2, 70); // C Eb G Eb (Fm tones)
    }
  }
  t += 16 * bar;

  // ---- Outro (8 bars) — slow fade -----------------------------
  for (let b = 0; b < 8; b++) {
    const chord = A[0]!;
    const tt = t + b * bar;
    sustainChords(c, CH.PAD, tt, A, 1, 75 - b * 4);
    c.note(CH.BASS, 29, tt, bar, 85 - b * 9);
    for (let i = 0; i < 4; i++) c.drum(DRUM.KICK, tt + i * beat, 100 - b * 11);
    if (b < 4) c.chord(CH.RHODES, chord, tt + Math.round(beat * 0.5), Math.round(beat * 1.0), 55 - b * 8);
  }

  return c.build();
}

// ===========================================================================
// 21. Latency Drift — melodic minimal techno (C minor, 122 BPM)
// ===========================================================================
function composeLatencyDrift(): Uint8Array {
  const c = new Composer(122);
  c.setProgram(CH.PAD, GM.HALO_PAD).setChannel(CH.PAD, { vol: 85, pan: 64, reverb: 115 });
  c.setProgram(CH.RHODES, GM.RHODES).setChannel(CH.RHODES, { vol: 80, pan: 70, reverb: 80 });
  c.setProgram(CH.BASS, GM.SYNTH_BASS_2).setChannel(CH.BASS, { vol: 95, pan: 64, reverb: 35 });
  c.setProgram(CH.LEAD, GM.FLUTE).setChannel(CH.LEAD, { vol: 80, pan: 60, reverb: 95 });
  c.setProgram(CH.PIANO, GM.MARIMBA).setChannel(CH.PIANO, { vol: 65, pan: 45, reverb: 85 });
  c.setProgram(CH.BELL, GM.GLOCKENSPIEL).setChannel(CH.BELL, { vol: 65, pan: 80, reverb: 115 });
  c.setProgram(CH.STRINGS, GM.STRINGS_2).setChannel(CH.STRINGS, { vol: 60, pan: 64, reverb: 105 });
  c.setChannel(CH.DRUMS, { vol: 85, reverb: 55 });

  // Cm7 ↔ Abmaj7 oscillation
  // Cm7: 48=C, 51=Eb, 55=G, 58=Bb
  // Abmaj7: 44=Ab, 48=C, 51=Eb, 55=G
  const A = [
    [48, 51, 55, 58],
    [44, 48, 51, 55],
  ];
  // B section: Fm7 - Bbmaj7 (modal interchange)
  // Fm7: 41=F, 44=Ab, 48=C, 51=Eb
  // Bbmaj7: 46=Bb, 50=D, 53=F, 57=A
  const B = [
    [41, 44, 48, 51],
    [46, 50, 53, 57],
  ];

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // ---- Intro (4 bars) — strings + bass + flute call -----------
  sustainChords(c, CH.PAD, t, A, 4, 70);
  sustainChords(c, CH.STRINGS, t, A, 4, 50);
  bassRoot(c, CH.BASS, t, A, 4, -24, 75);
  // Flute call hint in last 2 bars
  c.note(CH.LEAD, 75, t + 2 * bar + Math.round(beat * 0.5), beat * 1.2, 65); // Eb5
  c.note(CH.LEAD, 79, t + 3 * bar, beat * 3, 70); // G5
  t += 4 * bar;

  // ---- A (16 bars) — main groove with rhodes + flute ---------
  for (let b = 0; b < 16; b++) {
    const chord = A[b % A.length]!;
    const tt = t + b * bar;
    sustainChords(c, CH.PAD, tt, [chord], 1, 75);
    sustainChords(c, CH.STRINGS, tt, [chord], 1, 50);
    c.note(CH.BASS, chord[0]! - 12, tt, bar, 90);
    // Off-beat rhodes
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 0.5), Math.round(beat * 1.3), 60);
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 2.5), Math.round(beat * 1.3), 60);
    // 4-on-the-floor kick
    for (let i = 0; i < 4; i++) c.drum(DRUM.KICK, tt + i * beat, 95);
    // Hats
    for (let i = 0; i < 8; i++) {
      const isOpen = i === 6;
      c.drum(isOpen ? DRUM.HAT_OPEN : DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.5 + beat * 0.25), isOpen ? 70 : 45);
    }
    // Clap on 2+4 every other bar (sparse)
    if (b % 2 === 1) {
      c.drum(DRUM.CLAP, tt + beat, 65);
      c.drum(DRUM.CLAP, tt + beat * 3, 60);
    }
  }
  // Flute melody — 8 bars, repeated. Cm7 / Abmaj7 cycling
  // All notes from C natural minor scale (C D Eb F G Ab Bb)
  const fluteA: Array<[number | null, number]> = [
    [75, 1.5], [79, 0.5], [82, 1], [79, 1],   // Cm7: Eb G Bb G (b3 5 b7 5) ✓
    [80, 1], [79, 1], [75, 2],                 // Abmaj7: Ab G Eb (root, 7, 5) ✓
    [75, 1], [79, 1], [82, 2],                 // Cm7: Eb G Bb ✓
    [80, 1.5], [75, 0.5], [72, 2],             // Abmaj7: Ab Eb C (root, 5, 3) ✓
    [75, 1.5], [79, 0.5], [82, 1], [86, 1],   // Cm7: Eb G Bb D (chord + 9 color)
    [84, 1], [82, 1], [79, 2],                 // Abmaj7: C Bb G (3, 9 color, 7) ✓
    [82, 1], [79, 1], [75, 2],                 // Cm7: Bb G Eb ✓
    [72, 4],                                    // Abmaj7: C held (3rd) ✓
  ];
  // Play melody twice — once at bar 4, once at bar 12
  c.phrase(CH.LEAD, t + 4 * bar + Math.round(beat * 0.5), fluteA, 80);
  t += 16 * bar;

  // ---- B (8 bars) — modal interchange to Fm7-Bbmaj7 -----------
  for (let b = 0; b < 8; b++) {
    const chord = B[b % B.length]!;
    const tt = t + b * bar;
    sustainChords(c, CH.PAD, tt, [chord], 1, 80);
    sustainChords(c, CH.STRINGS, tt, [chord], 1, 60);
    c.note(CH.BASS, chord[0]! - 12, tt, bar, 85);
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 0.5), Math.round(beat * 1.3), 65);
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 2.5), Math.round(beat * 1.3), 65);
    // Half-time drum feel for contrast
    c.drum(DRUM.KICK, tt, 100);
    c.drum(DRUM.KICK, tt + beat * 2, 90);
    c.drum(DRUM.SNARE, tt + beat * 2, 85);
    for (let i = 0; i < 4; i++) c.drum(DRUM.HAT_CLOSED, tt + i * beat + Math.round(beat * 0.5), 50);
    // Marimba accent
    if (b % 2 === 0) {
      c.note(CH.PIANO, chord[2]! + 12, tt + Math.round(beat * 1.5), Math.round(beat * 0.5), 60);
      c.note(CH.PIANO, chord[3]! + 12, tt + Math.round(beat * 2.5), Math.round(beat * 0.5), 60);
    }
  }
  // Bell carry-over melody — slow, dreamy, all chord tones
  const bellNotes = [80, 84, 87, 84, 80, 84, 87, 84]; // Ab C Eb C / over Fm Bb cycle
  // Bar 0 (Fm7 = F Ab C Eb): 80=Ab (b3) ✓
  // Bar 1 (Bbmaj7 = Bb D F A): 84=C (9 color)
  // Bar 2 (Fm7): 87=Eb (b7) ✓
  // Bar 3 (Bbmaj7): 84=C (9) ...
  for (let b = 0; b < 8; b++) {
    c.note(CH.BELL, bellNotes[b]!, t + b * bar + beat, beat * 3, 65);
  }
  t += 8 * bar;

  // ---- A' (16 bars) — full energy, layered melodies ----------
  for (let b = 0; b < 16; b++) {
    const chord = A[b % A.length]!;
    const tt = t + b * bar;
    sustainChords(c, CH.PAD, tt, [chord], 1, 80);
    sustainChords(c, CH.STRINGS, tt, [chord], 1, 60);
    c.note(CH.BASS, chord[0]! - 12, tt, bar, 95);
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 0.5), Math.round(beat * 1.3), 65);
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 2.5), Math.round(beat * 1.3), 65);
    for (let i = 0; i < 4; i++) c.drum(DRUM.KICK, tt + i * beat, 105);
    for (let i = 0; i < 16; i++) {
      const isOpen = i === 14;
      c.drum(isOpen ? DRUM.HAT_OPEN : DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.25), isOpen ? 75 : i % 4 === 0 ? 55 : 40);
    }
    c.drum(DRUM.CLAP, tt + beat, 75);
    c.drum(DRUM.CLAP, tt + beat * 3, 70);
    // Marimba arpeggio
    if (b % 2 === 0) {
      const arp = [chord[0]! + 12, chord[2]! + 12, chord[3]! + 12, chord[2]! + 12];
      c.arp(CH.PIANO, arp, tt, bar, 55);
    }
  }
  // Flute melody — repeat both halves
  c.phrase(CH.LEAD, t + Math.round(beat * 0.5), fluteA, 85);
  c.phrase(CH.LEAD, t + 8 * bar + Math.round(beat * 0.5), fluteA, 80);
  t += 16 * bar;

  // ---- Outro (8 bars) — slow fade ----------------------------
  for (let b = 0; b < 8; b++) {
    const chord = A[b % A.length]!;
    const tt = t + b * bar;
    sustainChords(c, CH.PAD, tt, [chord], 1, 75 - b * 5);
    c.note(CH.BASS, chord[0]! - 12, tt, bar, 80 - b * 8);
    if (b < 4) c.chord(CH.RHODES, chord, tt + Math.round(beat * 0.5), Math.round(beat * 1.0), 55 - b * 8);
    if (b < 5) {
      for (let i = 0; i < 4; i++) c.drum(DRUM.KICK, tt + i * beat, 95 - b * 13);
    }
  }

  return c.build();
}

// ===========================================================================
// 22. Neon Detective — 80s noir saxophone (D minor, 112 BPM)
// ===========================================================================
function composeNeonDetective(): Uint8Array {
  const c = new Composer(112);
  c.setProgram(CH.LEAD, GM.ALTO_SAX).setChannel(CH.LEAD, { vol: 95, pan: 60, reverb: 90 });
  c.setProgram(CH.RHODES, GM.RHODES).setChannel(CH.RHODES, { vol: 85, pan: 55, reverb: 75 });
  c.setProgram(CH.BASS, GM.FRETLESS_BASS).setChannel(CH.BASS, { vol: 95, pan: 64, reverb: 50 });
  c.setProgram(CH.STRINGS, GM.STRINGS_2).setChannel(CH.STRINGS, { vol: 65, pan: 64, reverb: 100 });
  c.setProgram(CH.EXTRA, GM.BRASS_SECTION).setChannel(CH.EXTRA, { vol: 75, pan: 70, reverb: 75 });
  c.setProgram(CH.PAD, GM.WARM_PAD).setChannel(CH.PAD, { vol: 55, pan: 64, reverb: 100 });
  c.setProgram(CH.PIANO, GM.VIBES).setChannel(CH.PIANO, { vol: 60, pan: 75, reverb: 90 });
  c.setChannel(CH.DRUMS, { vol: 85, reverb: 55 });

  // Dm7 - G7 - Cmaj7 - Am7  (smooth jazz cycle)
  const A = [
    [50, 53, 57, 60],   // Dm7
    [55, 59, 62, 65],   // G7
    [48, 52, 55, 59],   // Cmaj7
    [45, 48, 52, 55],   // Am7
  ];
  // Bm7b5 - E7 - Am7 - A7  (turnaround that pushes back to D)
  const B = [
    [47, 50, 53, 57],   // Bm7b5
    [52, 56, 59, 62],   // E7
    [45, 48, 52, 55],   // Am7
    [45, 49, 52, 55],   // A7 (raises 3rd to push to Dm)
  ];

  const bar = c.bars(1);
  const beat = c.beats(1);
  const r = rng(112);
  let t = 0;

  // ---- Intro (4 bars) — fretless bass walking + brushed kit + rhodes
  for (let b = 0; b < 4; b++) {
    const chord = A[b]!;
    walkingBass(c, CH.BASS, t + b * bar, chord[0]! - 12, 1, r, 80);
    if (b >= 1) {
      c.chord(CH.RHODES, chord.slice(1), t + b * bar, Math.round(beat * 1.5), 60);
      c.chord(CH.RHODES, chord.slice(1), t + b * bar + Math.round(beat * 2.5), Math.round(beat * 1.5), 55);
    }
    if (b >= 2) {
      c.drum(DRUM.SIDE_STICK, t + b * bar + beat, 50);
      c.drum(DRUM.SIDE_STICK, t + b * bar + beat * 3, 50);
      for (let i = 0; i < 4; i++) c.drum(DRUM.HAT_CLOSED, t + b * bar + i * beat + Math.round(beat * 0.5), 35);
    }
  }
  sustainChords(c, CH.PAD, t, A, 4, 35);
  t += 4 * bar;

  // ---- A (8 bars) — full quartet, sax melody bars 4-7 --------
  for (let b = 0; b < 8; b++) {
    const chord = A[b % A.length]!;
    const tt = t + b * bar;
    walkingBass(c, CH.BASS, tt, chord[0]! - 12, 1, r, 85);
    c.chord(CH.RHODES, chord.slice(1), tt, Math.round(beat * 1.4), 70);
    c.chord(CH.RHODES, chord.slice(1), tt + Math.round(beat * 2.5), Math.round(beat * 1.4), 65);
    sustainChords(c, CH.PAD, tt, [chord], 1, 45);
    // Brushed kit
    c.drum(DRUM.KICK_SOFT, tt, 65);
    c.drum(DRUM.SIDE_STICK, tt + beat, 55);
    c.drum(DRUM.SIDE_STICK, tt + beat * 3, 55);
    for (let i = 0; i < 4; i++) c.drum(DRUM.HAT_CLOSED, tt + i * beat + Math.round(beat * 0.5), 40);
  }
  // Sax melody (chord-tone heavy, smoky vibe). Plays bars 4-7 of A.
  // Progression at bars 4-7 = Dm7-G7-Cmaj7-Am7 again.
  const saxA: Array<[number | null, number]> = [
    [69, 1.5], [72, 0.5], [74, 1], [72, 1],     // Dm7: A C D C (5, b7, root, b7)... wait Dm7=DFAC. 69=A=5, 72=C=b7, 74=D=root
    [71, 1], [69, 1], [67, 2],                   // G7=GBDF: 71=B=3, 69=A=9 color, 67=G=root ✓
    [64, 1], [67, 1], [71, 1], [72, 1],          // Cmaj7=CEGB: 64=E=3, 67=G=5, 71=B=7, 72=C=root ✓
    [67, 1], [64, 1], [60, 2],                   // Am7=ACEG: 67=G=b7, 64=E=5, 60=C=b3 ✓
  ];
  c.phrase(CH.LEAD, t + 4 * bar + Math.round(beat * 0.5), saxA, 90);
  t += 8 * bar;

  // ---- B (8 bars) — bridge with sax ascending phrase ----------
  for (let b = 0; b < 8; b++) {
    const chord = B[b % B.length]!;
    const tt = t + b * bar;
    walkingBass(c, CH.BASS, tt, chord[0]! - 12, 1, r, 85);
    c.chord(CH.RHODES, chord.slice(1), tt, Math.round(beat * 1.4), 70);
    c.chord(CH.RHODES, chord.slice(1), tt + Math.round(beat * 2.5), Math.round(beat * 1.4), 65);
    sustainChords(c, CH.STRINGS, tt, [chord], 1, 55);
    c.drum(DRUM.KICK_SOFT, tt, 70);
    c.drum(DRUM.SIDE_STICK, tt + beat, 60);
    c.drum(DRUM.SIDE_STICK, tt + beat * 3, 60);
    for (let i = 0; i < 4; i++) c.drum(DRUM.HAT_CLOSED, tt + i * beat + Math.round(beat * 0.5), 45);
    // Vibes shimmer on chord 1
    c.note(CH.PIANO, chord[2]! + 12, tt + Math.round(beat * 0.25), Math.round(beat * 0.5), 50);
  }
  // Sax bridge — climbing phrase, all chord tones / scale notes
  // Bars 1-8 over Bm7b5 / E7 / Am7 / A7 / Bm7b5 / E7 / Am7 / A7
  const saxB: Array<[number | null, number]> = [
    [71, 1], [74, 1], [77, 2],          // Bm7b5: B D F (root, b3, b5)
    [76, 1], [74, 1], [71, 2],          // E7: E D B (root, b7, 5)
    [72, 1], [76, 1], [79, 2],          // Am7: C E G (b3, 5, b7)
    [73, 0.5], [76, 0.5], [73, 1], [69, 2],  // A7: C# E C# A (3, 5, 3, root)
    [74, 1], [77, 1], [81, 2],          // Bm7b5: D F A (b3, b5, b7)
    [76, 0.5], [80, 0.5], [76, 1], [74, 2],  // E7: E G# E D (root, 3, root, b7)
    [72, 1], [76, 1], [79, 1], [76, 1], // Am7: C E G E
    [73, 1], [76, 1], [69, 2],          // A7: C# E A
  ];
  c.phrase(CH.LEAD, t + Math.round(beat * 0.5), saxB, 95);
  t += 8 * bar;

  // ---- A' (8 bars) — full ensemble, sax climax ---------------
  for (let b = 0; b < 8; b++) {
    const chord = A[b % A.length]!;
    const tt = t + b * bar;
    walkingBass(c, CH.BASS, tt, chord[0]! - 12, 1, r, 90);
    c.chord(CH.RHODES, chord.slice(1), tt, Math.round(beat * 1.4), 75);
    c.chord(CH.RHODES, chord.slice(1), tt + Math.round(beat * 1.5), Math.round(beat * 1.0), 65);
    c.chord(CH.RHODES, chord.slice(1), tt + Math.round(beat * 2.5), Math.round(beat * 1.4), 70);
    sustainChords(c, CH.STRINGS, tt, [chord], 1, 55);
    sustainChords(c, CH.PAD, tt, [chord], 1, 50);
    c.drum(DRUM.KICK_SOFT, tt, 75);
    c.drum(DRUM.SIDE_STICK, tt + beat, 65);
    c.drum(DRUM.SIDE_STICK, tt + beat * 3, 65);
    for (let i = 0; i < 8; i++) c.drum(DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.5), i % 2 === 0 ? 50 : 40);
    // Brass stab on bar 1 of each phrase
    if (b === 0 || b === 4) c.chord(CH.EXTRA, chord, tt, Math.round(beat * 0.5), 80);
  }
  // Sax octave-up climax
  const saxAp = saxA.map(([m, b]) => [m === null ? null : m + 12, b] as [number | null, number]);
  c.phrase(CH.LEAD, t + Math.round(beat * 0.5), saxAp, 100);
  t += 8 * bar;

  // ---- Outro (4 bars) — final cadence ------------------------
  const outro = [B[1]!, B[2]!, A[0]!, A[0]!];  // E7 - Am7 - Dm7 - Dm7 (ii-V-i in D)
  for (let b = 0; b < 4; b++) {
    const chord = outro[b]!;
    const tt = t + b * bar;
    walkingBass(c, CH.BASS, tt, chord[0]! - 12, 1, r, 80);
    c.chord(CH.RHODES, chord.slice(1), tt, Math.round(bar * 0.95), 75);
    sustainChords(c, CH.PAD, tt, [chord], 1, 60);
    if (b < 3) {
      c.drum(DRUM.KICK_SOFT, tt, 70);
      c.drum(DRUM.SIDE_STICK, tt + beat, 55);
      c.drum(DRUM.SIDE_STICK, tt + beat * 3, 55);
    }
  }
  // Final sax phrase resolving to D
  c.note(CH.LEAD, 74, t + 3 * bar, c.beats(4), 75); // D5

  return c.build();
}

// ===========================================================================
// 23. Boulevard at Midnight — 80s synthwave-ballad with sax (F minor, 116 BPM)
// ===========================================================================
function composeBoulevardMidnight(): Uint8Array {
  const c = new Composer(116);
  c.setProgram(CH.LEAD, GM.ALTO_SAX).setChannel(CH.LEAD, { vol: 95, pan: 60, reverb: 95 });
  c.setProgram(CH.RHODES, GM.RHODES).setChannel(CH.RHODES, { vol: 80, pan: 55, reverb: 75 });
  c.setProgram(CH.BASS, GM.FRETLESS_BASS).setChannel(CH.BASS, { vol: 95, pan: 64, reverb: 45 });
  c.setProgram(CH.STRINGS, GM.STRINGS_2).setChannel(CH.STRINGS, { vol: 75, pan: 64, reverb: 105 });
  c.setProgram(CH.PAD, GM.WARM_PAD).setChannel(CH.PAD, { vol: 70, pan: 64, reverb: 110 });
  c.setProgram(CH.PIANO, GM.PIANO).setChannel(CH.PIANO, { vol: 65, pan: 50, reverb: 70 });
  c.setProgram(CH.EXTRA, GM.SYNTH_BRASS_1).setChannel(CH.EXTRA, { vol: 70, pan: 70, reverb: 75 });
  c.setProgram(CH.GUITAR, GM.CLEAN_GUITAR).setChannel(CH.GUITAR, { vol: 60, pan: 80, reverb: 80 });
  c.setChannel(CH.DRUMS, { vol: 85, reverb: 60 });

  // Fm - Db - Bb - C7  (relative-minor 80s pop progression)
  // Fm: 53=F, 56=Ab, 60=C
  // Db: 49=Db, 53=F, 56=Ab
  // Bb (acts like ♭III? No, in F minor Bb is iv): 46=Bb, 50=D, 53=F — wait that's Bb major. F minor's iv would be Bbm. Let me keep Bb major (♭IV borrowing).
  // Actually F natural minor: F G Ab Bb C Db Eb. Bb is in scale as the IV (or Bb minor as iv natural). Major Bb = brightening. Let's use Bbm7 (iv chord).
  // Bbm7: 46=Bb, 49=Db, 53=F, 56=Ab
  // C7: 48=C, 52=E, 55=G, 58=Bb (V7 of Fm — E natural pulls back to F)
  const A = [
    [53, 56, 60, 63],   // Fm7 (added 7)
    [49, 52, 56, 60],   // Dbmaj7
    [46, 49, 53, 56],   // Bbm7
    [48, 52, 55, 58],   // C7
  ];
  // B section: Ab - Eb - Fm - C7  (relative-major lift then back)
  const B = [
    [44, 48, 51, 55],   // Abmaj7
    [51, 55, 58, 62],   // Ebmaj7
    [53, 56, 60, 63],   // Fm7
    [48, 52, 55, 58],   // C7
  ];

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // ---- Intro (4 bars) — piano arp + bass + clean guitar pluck
  for (let b = 0; b < 4; b++) {
    const chord = A[b]!;
    const tt = t + b * bar;
    sustainChords(c, CH.PAD, tt, [chord], 1, 55);
    sustainChords(c, CH.STRINGS, tt, [chord], 1, 50);
    c.note(CH.BASS, chord[0]! - 12, tt, bar, 75);
    // Piano arp
    const arp = [chord[0]!, chord[2]!, chord[3]!, chord[2]! + 12];
    c.arp(CH.PIANO, arp, tt, bar, 65);
    // Clean guitar pluck on beat 1
    c.chord(CH.GUITAR, chord, tt, Math.round(beat * 0.5), 55);
  }
  // Sax pickup phrase last bar — F minor pentatonic (F Ab Bb C Eb)
  c.note(CH.LEAD, 75, t + 3 * bar + Math.round(beat * 2.5), Math.round(beat * 0.5), 70); // Eb5
  c.note(CH.LEAD, 77, t + 3 * bar + beat * 3, Math.round(beat * 0.5), 75); // F5
  c.note(CH.LEAD, 80, t + 3 * bar + Math.round(beat * 3.5), Math.round(beat * 0.5), 80); // Ab5
  t += 4 * bar;

  // ---- A (8 bars) — full ensemble + sax melody ---------------
  for (let b = 0; b < 8; b++) {
    const chord = A[b % A.length]!;
    const tt = t + b * bar;
    sustainChords(c, CH.PAD, tt, [chord], 1, 65);
    sustainChords(c, CH.STRINGS, tt, [chord], 1, 60);
    c.note(CH.BASS, chord[0]! - 12, tt, bar, 90);
    // Bass groove — root on 1, 5th on 3
    c.note(CH.BASS, chord[0]! - 12, tt + beat * 2, beat, 80);
    c.note(CH.BASS, chord[0]! - 5, tt + beat * 3, beat, 75);
    // Rhodes comp on offbeats
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 0.5), Math.round(beat * 1.0), 65);
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 2.5), Math.round(beat * 1.0), 60);
    // Drums — pop ballad pattern
    c.drum(DRUM.KICK, tt, 95);
    c.drum(DRUM.KICK, tt + beat * 2, 90);
    c.drum(DRUM.SNARE, tt + beat, 95);
    c.drum(DRUM.SNARE, tt + beat * 3, 95);
    for (let i = 0; i < 8; i++) c.drum(DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.5 + beat * 0.25), 45);
    // Guitar light pluck
    c.chord(CH.GUITAR, chord, tt, Math.round(beat * 0.4), 50);
  }
  // Sax melody — F minor pentatonic flourish, chord-tone landings.
  // Bars 0-3 = Fm7 - Dbmaj7 - Bbm7 - C7
  const saxA: Array<[number | null, number]> = [
    [77, 0.5], [80, 0.5], [84, 1], [80, 1], [77, 1],   // Fm7: F Ab C Ab F (root, b3, 5, b3, root)
    [80, 0.5], [82, 0.5], [80, 1], [77, 1], [73, 1],   // Dbmaj7: Ab Bb Ab F Db (5, 9, 5, 3, root)
    [82, 1], [80, 1], [77, 1], [73, 1],                // Bbm7: Bb Ab F Db (root, b7, 5, b3)
    [79, 0.5], [82, 0.5], [79, 1], [76, 2],            // C7: G Bb G E (5, b7, 5, 3)
  ];
  c.phrase(CH.LEAD, t + 4 * bar + Math.round(beat * 0.5), saxA, 95);
  t += 8 * bar;

  // ---- B (8 bars) — relative major lift, synth-brass swells ---
  for (let b = 0; b < 8; b++) {
    const chord = B[b % B.length]!;
    const tt = t + b * bar;
    sustainChords(c, CH.PAD, tt, [chord], 1, 70);
    sustainChords(c, CH.STRINGS, tt, [chord], 1, 70);
    c.note(CH.BASS, chord[0]! - 12, tt, bar, 90);
    c.note(CH.BASS, chord[0]! - 5, tt + beat * 2, beat * 2, 80);
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 0.5), Math.round(beat * 1.0), 70);
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 2.5), Math.round(beat * 1.0), 65);
    // Synth brass swell every 2 bars
    if (b % 2 === 0) c.chord(CH.EXTRA, chord, tt, bar * 2, 70);
    c.drum(DRUM.KICK, tt, 100);
    c.drum(DRUM.KICK, tt + beat * 2, 95);
    c.drum(DRUM.SNARE, tt + beat, 100);
    c.drum(DRUM.SNARE, tt + beat * 3, 100);
    for (let i = 0; i < 8; i++) c.drum(DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.5 + beat * 0.25), 50);
  }
  // Sax bridge — soaring, climbing.
  // Bars 0-7 = Abmaj7 - Ebmaj7 - Fm7 - C7 / repeat
  const saxB: Array<[number | null, number]> = [
    [80, 1], [84, 1], [87, 2],   // Abmaj7: Ab C Eb (root, 3, 5)
    [87, 1], [86, 1], [82, 2],   // Ebmaj7: Eb D Bb (root, 7, 5)
    [80, 1], [84, 1], [89, 2],   // Fm7: Ab C F (b3, 5, root)
    [86, 1], [84, 1], [82, 2],   // C7: D C Bb (9 color, root, b7)
    [80, 1], [84, 1], [87, 2],   // Abmaj7
    [89, 1], [87, 1], [84, 2],   // Ebmaj7: F Eb C (9 color, root, 6)
    [80, 1], [84, 1], [89, 2],   // Fm7
    [82, 1], [80, 1], [76, 2],   // C7: Bb Ab E (b7, 13 color, 3)
  ];
  c.phrase(CH.LEAD, t + Math.round(beat * 0.5), saxB, 100);
  t += 8 * bar;

  // ---- A' (8 bars) — full energy, sax octave variation -------
  for (let b = 0; b < 8; b++) {
    const chord = A[b % A.length]!;
    const tt = t + b * bar;
    sustainChords(c, CH.PAD, tt, [chord], 1, 70);
    sustainChords(c, CH.STRINGS, tt, [chord], 1, 65);
    c.note(CH.BASS, chord[0]! - 12, tt, bar, 95);
    c.note(CH.BASS, chord[0]! - 5, tt + beat * 2, beat * 2, 85);
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 0.5), Math.round(beat * 1.0), 70);
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 1.5), Math.round(beat * 1.0), 65);
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 2.5), Math.round(beat * 1.0), 70);
    c.drum(DRUM.KICK, tt, 105);
    c.drum(DRUM.KICK, tt + beat * 2, 100);
    c.drum(DRUM.SNARE, tt + beat, 105);
    c.drum(DRUM.SNARE, tt + beat * 3, 105);
    for (let i = 0; i < 16; i++) {
      c.drum(i === 14 ? DRUM.HAT_OPEN : DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.25), i % 4 === 0 ? 60 : 40);
    }
    if (b === 0 || b === 4) c.chord(CH.EXTRA, chord, tt, beat, 80);
    c.chord(CH.GUITAR, chord, tt, Math.round(beat * 0.4), 55);
  }
  // Sax climax — same melody, this time louder + with counter-melody
  c.phrase(CH.LEAD, t + Math.round(beat * 0.5), saxA, 100);
  // Counter-melody on rhodes (vibes-style with same channel)
  const counterMelody: Array<[number | null, number]> = [
    [null, 4], [null, 4], [null, 4], [null, 4],
    [60, 1], [63, 1], [60, 2],   // Fm reprise
    [56, 1], [60, 1], [56, 2],   // Db
    [58, 1], [56, 1], [53, 2],   // Bbm
    [55, 4],                      // C7 — G held
  ];
  c.phrase(CH.PIANO, t, counterMelody, 65);
  t += 8 * bar;

  // ---- Outro (4 bars) — fade with final sax note -------------
  const outro = [A[2]!, A[3]!, A[0]!, A[0]!];   // Bbm - C7 - Fm - Fm (iv-V7-i-i)
  for (let b = 0; b < 4; b++) {
    const chord = outro[b]!;
    const tt = t + b * bar;
    sustainChords(c, CH.PAD, tt, [chord], 1, 65);
    sustainChords(c, CH.STRINGS, tt, [chord], 1, 65);
    c.note(CH.BASS, chord[0]! - 12, tt, bar, 85 - b * 10);
    c.chord(CH.RHODES, chord, tt + Math.round(beat * 0.5), Math.round(beat * 1.0), 60 - b * 10);
    if (b < 3) {
      c.drum(DRUM.KICK, tt, 95 - b * 12);
      c.drum(DRUM.KICK, tt + beat * 2, 90 - b * 12);
      c.drum(DRUM.SNARE, tt + beat, 90 - b * 12);
      c.drum(DRUM.SNARE, tt + beat * 3, 90 - b * 12);
    }
  }
  // Final sax note resolving to F (root of Fm)
  c.note(CH.LEAD, 77, t + 3 * bar, c.beats(4), 80);

  return c.build();
}

// ===========================================================================
// MENU THEMES — opulent, cinematic title music for the StartScreen
// ===========================================================================

/**
 * The two title themes use a fuller orchestral palette than the in-game
 * tracks. We allocate channels to specific orchestral sections and let
 * sustained brass + choir do the heavy lifting in climaxes.
 */
const MENU_CH = {
  PIANO: 0,
  STRINGS_LOW: 1,    // STRINGS_2 — warm low/mid pad
  CONTRABASS: 2,
  VIOLINS: 3,        // STRINGS_1 — bright high section, often melody
  HORN: 4,           // FRENCH_HORN — heroic mid-melody
  FLUTE: 5,
  OBOE: 6,
  TIMPANI: 7,        // GM program 47 played as melodic pitches (bass register)
  BRASS: 8,          // BRASS_SECTION — climax punctuation
  DRUMS: 9,
  CHOIR: 10,
  HARP: 11,
} as const;

// ===========================================================================
// 17. VibeScraper Overture — heroic anthemic main title (D major, driving)
// ===========================================================================
function composeVibescraperOverture(): Uint8Array {
  const c = new Composer(120);
  c.setProgram(MENU_CH.PIANO, GM.PIANO).setChannel(MENU_CH.PIANO, { vol: 75, pan: 50, reverb: 80 });
  c.setProgram(MENU_CH.STRINGS_LOW, GM.STRINGS_2).setChannel(MENU_CH.STRINGS_LOW, { vol: 95, pan: 64, reverb: 100 });
  c.setProgram(MENU_CH.CONTRABASS, GM.CONTRABASS).setChannel(MENU_CH.CONTRABASS, { vol: 100, pan: 64, reverb: 70 });
  c.setProgram(MENU_CH.VIOLINS, GM.STRINGS_1).setChannel(MENU_CH.VIOLINS, { vol: 100, pan: 75, reverb: 100 });
  c.setProgram(MENU_CH.HORN, GM.FRENCH_HORN).setChannel(MENU_CH.HORN, { vol: 95, pan: 50, reverb: 85 });
  c.setProgram(MENU_CH.FLUTE, GM.FLUTE).setChannel(MENU_CH.FLUTE, { vol: 85, pan: 80, reverb: 90 });
  c.setProgram(MENU_CH.OBOE, GM.OBOE).setChannel(MENU_CH.OBOE, { vol: 75, pan: 45, reverb: 90 });
  c.setProgram(MENU_CH.TIMPANI, GM.TIMPANI).setChannel(MENU_CH.TIMPANI, { vol: 110, pan: 64, reverb: 80 });
  c.setProgram(MENU_CH.BRASS, GM.BRASS_SECTION).setChannel(MENU_CH.BRASS, { vol: 100, pan: 60, reverb: 80 });
  c.setProgram(MENU_CH.CHOIR, GM.CHOIR_AAH).setChannel(MENU_CH.CHOIR, { vol: 70, pan: 64, reverb: 120 });
  c.setProgram(MENU_CH.HARP, GM.HARP).setChannel(MENU_CH.HARP, { vol: 75, pan: 35, reverb: 95 });
  c.setChannel(MENU_CH.DRUMS, { vol: 95, reverb: 70 });

  // Heroic D-major progression: D - A - Bm - F#m / G - D - G - A
  const A_PROG = [
    [50, 54, 57, 62],   // D
    [45, 49, 52, 57],   // A
    [47, 50, 54, 59],   // Bm
    [42, 45, 49, 54],   // F#m
    [43, 47, 50, 55],   // G
    [50, 54, 57, 62],   // D
    [43, 47, 50, 55],   // G
    [45, 49, 52, 57],   // A
  ];
  // B section — Bm-F#m-G-A then push back: triumphant lifts
  const B_PROG = [
    [47, 50, 54, 59],   // Bm
    [42, 45, 49, 54],   // F#m
    [43, 47, 50, 55],   // G
    [45, 49, 52, 57],   // A
    [47, 50, 54, 59],   // Bm
    [55, 59, 62, 67],   // G (octave higher)
    [43, 47, 50, 55],   // G
    [45, 49, 52, 57],   // A — sets up the "truck-driver modulation" up a step
  ];
  // A' modulated up a whole step into E major — instant lift
  const A_PROG_HIGH = A_PROG.map((ch) => ch.map((m) => m + 2));

  // The HOOK — heroic call, snappy 8th-note phrasing, lots of leaps.
  // Eight bars, one phrase per bar, each ending on a strong chord-tone.
  const themeMain: Array<[number | null, number]> = [
    // D bar — D-F#-A leap up, then settle
    [74, 0.5], [78, 0.5], [81, 1], [78, 1], [74, 1],
    // A bar — answer phrase, settle on E
    [76, 0.5], [73, 0.5], [76, 1], [81, 2],
    // Bm bar — push higher, peak F#5
    [74, 0.5], [78, 0.5], [83, 1], [78, 1], [74, 1],
    // F#m bar — descending spiral
    [73, 0.5], [69, 0.5], [66, 1], [73, 2],
    // G bar — climb to high D
    [79, 0.5], [83, 0.5], [86, 1], [83, 1], [79, 1],
    // D bar — peak A5, settle to F#5
    [81, 0.5], [78, 0.5], [86, 1], [81, 2],
    // G bar — momentum, repeat hook
    [79, 0.5], [83, 0.5], [86, 1], [83, 1], [79, 1],
    // A bar — turnaround back to D
    [81, 1], [76, 1], [73, 2],
  ];

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // --------------------------------------------------------------------
  // INTRO (4 bars): brass fanfare + timpani hits → snare crescendo
  // --------------------------------------------------------------------
  // Fanfare on horn + brass — D-A-D motif
  c.note(MENU_CH.HORN, 62, t, beat, 100);
  c.note(MENU_CH.HORN, 69, t + beat, beat, 100);
  c.note(MENU_CH.HORN, 74, t + beat * 2, beat * 2, 105);
  c.note(MENU_CH.BRASS, 62, t, beat, 90);
  c.note(MENU_CH.BRASS, 69, t + beat, beat, 90);
  c.note(MENU_CH.BRASS, 74, t + beat * 2, beat * 2, 95);
  c.note(MENU_CH.TIMPANI, 38, t, beat, 110);
  c.note(MENU_CH.TIMPANI, 38, t + beat * 2, beat, 100);
  c.drum(DRUM.CRASH, t, 110);

  // Bar 2: pedal D + cymbal sizzle
  c.note(MENU_CH.STRINGS_LOW, 50, t + bar, bar, 70);
  c.note(MENU_CH.CONTRABASS, 38, t + bar, bar, 80);
  c.drum(DRUM.RIDE, t + bar, 60);

  // Bar 3: rolling timpani build with strings ostinato preview
  for (let i = 0; i < 8; i++) {
    c.note(MENU_CH.VIOLINS, [62, 66, 69, 66][i % 4]!, t + 2 * bar + Math.round(i * beat * 0.5), Math.round(beat * 0.45), 60 + i * 4);
  }
  c.note(MENU_CH.CONTRABASS, 38, t + 2 * bar, bar, 85);
  for (let i = 0; i < 4; i++) c.note(MENU_CH.TIMPANI, 38, t + 2 * bar + i * beat, Math.round(beat * 0.7), 75 + i * 6);

  // Bar 4: snare-roll crescendo + brass swell into A
  for (let i = 0; i < 16; i++) c.drum(DRUM.SNARE, t + 3 * bar + Math.round(i * beat * 0.25), 50 + i * 4);
  c.chord(MENU_CH.BRASS, [50, 54, 57, 62, 66], t + 3 * bar + beat * 3, beat, 100);
  c.note(MENU_CH.TIMPANI, 38, t + 3 * bar + beat * 3, beat, 105);
  c.note(MENU_CH.CONTRABASS, 38, t + 3 * bar, bar, 90);
  c.drum(DRUM.CRASH, t + 3 * bar + beat * 3, 95);
  t += 4 * bar;

  // --------------------------------------------------------------------
  // A (16 bars = two passes of the 8-bar progression): driving full band
  // --------------------------------------------------------------------
  for (let pass = 0; pass < 2; pass++) {
    for (let b = 0; b < 8; b++) {
      const chord = A_PROG[b]!;
      const tt = t + (pass * 8 + b) * bar;
      // Pad chord (held)
      padChord(c, MENU_CH.STRINGS_LOW, chord, tt, bar, 80);
      // Pumping contrabass — root on every beat
      for (let i = 0; i < 4; i++) c.note(MENU_CH.CONTRABASS, chord[0]! - 12, tt + i * beat, Math.round(beat * 0.85), 95);
      // Driving 8th-note string ostinato — top two notes alternating
      for (let i = 0; i < 8; i++) {
        const v = i % 2 === 0 ? 70 : 55;
        const note = i % 2 === 0 ? chord[2]! : chord[3]!;
        c.note(MENU_CH.VIOLINS, note + 12, tt + Math.round(i * beat * 0.5), Math.round(beat * 0.42), v);
      }
      // Brass stabs on beat 1 of each bar
      c.chord(MENU_CH.BRASS, chord, tt, Math.round(beat * 0.5), 80 + pass * 8);
      // Timpani: D on beat 1, A on beat 3 of "downbeat" bars
      if (b % 2 === 0) {
        c.note(MENU_CH.TIMPANI, chord[0]! - 12, tt, Math.round(beat * 0.6), 95);
        c.note(MENU_CH.TIMPANI, chord[0]! - 12, tt + beat * 2, Math.round(beat * 0.6), 80);
      }
      // Snare on beat 2 + 4
      c.drum(DRUM.SNARE, tt + beat, 80 + pass * 5);
      c.drum(DRUM.SNARE, tt + beat * 3, 80 + pass * 5);
      // Hi-hat 8ths
      for (let i = 0; i < 8; i++) c.drum(DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.5), i % 2 === 0 ? 50 : 40);
    }
    // Heroic main theme — flute + violin + horn on first pass; add piano on second
    c.phrase(MENU_CH.FLUTE, t + pass * 8 * bar, themeMain, 95);
    c.phrase(MENU_CH.VIOLINS, t + pass * 8 * bar, themeMain.map(([m, b]) => [m === null ? null : m - 12, b] as [number | null, number]), 80);
    c.phrase(MENU_CH.HORN, t + pass * 8 * bar, themeMain.map(([m, b]) => [m === null ? null : m - 24, b] as [number | null, number]), 90);
    if (pass === 1) {
      // Cymbal accent at start of pass 2
      c.drum(DRUM.CRASH, t + 8 * bar, 90);
      // Piano doubles flute
      c.phrase(MENU_CH.PIANO, t + 8 * bar, themeMain, 70);
    }
  }
  t += 16 * bar;

  // --------------------------------------------------------------------
  // B (8 bars): bridge — drops to woodwind dialogue, then swells back up
  // --------------------------------------------------------------------
  for (let b = 0; b < 8; b++) {
    const chord = B_PROG[b]!;
    const tt = t + b * bar;
    padChord(c, MENU_CH.STRINGS_LOW, chord, tt, bar, 75);
    c.note(MENU_CH.CONTRABASS, chord[0]! - 12, tt, bar, 85);
    // Half-time feel — kick on 1, snare on 3 (more spacious)
    c.note(MENU_CH.TIMPANI, chord[0]! - 12, tt, Math.round(beat * 0.6), 80);
    c.drum(DRUM.SNARE, tt + beat * 2, 75);
    // Light hat
    for (let i = 0; i < 4; i++) c.drum(DRUM.HAT_CLOSED, tt + i * beat, 35);
  }
  // Oboe call (urgent, climbing) + horn answer in counterpoint
  const oboeBridge: Array<[number | null, number]> = [
    [71, 1], [74, 1], [78, 2],         // Bm
    [73, 1], [69, 1], [66, 2],         // F#m
    [74, 1], [76, 1], [79, 2],         // G
    [76, 1], [78, 1], [81, 2],         // A — push higher
    [83, 1], [86, 1], [83, 2],         // Bm — peak
    [86, 0.5], [83, 0.5], [79, 1], [83, 2], // G high — D B G B (chord tones)
    [83, 0.5], [79, 0.5], [76, 1], [79, 2], // G — B G E G (was A G E G; A was a 9th on the beat)
    [78, 0.5], [81, 0.5], [85, 1], [83, 2], // A — F# A C# B (was [83=B, 85=C#] which had B as 9th held)
  ];
  c.phrase(MENU_CH.OBOE, t, oboeBridge, 90);
  // Flute echoes a diatonic third above (D-major), half a beat behind. A
  // fixed +4 produces D# over Bm and F over F#m — both clash with chord
  // thirds. The diatonic walker stays in key.
  c.phrase(
    MENU_CH.FLUTE,
    t + Math.round(beat * 0.5),
    oboeBridge.slice(0, 14).map(([m, b]) => [m === null ? null : thirdAbove(m, SCALE_D_MAJOR), b] as [number | null, number]),
    75,
  );
  // Choir whispers under the dialogue
  for (let b = 4; b < 8; b++) padChord(c, MENU_CH.CHOIR, B_PROG[b]!.slice(0, 3), t + b * bar, bar, 50 + (b - 4) * 8);
  // Big crescendo into A' — timpani roll + snare buzz
  for (let i = 0; i < 8; i++) {
    c.note(MENU_CH.TIMPANI, 38, t + 7 * bar + Math.round(i * beat * 0.5), Math.round(beat * 0.4), 70 + i * 5);
    c.drum(DRUM.SNARE, t + 7 * bar + Math.round(i * beat * 0.5) + Math.round(beat * 0.25), 60 + i * 6);
  }
  c.drum(DRUM.CRASH, t + 8 * bar, 115);
  t += 8 * bar;

  // --------------------------------------------------------------------
  // A' (16 bars): MODULATED UP A WHOLE STEP to E major. Full ensemble.
  // --------------------------------------------------------------------
  for (let pass = 0; pass < 2; pass++) {
    for (let b = 0; b < 8; b++) {
      const chord = A_PROG_HIGH[b]!;
      const tt = t + (pass * 8 + b) * bar;
      padChord(c, MENU_CH.STRINGS_LOW, chord, tt, bar, 95);
      padChord(c, MENU_CH.CHOIR, chord.slice(0, 3), tt, bar, 80);
      // Pumping contrabass
      for (let i = 0; i < 4; i++) c.note(MENU_CH.CONTRABASS, chord[0]! - 12, tt + i * beat, Math.round(beat * 0.85), 105);
      // Sixteenth-note string ostinato (more frantic)
      for (let i = 0; i < 16; i++) {
        const v = i % 4 === 0 ? 75 : i % 2 === 0 ? 60 : 45;
        const note = [chord[2]!, chord[3]!, chord[2]! + 7, chord[3]!][i % 4]!;
        c.note(MENU_CH.VIOLINS, note + 12, tt + Math.round(i * beat * 0.25), Math.round(beat * 0.22), v);
      }
      // Brass stabs every 2 beats
      c.chord(MENU_CH.BRASS, chord, tt, Math.round(beat * 0.5), 95);
      c.chord(MENU_CH.BRASS, chord, tt + beat * 2, Math.round(beat * 0.5), 90);
      // Timpani every bar on 1, plus pickup on bar 4 / 8
      c.note(MENU_CH.TIMPANI, chord[0]! - 12, tt, Math.round(beat * 0.6), 100);
      if (b === 3 || b === 7) {
        c.note(MENU_CH.TIMPANI, chord[0]! - 12, tt + beat * 3 + Math.round(beat * 0.5), Math.round(beat * 0.3), 95);
      }
      // Snare 2 + 4
      c.drum(DRUM.SNARE, tt + beat, 95);
      c.drum(DRUM.SNARE, tt + beat * 3, 95);
      // Hat 8ths with open accent
      for (let i = 0; i < 8; i++) {
        const isOpen = i === 6;
        c.drum(isOpen ? DRUM.HAT_OPEN : DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.5), isOpen ? 70 : i % 2 === 0 ? 55 : 40);
      }
    }
    // Triple-melody: flute (top) + violin (mid) + horn (low) + brass (lower) + piano accents
    const themeHigh = themeMain.map(([m, b]) => [m === null ? null : m + 2, b] as [number | null, number]);
    c.phrase(MENU_CH.FLUTE, t + pass * 8 * bar, themeHigh, 100);
    c.phrase(MENU_CH.VIOLINS, t + pass * 8 * bar, themeHigh.map(([m, b]) => [m === null ? null : m - 12, b] as [number | null, number]), 90);
    c.phrase(MENU_CH.HORN, t + pass * 8 * bar, themeHigh.map(([m, b]) => [m === null ? null : m - 24, b] as [number | null, number]), 95);
    c.phrase(MENU_CH.BRASS, t + pass * 8 * bar, themeHigh.map(([m, b]) => [m === null ? null : m - 12, b] as [number | null, number]), 75);
    if (pass === 0) c.drum(DRUM.CRASH, t, 105);
    if (pass === 1) {
      c.drum(DRUM.CRASH, t + 8 * bar, 100);
      c.phrase(MENU_CH.PIANO, t + 8 * bar, themeHigh, 75);
    }
  }
  t += 16 * bar;

  // --------------------------------------------------------------------
  // CODA (8 bars): triumphant tutti, plagal cadence, big final chord stabs
  // --------------------------------------------------------------------
  // Bars 1-4: I - IV - I - V (E - A - E - B) — repeated grand cadence
  const coda1 = [A_PROG_HIGH[0]!, A_PROG_HIGH[4]!.map((m) => m + 12), A_PROG_HIGH[0]!, A_PROG_HIGH[7]!];
  for (let b = 0; b < 4; b++) {
    const chord = coda1[b]!;
    const tt = t + b * bar;
    padChord(c, MENU_CH.STRINGS_LOW, chord, tt, bar, 100);
    padChord(c, MENU_CH.VIOLINS, chord.slice(2), tt, bar, 90);
    padChord(c, MENU_CH.CHOIR, chord.slice(0, 3), tt, bar, 90);
    c.note(MENU_CH.CONTRABASS, chord[0]! - 12, tt, bar, 105);
    c.chord(MENU_CH.BRASS, chord, tt, beat, 100);
    c.chord(MENU_CH.BRASS, chord, tt + beat * 2, beat, 95);
    c.note(MENU_CH.TIMPANI, chord[0]! - 12, tt, beat, 105);
    c.drum(DRUM.SNARE, tt + beat, 90);
    c.drum(DRUM.SNARE, tt + beat * 3, 90);
    c.drum(DRUM.CRASH, tt, 90);
    // Horn fanfare last bar
    if (b === 0 || b === 2) c.note(MENU_CH.HORN, chord[0]!, tt, bar, 100);
  }
  // Bars 5-7: final IV-I plagal lift, sustained big chord with timpani roll
  const coda2 = [A_PROG_HIGH[4]!, A_PROG_HIGH[0]!, A_PROG_HIGH[0]!];
  for (let b = 0; b < 3; b++) {
    const chord = coda2[b]!;
    const tt = t + (4 + b) * bar;
    padChord(c, MENU_CH.STRINGS_LOW, chord, tt, bar, 105);
    padChord(c, MENU_CH.VIOLINS, chord.slice(2).concat([chord[0]! + 24]), tt, bar, 100);
    padChord(c, MENU_CH.CHOIR, chord, tt, bar, 95);
    c.note(MENU_CH.CONTRABASS, chord[0]! - 12, tt, bar, 110);
    c.chord(MENU_CH.BRASS, chord.concat([chord[0]! + 12]), tt, bar, 105);
    c.chord(MENU_CH.HORN, chord, tt, bar, 90);
    c.note(MENU_CH.TIMPANI, chord[0]! - 12, tt, beat, 110);
  }
  // Final bar (8): grand pause + last big chord with cymbal CRASH
  // Timpani roll for half a bar, then everyone hits the final tonic chord
  for (let i = 0; i < 8; i++) c.note(MENU_CH.TIMPANI, 40, t + 7 * bar + Math.round(i * beat * 0.25), Math.round(beat * 0.22), 70 + i * 5);
  c.drum(DRUM.SNARE, t + 7 * bar, 80);
  for (let i = 0; i < 8; i++) c.drum(DRUM.SNARE, t + 7 * bar + Math.round(i * beat * 0.25), 60 + i * 6);
  // Final tutti chord — held for the rest of the bar
  const finalChord = [40, 52, 56, 64, 68, 71, 76];   // E major spread, low to high
  c.chord(MENU_CH.STRINGS_LOW, finalChord, t + 7 * bar + beat * 2, beat * 2, 110);
  c.chord(MENU_CH.VIOLINS, finalChord.slice(3), t + 7 * bar + beat * 2, beat * 2, 105);
  c.chord(MENU_CH.BRASS, finalChord, t + 7 * bar + beat * 2, beat * 2, 110);
  c.chord(MENU_CH.CHOIR, finalChord.slice(0, 5), t + 7 * bar + beat * 2, beat * 2, 100);
  c.chord(MENU_CH.HORN, [40, 52, 64], t + 7 * bar + beat * 2, beat * 2, 100);
  c.note(MENU_CH.CONTRABASS, 28, t + 7 * bar + beat * 2, beat * 2, 115);
  c.note(MENU_CH.TIMPANI, 40, t + 7 * bar + beat * 2, beat, 115);
  c.drum(DRUM.CRASH, t + 7 * bar + beat * 2, 115);

  return c.build();
}

// ===========================================================================
// 18. Skyline Daybreak — adventurous, building (C major, energetic)
// ===========================================================================
function composeSkylineDaybreak(): Uint8Array {
  const c = new Composer(110);
  c.setProgram(MENU_CH.PIANO, GM.PIANO).setChannel(MENU_CH.PIANO, { vol: 95, pan: 50, reverb: 80 });
  c.setProgram(MENU_CH.STRINGS_LOW, GM.STRINGS_2).setChannel(MENU_CH.STRINGS_LOW, { vol: 85, pan: 64, reverb: 100 });
  c.setProgram(MENU_CH.VIOLINS, GM.STRINGS_1).setChannel(MENU_CH.VIOLINS, { vol: 95, pan: 75, reverb: 100 });
  c.setProgram(MENU_CH.CONTRABASS, GM.CONTRABASS).setChannel(MENU_CH.CONTRABASS, { vol: 95, pan: 64, reverb: 65 });
  c.setProgram(MENU_CH.HORN, GM.FRENCH_HORN).setChannel(MENU_CH.HORN, { vol: 90, pan: 50, reverb: 85 });
  c.setProgram(MENU_CH.FLUTE, GM.FLUTE).setChannel(MENU_CH.FLUTE, { vol: 85, pan: 75, reverb: 90 });
  c.setProgram(MENU_CH.OBOE, GM.OBOE).setChannel(MENU_CH.OBOE, { vol: 80, pan: 40, reverb: 90 });
  c.setProgram(MENU_CH.BRASS, GM.BRASS_SECTION).setChannel(MENU_CH.BRASS, { vol: 95, pan: 60, reverb: 80 });
  c.setProgram(MENU_CH.CHOIR, GM.CHOIR_AAH).setChannel(MENU_CH.CHOIR, { vol: 65, pan: 64, reverb: 120 });
  c.setProgram(MENU_CH.HARP, GM.HARP).setChannel(MENU_CH.HARP, { vol: 75, pan: 35, reverb: 95 });
  c.setProgram(MENU_CH.TIMPANI, GM.TIMPANI).setChannel(MENU_CH.TIMPANI, { vol: 100, pan: 64, reverb: 80 });
  c.setChannel(MENU_CH.DRUMS, { vol: 90, reverb: 60 });

  // C-major adventurous progression: C - G - Am - F / C - G - F - G
  const A_PROG = [
    [48, 52, 55, 60],   // C
    [43, 47, 50, 55],   // G
    [45, 48, 52, 57],   // Am
    [41, 45, 48, 53],   // F
    [48, 52, 55, 60],   // C
    [43, 47, 50, 55],   // G
    [41, 45, 48, 53],   // F
    [43, 47, 50, 55],   // G
  ];
  // B section — Dm - F - C - G / Am - F - G - G7
  const B_PROG = [
    [50, 53, 57, 60],   // Dm
    [41, 45, 48, 53],   // F
    [48, 52, 55, 60],   // C
    [43, 47, 50, 55],   // G
    [45, 48, 52, 57],   // Am
    [41, 45, 48, 53],   // F
    [43, 47, 50, 55],   // G
    [43, 47, 50, 53],   // G7 (push to D modulation)
  ];
  // A' modulated UP a step into D major
  const A_PROG_HIGH = A_PROG.map((ch) => ch.map((m) => m + 2));

  // Adventurous melody — hopeful, climbing, with rhythmic snap
  const themeMain: Array<[number | null, number]> = [
    // C bar — punchy opening
    [72, 0.5], [76, 0.5], [79, 1], [76, 1], [72, 1],
    // G bar — answer
    [74, 0.5], [71, 0.5], [74, 1], [79, 2],
    // Am bar — rise
    [72, 0.5], [76, 0.5], [81, 1], [76, 1], [72, 1],
    // F bar — descend, settle
    [77, 0.5], [74, 0.5], [72, 1], [69, 2],
    // C bar — repeat motif up
    [72, 0.5], [76, 0.5], [83, 1], [79, 1], [76, 1],
    // G bar — climb
    [79, 0.5], [83, 0.5], [86, 1], [83, 2],
    // F bar — high peak (was A B D B A; B is the augmented 4th of F → C is the 5th)
    [81, 0.5], [84, 0.5], [86, 1], [84, 1], [81, 1],
    // G bar — turnaround
    [79, 1], [76, 1], [74, 2],
  ];

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // --------------------------------------------------------------------
  // INTRO (4 bars): piano arp + brass call → snare crescendo
  // --------------------------------------------------------------------
  // Bar 1: piano arpeggio sweep up
  const introArp = [60, 64, 67, 72, 76, 79, 84, 88];
  for (let i = 0; i < introArp.length; i++) {
    c.note(MENU_CH.PIANO, introArp[i]!, t + Math.round(i * beat * 0.5), Math.round(beat * 0.45), 70 + i * 4);
  }
  c.drum(DRUM.CRASH, t, 90);
  // Bar 2: brass fanfare answer
  c.note(MENU_CH.BRASS, 67, t + bar, beat, 90);
  c.note(MENU_CH.BRASS, 72, t + bar + beat, beat, 95);
  c.note(MENU_CH.BRASS, 76, t + bar + beat * 2, beat * 2, 100);
  c.note(MENU_CH.HORN, 60, t + bar, bar, 85);
  c.note(MENU_CH.CONTRABASS, 36, t + bar, bar, 90);
  // Bar 3: ostinato preview + timpani build
  for (let i = 0; i < 8; i++) {
    c.note(MENU_CH.VIOLINS, [60, 64, 67, 64][i % 4]! + 12, t + 2 * bar + Math.round(i * beat * 0.5), Math.round(beat * 0.42), 60 + i * 4);
  }
  for (let i = 0; i < 4; i++) c.note(MENU_CH.TIMPANI, 36, t + 2 * bar + i * beat, Math.round(beat * 0.7), 70 + i * 8);
  c.note(MENU_CH.CONTRABASS, 36, t + 2 * bar, bar, 90);
  // Bar 4: snare crescendo + brass swell into A
  for (let i = 0; i < 16; i++) c.drum(DRUM.SNARE, t + 3 * bar + Math.round(i * beat * 0.25), 50 + i * 4);
  c.chord(MENU_CH.BRASS, [48, 52, 55, 60, 64], t + 3 * bar + beat * 3, beat, 105);
  c.note(MENU_CH.TIMPANI, 36, t + 3 * bar + beat * 3, beat, 105);
  c.drum(DRUM.CRASH, t + 3 * bar + beat * 3, 95);
  c.note(MENU_CH.CONTRABASS, 36, t + 3 * bar, bar, 90);
  t += 4 * bar;

  // --------------------------------------------------------------------
  // A (16 bars = two passes): full energetic ensemble
  // --------------------------------------------------------------------
  for (let pass = 0; pass < 2; pass++) {
    for (let b = 0; b < 8; b++) {
      const chord = A_PROG[b]!;
      const tt = t + (pass * 8 + b) * bar;
      // Pad
      padChord(c, MENU_CH.STRINGS_LOW, chord, tt, bar, 75);
      // Driving bass — root + fifth alternating on 8ths (boom-chick energy)
      for (let i = 0; i < 8; i++) {
        const note = i % 2 === 0 ? chord[0]! - 12 : chord[1]! - 12;
        c.note(MENU_CH.CONTRABASS, note, tt + Math.round(i * beat * 0.5), Math.round(beat * 0.45), i % 2 === 0 ? 100 : 80);
      }
      // Driving 8th-note string ostinato
      for (let i = 0; i < 8; i++) {
        const v = i % 2 === 0 ? 70 : 55;
        const note = i % 2 === 0 ? chord[2]! : chord[3]!;
        c.note(MENU_CH.VIOLINS, note + 12, tt + Math.round(i * beat * 0.5), Math.round(beat * 0.42), v);
      }
      // Piano stabs on beat 1 + 3
      c.chord(MENU_CH.PIANO, chord, tt, Math.round(beat * 0.4), 75);
      c.chord(MENU_CH.PIANO, chord, tt + beat * 2, Math.round(beat * 0.4), 70);
      // Brass on bar 1 of each phrase (every 4 bars)
      if (b % 4 === 0) c.chord(MENU_CH.BRASS, chord, tt, Math.round(beat * 0.5), 90);
      // Timpani on beat 1 of every other bar
      if (b % 2 === 0) c.note(MENU_CH.TIMPANI, chord[0]! - 12, tt, Math.round(beat * 0.6), 90);
      // Drums — kick on 1 + 3, snare on 2 + 4
      c.drum(DRUM.KICK, tt, 95);
      c.drum(DRUM.KICK, tt + beat * 2, 90);
      c.drum(DRUM.SNARE, tt + beat, 85);
      c.drum(DRUM.SNARE, tt + beat * 3, 85);
      // Hat 8ths
      for (let i = 0; i < 8; i++) c.drum(DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.5), i % 2 === 0 ? 50 : 40);
    }
    // Theme — flute + violin (oct lower) on first pass; add horn + brass on second
    c.phrase(MENU_CH.FLUTE, t + pass * 8 * bar, themeMain, 95);
    c.phrase(MENU_CH.VIOLINS, t + pass * 8 * bar, themeMain.map(([m, b]) => [m === null ? null : m - 12, b] as [number | null, number]), 80);
    if (pass === 1) {
      c.phrase(MENU_CH.HORN, t + 8 * bar, themeMain.map(([m, b]) => [m === null ? null : m - 12, b] as [number | null, number]), 90);
      c.drum(DRUM.CRASH, t + 8 * bar, 90);
    }
  }
  t += 16 * bar;

  // --------------------------------------------------------------------
  // B (8 bars): bridge — half-time, oboe + horn dialogue, building tension
  // --------------------------------------------------------------------
  for (let b = 0; b < 8; b++) {
    const chord = B_PROG[b]!;
    const tt = t + b * bar;
    padChord(c, MENU_CH.STRINGS_LOW, chord, tt, bar, 80);
    // Half-time bass
    c.note(MENU_CH.CONTRABASS, chord[0]! - 12, tt, beat * 2, 95);
    c.note(MENU_CH.CONTRABASS, chord[1]! - 12, tt + beat * 2, beat * 2, 90);
    // Half-time drums
    c.drum(DRUM.KICK, tt, 95);
    c.drum(DRUM.SNARE, tt + beat * 2, 90);
    for (let i = 0; i < 4; i++) c.drum(DRUM.HAT_CLOSED, tt + i * beat, 40);
    // Quiet pad below (let woodwinds breathe)
    if (b >= 4) padChord(c, MENU_CH.CHOIR, chord.slice(0, 3), tt, bar, 55 + (b - 4) * 8);
    // Timpani on bar starts
    if (b % 2 === 0) c.note(MENU_CH.TIMPANI, chord[0]! - 12, tt, Math.round(beat * 0.5), 80);
  }
  // Oboe call + horn answer — climbing through the bridge
  const oboeCall: Array<[number | null, number]> = [
    [74, 1], [77, 1], [81, 2],         // Dm
    [77, 1], [74, 1], [69, 2],         // F
    [72, 1], [76, 1], [79, 2],         // C
    [74, 1], [79, 1], [83, 2],         // G — push higher
    [81, 1], [84, 1], [81, 2],         // Am — peak
    [86, 0.5], [84, 0.5], [81, 1], [77, 2], // F
    [83, 0.5], [86, 0.5], [83, 1], [79, 2], // G
    [77, 0.5], [81, 0.5], [83, 1], [86, 2], // G7 leading to D — F A B D (was F# which clashed with G7's F)
  ];
  c.phrase(MENU_CH.OBOE, t, oboeCall, 95);
  // Flute echoes a diatonic third above (C-major), half a beat behind. A
  // fixed +4 produces F# over Dm and C# over Am — both clash. The diatonic
  // walker stays in key.
  c.phrase(
    MENU_CH.FLUTE,
    t + Math.round(beat * 0.5),
    oboeCall.slice(0, 14).map(([m, b]) => [m === null ? null : thirdAbove(m, SCALE_C_MAJOR), b] as [number | null, number]),
    75,
  );
  // Crescendo into A' — timpani roll + snare buzz over the last bar
  for (let i = 0; i < 8; i++) {
    c.note(MENU_CH.TIMPANI, 36, t + 7 * bar + Math.round(i * beat * 0.5), Math.round(beat * 0.4), 70 + i * 5);
    c.drum(DRUM.SNARE, t + 7 * bar + Math.round(i * beat * 0.5) + Math.round(beat * 0.25), 60 + i * 6);
  }
  c.drum(DRUM.CRASH, t + 8 * bar, 110);
  t += 8 * bar;

  // --------------------------------------------------------------------
  // A' (12 bars): MODULATED UP a whole step to D major. Climax.
  // --------------------------------------------------------------------
  for (let b = 0; b < 12; b++) {
    const chord = A_PROG_HIGH[b % 8]!;
    const tt = t + b * bar;
    padChord(c, MENU_CH.STRINGS_LOW, chord, tt, bar, 95);
    padChord(c, MENU_CH.CHOIR, chord.slice(0, 3), tt, bar, 80);
    // Pumping bass
    for (let i = 0; i < 8; i++) {
      const note = i % 2 === 0 ? chord[0]! - 12 : chord[1]! - 12;
      c.note(MENU_CH.CONTRABASS, note, tt + Math.round(i * beat * 0.5), Math.round(beat * 0.45), i % 2 === 0 ? 105 : 85);
    }
    // 16th-note string ostinato
    for (let i = 0; i < 16; i++) {
      const v = i % 4 === 0 ? 75 : i % 2 === 0 ? 60 : 45;
      const note = [chord[2]!, chord[3]!, chord[2]! + 7, chord[3]!][i % 4]!;
      c.note(MENU_CH.VIOLINS, note + 12, tt + Math.round(i * beat * 0.25), Math.round(beat * 0.22), v);
    }
    // Brass stabs every 2 beats
    c.chord(MENU_CH.BRASS, chord, tt, Math.round(beat * 0.5), 100);
    c.chord(MENU_CH.BRASS, chord, tt + beat * 2, Math.round(beat * 0.5), 95);
    // Piano stabs
    c.chord(MENU_CH.PIANO, chord, tt, Math.round(beat * 0.4), 80);
    c.chord(MENU_CH.PIANO, chord, tt + beat * 2, Math.round(beat * 0.4), 75);
    // Timpani every bar
    c.note(MENU_CH.TIMPANI, chord[0]! - 12, tt, Math.round(beat * 0.6), 100);
    // Drums — full kit
    c.drum(DRUM.KICK, tt, 105);
    c.drum(DRUM.KICK, tt + beat * 2, 100);
    c.drum(DRUM.SNARE, tt + beat, 100);
    c.drum(DRUM.SNARE, tt + beat * 3, 100);
    for (let i = 0; i < 8; i++) {
      const isOpen = i === 6;
      c.drum(isOpen ? DRUM.HAT_OPEN : DRUM.HAT_CLOSED, tt + Math.round(i * beat * 0.5), isOpen ? 75 : i % 2 === 0 ? 55 : 45);
    }
  }
  // Triple-melody throughout — flute + violin + horn + piano
  const themeHigh = themeMain.map(([m, b]) => [m === null ? null : m + 2, b] as [number | null, number]);
  c.phrase(MENU_CH.FLUTE, t, themeHigh, 105);
  c.phrase(MENU_CH.VIOLINS, t, themeHigh.map(([m, b]) => [m === null ? null : m - 12, b] as [number | null, number]), 95);
  c.phrase(MENU_CH.HORN, t, themeHigh.map(([m, b]) => [m === null ? null : m - 12, b] as [number | null, number]), 100);
  c.phrase(MENU_CH.BRASS, t, themeHigh.map(([m, b]) => [m === null ? null : m - 12, b] as [number | null, number]), 80);
  c.phrase(MENU_CH.PIANO, t, themeHigh, 80);
  // Second half: melody octave-up flute layer for sparkle
  c.phrase(MENU_CH.FLUTE, t + 8 * bar, themeHigh.slice(0, 16).map(([m, b]) => [m === null ? null : m + 12, b] as [number | null, number]), 80);
  c.drum(DRUM.CRASH, t, 100);
  c.drum(DRUM.CRASH, t + 8 * bar, 100);
  t += 12 * bar;

  // --------------------------------------------------------------------
  // CODA (8 bars): final triumphant cadence in D major
  // --------------------------------------------------------------------
  // Bars 1-4: I - IV - I - V (D - G - D - A)
  const codaProg = [A_PROG_HIGH[0]!, A_PROG_HIGH[6]!.map((m) => m + 12), A_PROG_HIGH[0]!, A_PROG_HIGH[7]!];
  for (let b = 0; b < 4; b++) {
    const chord = codaProg[b]!;
    const tt = t + b * bar;
    padChord(c, MENU_CH.STRINGS_LOW, chord, tt, bar, 105);
    padChord(c, MENU_CH.VIOLINS, chord.slice(2), tt, bar, 95);
    padChord(c, MENU_CH.CHOIR, chord.slice(0, 3), tt, bar, 95);
    c.note(MENU_CH.CONTRABASS, chord[0]! - 12, tt, bar, 110);
    c.chord(MENU_CH.BRASS, chord, tt, beat, 105);
    c.chord(MENU_CH.BRASS, chord, tt + beat * 2, beat, 100);
    c.note(MENU_CH.TIMPANI, chord[0]! - 12, tt, beat, 105);
    c.drum(DRUM.SNARE, tt + beat, 95);
    c.drum(DRUM.SNARE, tt + beat * 3, 95);
    c.drum(DRUM.CRASH, tt, 95);
    if (b === 0 || b === 2) c.note(MENU_CH.HORN, chord[0]!, tt, bar, 100);
  }
  // Bars 5-7: plagal lift (IV - I - I held)
  const coda2 = [A_PROG_HIGH[6]!.map((m) => m + 12), A_PROG_HIGH[0]!, A_PROG_HIGH[0]!];
  for (let b = 0; b < 3; b++) {
    const chord = coda2[b]!;
    const tt = t + (4 + b) * bar;
    padChord(c, MENU_CH.STRINGS_LOW, chord, tt, bar, 110);
    padChord(c, MENU_CH.VIOLINS, chord.slice(2).concat([chord[0]! + 24]), tt, bar, 100);
    padChord(c, MENU_CH.CHOIR, chord, tt, bar, 100);
    c.note(MENU_CH.CONTRABASS, chord[0]! - 12, tt, bar, 110);
    c.chord(MENU_CH.BRASS, chord.concat([chord[0]! + 12]), tt, bar, 105);
    c.chord(MENU_CH.HORN, chord, tt, bar, 95);
    c.note(MENU_CH.TIMPANI, chord[0]! - 12, tt, beat, 110);
  }
  // Final bar (8): timpani roll + grand cymbal-and-tutti hit
  for (let i = 0; i < 8; i++) c.note(MENU_CH.TIMPANI, 38, t + 7 * bar + Math.round(i * beat * 0.25), Math.round(beat * 0.22), 70 + i * 5);
  for (let i = 0; i < 8; i++) c.drum(DRUM.SNARE, t + 7 * bar + Math.round(i * beat * 0.25), 60 + i * 6);
  // Final D-major tutti chord — held for the last half-bar
  const finalChord = [38, 50, 54, 62, 66, 69, 74];
  c.chord(MENU_CH.STRINGS_LOW, finalChord, t + 7 * bar + beat * 2, beat * 2, 115);
  c.chord(MENU_CH.VIOLINS, finalChord.slice(3), t + 7 * bar + beat * 2, beat * 2, 110);
  c.chord(MENU_CH.BRASS, finalChord, t + 7 * bar + beat * 2, beat * 2, 115);
  c.chord(MENU_CH.CHOIR, finalChord.slice(0, 5), t + 7 * bar + beat * 2, beat * 2, 105);
  c.chord(MENU_CH.HORN, [38, 50, 62], t + 7 * bar + beat * 2, beat * 2, 100);
  c.note(MENU_CH.CONTRABASS, 26, t + 7 * bar + beat * 2, beat * 2, 115);
  c.note(MENU_CH.TIMPANI, 38, t + 7 * bar + beat * 2, beat, 115);
  c.drum(DRUM.CRASH, t + 7 * bar + beat * 2, 115);

  return c.build();
}


// ===========================================================================
// Phase 3.4 additions — twelve more in-game tracks for variety.
//
// Each follows the same intro/A/B/A'/outro skeleton (~40-48 bars total) so the
// shuffle bag can reach for any of them without a sudden energy cliff. They
// span new colour points the prior set was thin on: bohemian acoustic, eco
// ambient, weekend bossa, chiptune playfulness, gallery hush, dark synthwave,
// festival celebration.
// ===========================================================================

// ---------------------------------------------------------------------------
// 24. Atelier Hours — bohemian acoustic (A minor, 96 BPM)
// ---------------------------------------------------------------------------
function composeAtelierHours(): Uint8Array {
  const c = new Composer(96);
  c.setProgram(CH.GUITAR, GM.NYLON_GUITAR).setChannel(CH.GUITAR, { vol: 92, pan: 56, reverb: 75 });
  c.setProgram(CH.LEAD, GM.FLUTE).setChannel(CH.LEAD, { vol: 78, pan: 72, reverb: 95 });
  c.setProgram(CH.BASS, GM.ACOUSTIC_BASS).setChannel(CH.BASS, { vol: 85, pan: 64, reverb: 35 });
  c.setProgram(CH.STRINGS, GM.STRINGS_2).setChannel(CH.STRINGS, { vol: 55, pan: 64, reverb: 95 });
  c.setProgram(CH.RHODES, GM.RHODES).setChannel(CH.RHODES, { vol: 60, pan: 50, reverb: 80 });
  c.setChannel(CH.DRUMS, { vol: 60, reverb: 60 });

  // Am — F — C — G
  const A = [[57, 60, 64, 67], [53, 57, 60, 65], [60, 64, 67, 72], [55, 59, 62, 67]];
  // Em — Am — Dm — G (relative-mode bridge)
  const B = [[52, 55, 59, 62], [57, 60, 64, 67], [50, 53, 57, 62], [55, 59, 62, 67]];

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // Intro — nylon arpeggios, strings swell
  for (let b = 0; b < 4; b++) {
    const ch = A[b]!;
    c.arp(CH.GUITAR, [ch[0]!, ch[1]!, ch[2]!, ch[3]!, ch[2]!, ch[1]!], t + b * bar, bar, 58);
    padChord(c, CH.STRINGS, ch, t + b * bar, bar, 32 + b * 6);
  }
  t += 4 * bar;

  // A — flute melody over guitar comp
  compBeats13(c, CH.GUITAR, t, A, 16, 64);
  bassRoot(c, CH.BASS, t, A, 16, -12, 80);
  sustainChords(c, CH.STRINGS, t, A, 16, 45);
  brushedJazzKit(c, t, 16, { kick: 35, snare: 30, ride: 38 });
  const fluteAH: Array<[number | null, number]> = [
    [76, 1.5], [72, 0.5], [69, 1], [72, 1],
    [69, 1], [72, 1], [76, 2],
    [72, 1.5], [76, 0.5], [79, 1], [76, 1],
    [74, 1], [72, 1], [69, 2],
  ];
  c.phrase(CH.LEAD, t, fluteAH, 75);
  c.phrase(CH.LEAD, t + 8 * bar, fluteAH, 70);
  t += 16 * bar;

  // B — rhodes carries the harmony, flute rests
  compBeats13(c, CH.RHODES, t, B, 8, 60);
  bassRoot(c, CH.BASS, t, B, 8, -12, 75);
  sustainChords(c, CH.STRINGS, t, B, 8, 50);
  brushedJazzKit(c, t, 8, { kick: 35, snare: 30, ride: 35 });
  for (let b = 0; b < 8; b += 2) {
    const ch = B[b % B.length]!;
    c.arp(CH.GUITAR, [ch[1]!, ch[2]!, ch[3]!], t + b * bar + beat * 2, beat * 2, 55);
  }
  t += 8 * bar;

  // A' — full band
  compBeats13(c, CH.GUITAR, t, A, 16, 70);
  bassRoot(c, CH.BASS, t, A, 16, -12, 85);
  sustainChords(c, CH.STRINGS, t, A, 16, 55);
  brushedJazzKit(c, t, 16, { kick: 42, snare: 36, ride: 42 });
  c.phrase(CH.LEAD, t, fluteAH, 80);
  c.phrase(CH.LEAD, t + 8 * bar, fluteAH, 75);
  t += 16 * bar;

  // Outro — taper
  for (let b = 0; b < 4; b++) {
    const ch = A[b]!;
    const tt = t + b * bar;
    c.arp(CH.GUITAR, [ch[0]!, ch[1]!, ch[2]!, ch[3]!], tt, bar, 70 - b * 14);
    padChord(c, CH.STRINGS, ch, tt, bar, 50 - b * 8);
    c.note(CH.BASS, ch[0]! - 12, tt, bar, 75 - b * 12);
  }
  return c.build();
}

// ---------------------------------------------------------------------------
// 25. Skybar Reverie — luxe lounge sax (G major, 88 BPM)
// ---------------------------------------------------------------------------
function composeSkybarReverie(): Uint8Array {
  const c = new Composer(88);
  c.setProgram(CH.LEAD, GM.ALTO_SAX).setChannel(CH.LEAD, { vol: 88, pan: 60, reverb: 90 });
  c.setProgram(CH.RHODES, GM.RHODES).setChannel(CH.RHODES, { vol: 80, pan: 70, reverb: 75 });
  c.setProgram(CH.BASS, GM.FRETLESS_BASS).setChannel(CH.BASS, { vol: 88, pan: 64, reverb: 40 });
  c.setProgram(CH.STRINGS, GM.STRINGS_2).setChannel(CH.STRINGS, { vol: 55, pan: 64, reverb: 100 });
  c.setProgram(CH.GUITAR, GM.JAZZ_GUITAR).setChannel(CH.GUITAR, { vol: 60, pan: 45, reverb: 70 });
  c.setChannel(CH.DRUMS, { vol: 60, reverb: 50 });

  // II-V-I cycle in G major
  const A = [[57, 60, 64, 67], [50, 54, 57, 60], [55, 59, 62, 66], [60, 64, 67, 71]];
  // Bm7 — E7 — Am7 — D7
  const B = [[59, 62, 66, 69], [52, 56, 59, 62], [57, 60, 64, 67], [50, 54, 57, 60]];

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // Intro — rhodes solo + sax pickup
  compBeats13(c, CH.RHODES, t, A, 4, 55);
  sustainChords(c, CH.STRINGS, t, A, 4, 35);
  c.note(CH.BASS, A[0]![0]! - 12, t, c.bars(4), 60);
  c.note(CH.LEAD, 71, t + 3 * bar + beat * 2, beat * 2, 70);
  t += 4 * bar;

  const saxTheme: Array<[number | null, number]> = [
    [76, 1], [74, 1], [72, 1], [69, 1],
    [74, 1], [72, 1.5], [69, 0.5], [66, 1],
    [71, 1], [74, 1], [76, 1.5], [74, 0.5],
    [72, 2], [76, 1], [72, 1],
  ];

  // A — sax theme
  compBeats13(c, CH.RHODES, t, A, 16, 65);
  sustainChords(c, CH.STRINGS, t, A, 16, 45);
  bassRoot(c, CH.BASS, t, A, 16, -12, 80);
  brushedJazzKit(c, t, 16, { kick: 40, snare: 35, ride: 45 });
  c.phrase(CH.LEAD, t, saxTheme, 78);
  c.phrase(CH.LEAD, t + 8 * bar, saxTheme, 75);
  t += 16 * bar;

  // B — bridge with guitar fills
  compBeats13(c, CH.RHODES, t, B, 8, 60);
  sustainChords(c, CH.STRINGS, t, B, 8, 50);
  bassRoot(c, CH.BASS, t, B, 8, -12, 75);
  brushedJazzKit(c, t, 8, { kick: 40, snare: 35, ride: 40 });
  for (let b = 0; b < 8; b++) {
    const ch = B[b % B.length]!;
    c.arp(CH.GUITAR, [ch[0]! + 12, ch[1]! + 12, ch[2]! + 12], t + b * bar + beat * 2, beat * 2, 55);
  }
  t += 8 * bar;

  // A' — full energy
  compBeats13(c, CH.RHODES, t, A, 16, 70);
  sustainChords(c, CH.STRINGS, t, A, 16, 55);
  bassRoot(c, CH.BASS, t, A, 16, -12, 85);
  brushedJazzKit(c, t, 16, { kick: 50, snare: 45, ride: 50 });
  c.phrase(CH.LEAD, t, saxTheme, 85);
  c.phrase(CH.LEAD, t + 8 * bar, saxTheme, 82);
  t += 16 * bar;

  // Outro — sax holds
  for (let b = 0; b < 4; b++) {
    const ch = A[b]!;
    const tt = t + b * bar;
    compBeats13(c, CH.RHODES, tt, [ch], 1, 60 - b * 10);
    sustainChords(c, CH.STRINGS, tt, [ch], 1, 50 - b * 8);
    c.note(CH.BASS, ch[0]! - 12, tt, bar, 75 - b * 12);
  }
  c.note(CH.LEAD, 67, t, c.bars(4), 78);
  return c.build();
}

// ---------------------------------------------------------------------------
// 26. Solar Hum — eco ambient (F major, 72 BPM, drumless)
// ---------------------------------------------------------------------------
function composeSolarHum(): Uint8Array {
  const c = new Composer(72);
  c.setProgram(CH.PAD, GM.HALO_PAD).setChannel(CH.PAD, { vol: 90, pan: 64, reverb: 120 });
  c.setProgram(CH.STRINGS, GM.WARM_PAD).setChannel(CH.STRINGS, { vol: 70, pan: 64, reverb: 110 });
  c.setProgram(CH.BELL, GM.GLOCKENSPIEL).setChannel(CH.BELL, { vol: 60, pan: 75, reverb: 120 });
  c.setProgram(CH.PIANO, GM.HARP).setChannel(CH.PIANO, { vol: 75, pan: 50, reverb: 100 });
  c.setProgram(CH.LEAD, GM.PAN_FLUTE).setChannel(CH.LEAD, { vol: 70, pan: 64, reverb: 110 });
  c.setProgram(CH.BASS, GM.CONTRABASS).setChannel(CH.BASS, { vol: 60, pan: 64, reverb: 70 });

  // F — C/E — Dm7 — Bb
  const A = [[53, 57, 60, 65], [52, 55, 60, 64], [50, 53, 57, 60], [46, 50, 53, 58]];
  // Am7 — Dm7 — Gm7 — C7
  const B = [[45, 48, 52, 55], [50, 53, 57, 60], [43, 46, 50, 53], [48, 52, 55, 58]];

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // Intro — pads breathe in
  for (let b = 0; b < 4; b++) {
    const ch = A[b]!;
    padChord(c, CH.PAD, ch, t + b * bar, bar, 30 + b * 8);
    padChord(c, CH.STRINGS, ch, t + b * bar, bar, 25 + b * 7);
  }
  c.note(CH.BASS, A[0]![0]! - 12, t, c.bars(4), 50);
  t += 4 * bar;

  // A — harp arpeggios, sparse pan flute
  sustainChords(c, CH.PAD, t, A, 16, 70);
  sustainChords(c, CH.STRINGS, t, A, 16, 60);
  bassRoot(c, CH.BASS, t, A, 16, -12, 60);
  for (let b = 0; b < 16; b++) {
    const ch = A[b % A.length]!;
    const tt = t + b * bar;
    c.arp(CH.PIANO, [ch[0]!, ch[1]!, ch[2]!, ch[3]!, ch[2]! + 12, ch[1]! + 12], tt, bar, 58);
    if (b % 4 === 0) c.note(CH.BELL, ch[3]! + 12, tt, beat * 4, 60);
  }
  c.note(CH.LEAD, 72, t + 4 * bar, beat * 3, 60);
  c.note(CH.LEAD, 76, t + 6 * bar + beat, beat * 3, 65);
  c.note(CH.LEAD, 74, t + 12 * bar, beat * 3, 60);
  t += 16 * bar;

  // B — descend into minor relative
  sustainChords(c, CH.PAD, t, B, 8, 75);
  sustainChords(c, CH.STRINGS, t, B, 8, 65);
  bassRoot(c, CH.BASS, t, B, 8, -12, 65);
  for (let b = 0; b < 8; b++) {
    const ch = B[b % B.length]!;
    const tt = t + b * bar;
    c.arp(CH.PIANO, [ch[0]! + 12, ch[1]! + 12, ch[2]!, ch[3]!], tt, bar, 55);
    if (b === 4) c.note(CH.BELL, 79, tt, beat * 4, 58);
  }
  t += 8 * bar;

  // A' — pan flute carries melody
  sustainChords(c, CH.PAD, t, A, 16, 75);
  sustainChords(c, CH.STRINGS, t, A, 16, 65);
  bassRoot(c, CH.BASS, t, A, 16, -12, 65);
  const fluteSH: Array<[number | null, number]> = [
    [77, 2], [76, 1], [72, 1],
    [76, 2], [72, 1], [69, 1],
    [74, 2], [72, 1], [69, 1],
    [70, 2], [69, 2],
  ];
  c.phrase(CH.LEAD, t + 4 * bar, fluteSH, 70);
  c.phrase(CH.LEAD, t + 12 * bar, fluteSH, 65);
  for (let b = 0; b < 16; b++) {
    const ch = A[b % A.length]!;
    const tt = t + b * bar;
    c.arp(CH.PIANO, [ch[0]!, ch[1]!, ch[2]!, ch[3]!], tt, bar, 50);
    if (b % 4 === 0) c.note(CH.BELL, ch[2]! + 12, tt, beat * 4, 55);
  }
  t += 16 * bar;

  // Outro — wash out
  for (let b = 0; b < 4; b++) {
    const ch = A[b]!;
    const tt = t + b * bar;
    padChord(c, CH.PAD, ch, tt, bar, 70 - b * 12);
    padChord(c, CH.STRINGS, ch, tt, bar, 60 - b * 12);
    c.note(CH.BASS, ch[0]! - 12, tt, bar, 60 - b * 10);
  }
  c.note(CH.BELL, 77, t, c.bars(4), 55);
  return c.build();
}

// ---------------------------------------------------------------------------
// 27. Midtown Shuffle — weekend bossa (G minor, 102 BPM)
// ---------------------------------------------------------------------------
function composeMidtownShuffle(): Uint8Array {
  const c = new Composer(102);
  const r = rng(0x517a);
  c.setProgram(CH.GUITAR, GM.JAZZ_GUITAR).setChannel(CH.GUITAR, { vol: 88, pan: 50, reverb: 70 });
  c.setProgram(CH.LEAD, GM.FLUTE).setChannel(CH.LEAD, { vol: 80, pan: 70, reverb: 90 });
  c.setProgram(CH.BASS, GM.ACOUSTIC_BASS).setChannel(CH.BASS, { vol: 90, pan: 64, reverb: 35 });
  c.setProgram(CH.STRINGS, GM.STRINGS_2).setChannel(CH.STRINGS, { vol: 50, pan: 64, reverb: 90 });
  c.setProgram(CH.RHODES, GM.RHODES).setChannel(CH.RHODES, { vol: 60, pan: 55, reverb: 75 });
  c.setChannel(CH.DRUMS, { vol: 65, reverb: 50 });

  // Gm7 — Cm7 — D7 — Gm7
  const A = [[55, 58, 62, 65], [48, 51, 55, 58], [50, 54, 57, 60], [55, 58, 62, 65]];
  // Eb7 — Am7b5 — D7 — Gm7
  const B = [[51, 55, 58, 61], [45, 48, 51, 55], [50, 54, 57, 60], [55, 58, 62, 65]];

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // Intro — guitar comp + bossa kit fade-in
  compBeats13(c, CH.GUITAR, t, A, 4, 55);
  walkingBass(c, CH.BASS, t, 43, 4, r, 65); // G2 root
  bossaKit(c, t, 4, { kick: 40, snare: 30, hat: 30 });
  t += 4 * bar;

  const fluteMS: Array<[number | null, number]> = [
    [70, 1], [67, 1], [65, 1], [63, 1],
    [60, 1.5], [62, 0.5], [63, 1], [60, 1],
    [62, 1], [65, 1], [67, 1.5], [70, 0.5],
    [67, 2], [62, 1], [58, 1],
  ];

  // A — bossa, flute theme
  compBeats13(c, CH.GUITAR, t, A, 16, 65);
  walkingBass(c, CH.BASS, t, 43, 16, r, 75);
  sustainChords(c, CH.STRINGS, t, A, 16, 40);
  bossaKit(c, t, 16, { kick: 55, snare: 45, hat: 45 });
  c.phrase(CH.LEAD, t, fluteMS, 75);
  c.phrase(CH.LEAD, t + 8 * bar, fluteMS, 72);
  t += 16 * bar;

  // B — bridge, rhodes carries
  compBeats13(c, CH.RHODES, t, B, 8, 65);
  walkingBass(c, CH.BASS, t, 39, 8, r, 70);
  sustainChords(c, CH.STRINGS, t, B, 8, 45);
  bossaKit(c, t, 8, { kick: 55, snare: 45, hat: 45 });
  for (let b = 0; b < 8; b++) {
    const ch = B[b % B.length]!;
    c.note(CH.GUITAR, ch[2]! + 12, t + b * bar + beat * 2, beat * 2, 60);
  }
  t += 8 * bar;

  // A' — guitar improv
  compBeats13(c, CH.GUITAR, t, A, 16, 72);
  walkingBass(c, CH.BASS, t, 43, 16, r, 80);
  sustainChords(c, CH.STRINGS, t, A, 16, 50);
  bossaKit(c, t, 16, { kick: 60, snare: 50, hat: 50 });
  c.phrase(CH.LEAD, t, fluteMS, 82);
  c.phrase(CH.LEAD, t + 8 * bar, fluteMS, 78);
  t += 16 * bar;

  // Outro — fade
  for (let b = 0; b < 4; b++) {
    const ch = A[b]!;
    const tt = t + b * bar;
    compBeats13(c, CH.GUITAR, tt, [ch], 1, 65 - b * 13);
    sustainChords(c, CH.STRINGS, tt, [ch], 1, 45 - b * 9);
    c.note(CH.BASS, ch[0]! - 12, tt, bar, 75 - b * 14);
  }
  return c.build();
}

// ---------------------------------------------------------------------------
// 28. Pixel Lobby — playful chiptune-flavored daytime (C major, 116 BPM)
// ---------------------------------------------------------------------------
function composePixelLobby(): Uint8Array {
  const c = new Composer(116);
  c.setProgram(CH.LEAD, GM.SQUARE_LEAD).setChannel(CH.LEAD, { vol: 78, pan: 60, reverb: 50 });
  c.setProgram(CH.EXTRA, GM.SAW_LEAD).setChannel(CH.EXTRA, { vol: 65, pan: 70, reverb: 50 });
  c.setProgram(CH.BASS, GM.SYNTH_BASS_1).setChannel(CH.BASS, { vol: 88, pan: 64, reverb: 25 });
  c.setProgram(CH.PIANO, GM.MARIMBA).setChannel(CH.PIANO, { vol: 70, pan: 45, reverb: 60 });
  c.setProgram(CH.BELL, GM.GLOCKENSPIEL).setChannel(CH.BELL, { vol: 65, pan: 75, reverb: 80 });
  c.setProgram(CH.PAD, GM.POLYSYNTH_PAD).setChannel(CH.PAD, { vol: 50, pan: 64, reverb: 70 });
  c.setChannel(CH.DRUMS, { vol: 78, reverb: 35 });

  // C — Am — F — G
  const A = [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]];
  // Dm — G — C — Am
  const B = [[50, 53, 57], [55, 59, 62], [60, 64, 67], [57, 60, 64]];

  const bar = c.bars(1);
  const beat = c.beats(1);
  const eighth = c.beats(0.5);
  let t = 0;

  // Intro — marimba arp + bass tease
  for (let b = 0; b < 4; b++) {
    const ch = A[b]!;
    c.arp(CH.PIANO, [ch[0]!, ch[1]!, ch[2]!, ch[1]!], t + b * bar, bar, 60);
    padChord(c, CH.PAD, ch, t + b * bar, bar, 35);
    if (b >= 2) c.note(CH.BASS, ch[0]! - 24, t + b * bar, bar, 75);
  }
  t += 4 * bar;

  const squareMel: Array<[number | null, number]> = [
    [72, 0.5], [76, 0.5], [79, 0.5], [76, 0.5], [72, 1], [74, 1],
    [76, 0.5], [79, 0.5], [81, 0.5], [79, 0.5], [76, 1], [72, 1],
    [69, 0.5], [72, 0.5], [76, 0.5], [72, 0.5], [69, 1], [67, 1],
    [67, 0.5], [69, 0.5], [71, 0.5], [69, 0.5], [67, 1], [62, 1],
  ];

  // A — full chiptune groove
  for (let b = 0; b < 16; b++) {
    const ch = A[b % A.length]!;
    const tt = t + b * bar;
    c.note(CH.BASS, ch[0]! - 24, tt, bar, 88);
    // Off-beat root pulse
    for (let i = 0; i < 4; i++) {
      c.note(CH.BASS, ch[0]! - 12, tt + i * beat + eighth, Math.round(eighth * 0.9), 65);
    }
    padChord(c, CH.PAD, ch, tt, bar, 45);
    c.arp(CH.PIANO, [ch[0]!, ch[1]!, ch[2]!, ch[1]!], tt, bar, 55);
    // Drums
    c.drum(DRUM.KICK, tt, 95);
    c.drum(DRUM.KICK, tt + beat * 2, 90);
    c.drum(DRUM.SNARE, tt + beat, 78);
    c.drum(DRUM.SNARE, tt + beat * 3, 78);
    for (let i = 0; i < 8; i++) c.drum(DRUM.HAT_CLOSED, tt + i * eighth, 38);
  }
  c.phrase(CH.LEAD, t, squareMel, 80);
  c.phrase(CH.LEAD, t + 8 * bar, squareMel, 78);
  t += 16 * bar;

  // B — saw lead takes over, fewer drums
  for (let b = 0; b < 8; b++) {
    const ch = B[b % B.length]!;
    const tt = t + b * bar;
    c.note(CH.BASS, ch[0]! - 24, tt, bar, 80);
    padChord(c, CH.PAD, ch, tt, bar, 50);
    c.arp(CH.EXTRA, [ch[0]! + 12, ch[1]! + 12, ch[2]! + 12, ch[1]! + 12], tt, bar, 65);
    c.drum(DRUM.KICK, tt, 90);
    c.drum(DRUM.SNARE, tt + beat * 2, 75);
    for (let i = 0; i < 4; i++) c.drum(DRUM.HAT_CLOSED, tt + i * beat + eighth, 35);
    if (b % 2 === 0) c.note(CH.BELL, ch[2]! + 12, tt, beat * 2, 65);
  }
  t += 8 * bar;

  // A' — both leads in counterpoint
  for (let b = 0; b < 16; b++) {
    const ch = A[b % A.length]!;
    const tt = t + b * bar;
    c.note(CH.BASS, ch[0]! - 24, tt, bar, 92);
    for (let i = 0; i < 4; i++) c.note(CH.BASS, ch[0]! - 12, tt + i * beat + eighth, Math.round(eighth * 0.9), 68);
    padChord(c, CH.PAD, ch, tt, bar, 50);
    c.arp(CH.PIANO, [ch[0]!, ch[1]!, ch[2]!, ch[1]!], tt, bar, 60);
    c.drum(DRUM.KICK, tt, 100);
    c.drum(DRUM.KICK, tt + beat * 2, 95);
    c.drum(DRUM.SNARE, tt + beat, 82);
    c.drum(DRUM.SNARE, tt + beat * 3, 82);
    for (let i = 0; i < 8; i++) c.drum(DRUM.HAT_CLOSED, tt + i * eighth, i === 7 ? 60 : 40);
  }
  c.phrase(CH.LEAD, t, squareMel, 88);
  c.phrase(CH.EXTRA, t + 8 * bar, squareMel, 70);
  t += 16 * bar;

  // Outro — power-down
  for (let b = 0; b < 4; b++) {
    const ch = A[b]!;
    const tt = t + b * bar;
    c.note(CH.BASS, ch[0]! - 24, tt, bar, 85 - b * 18);
    padChord(c, CH.PAD, ch, tt, bar, 50 - b * 10);
    if (b < 3) {
      c.arp(CH.PIANO, [ch[0]!, ch[1]!, ch[2]!], tt, bar, 55 - b * 12);
      c.drum(DRUM.KICK, tt, 90 - b * 22);
    }
  }
  c.note(CH.BELL, 72, t + 3 * bar, c.beats(4), 70);
  return c.build();
}

// ---------------------------------------------------------------------------
// 29. Gallery Reverb — cultural hush (Eb major, 76 BPM, drumless)
// ---------------------------------------------------------------------------
function composeGalleryReverb(): Uint8Array {
  const c = new Composer(76);
  c.setProgram(CH.PIANO, GM.HARP).setChannel(CH.PIANO, { vol: 88, pan: 50, reverb: 110 });
  c.setProgram(CH.BELL, GM.GLOCKENSPIEL).setChannel(CH.BELL, { vol: 70, pan: 75, reverb: 120 });
  c.setProgram(CH.STRINGS, GM.STRINGS_2).setChannel(CH.STRINGS, { vol: 70, pan: 64, reverb: 115 });
  c.setProgram(CH.PAD, GM.WARM_PAD).setChannel(CH.PAD, { vol: 60, pan: 64, reverb: 115 });
  c.setProgram(CH.LEAD, GM.OBOE).setChannel(CH.LEAD, { vol: 65, pan: 64, reverb: 95 });
  c.setProgram(CH.BASS, GM.CONTRABASS).setChannel(CH.BASS, { vol: 50, pan: 64, reverb: 80 });

  // Ebmaj7 — Cm7 — Fm7 — Bb7
  const A = [[51, 55, 58, 62], [48, 51, 55, 58], [53, 56, 60, 63], [46, 50, 53, 56]];
  // Gm7 — Cm7 — Fm7 — Bb7
  const B = [[55, 58, 62, 65], [48, 51, 55, 58], [53, 56, 60, 63], [46, 50, 53, 56]];

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // Intro — solitary harp arpeggios
  for (let b = 0; b < 4; b++) {
    const ch = A[b]!;
    c.arp(CH.PIANO, [ch[0]!, ch[1]!, ch[2]!, ch[3]!, ch[2]! + 12], t + b * bar, bar, 55);
    padChord(c, CH.PAD, ch, t + b * bar, bar, 25 + b * 8);
  }
  c.note(CH.BASS, A[0]![0]! - 12, t, c.bars(4), 45);
  t += 4 * bar;

  // A — strings + harp + sparse glock
  sustainChords(c, CH.PAD, t, A, 16, 60);
  sustainChords(c, CH.STRINGS, t, A, 16, 55);
  bassRoot(c, CH.BASS, t, A, 16, -12, 50);
  for (let b = 0; b < 16; b++) {
    const ch = A[b % A.length]!;
    const tt = t + b * bar;
    c.arp(CH.PIANO, [ch[0]!, ch[1]!, ch[2]!, ch[3]!, ch[2]! + 12, ch[1]! + 12], tt, bar, 60);
    if (b % 4 === 0) c.note(CH.BELL, ch[3]! + 12, tt, beat * 4, 65);
    if (b % 4 === 2) c.note(CH.BELL, ch[2]! + 12, tt, beat * 2, 55);
  }
  t += 16 * bar;

  // B — oboe enters
  sustainChords(c, CH.PAD, t, B, 8, 65);
  sustainChords(c, CH.STRINGS, t, B, 8, 60);
  bassRoot(c, CH.BASS, t, B, 8, -12, 55);
  const oboeMel: Array<[number | null, number]> = [
    [70, 2], [67, 1], [65, 1],
    [63, 2], [62, 1], [60, 1],
    [60, 2], [62, 1], [65, 1],
    [63, 4],
  ];
  c.phrase(CH.LEAD, t, oboeMel, 65);
  for (let b = 0; b < 8; b++) {
    const ch = B[b % B.length]!;
    c.arp(CH.PIANO, [ch[0]!, ch[2]!, ch[3]!], t + b * bar + beat * 2, beat * 2, 50);
  }
  t += 8 * bar;

  // A' — fuller, oboe carries
  sustainChords(c, CH.PAD, t, A, 16, 65);
  sustainChords(c, CH.STRINGS, t, A, 16, 60);
  bassRoot(c, CH.BASS, t, A, 16, -12, 55);
  for (let b = 0; b < 16; b++) {
    const ch = A[b % A.length]!;
    const tt = t + b * bar;
    c.arp(CH.PIANO, [ch[0]!, ch[1]!, ch[2]!, ch[3]!], tt, bar, 55);
    if (b % 4 === 0) c.note(CH.BELL, ch[3]! + 12, tt, beat * 4, 60);
  }
  c.phrase(CH.LEAD, t + 4 * bar, oboeMel, 70);
  c.phrase(CH.LEAD, t + 12 * bar, oboeMel, 68);
  t += 16 * bar;

  // Outro — single bell echo
  for (let b = 0; b < 4; b++) {
    const ch = A[b]!;
    const tt = t + b * bar;
    padChord(c, CH.PAD, ch, tt, bar, 60 - b * 12);
    padChord(c, CH.STRINGS, ch, tt, bar, 55 - b * 12);
    c.note(CH.BASS, ch[0]! - 12, tt, bar, 50 - b * 10);
  }
  c.note(CH.BELL, 75, t + 2 * bar, c.beats(4), 60);
  return c.build();
}

// ---------------------------------------------------------------------------
// 30. Late Shift Glow — corporate evening Rhodes (A minor, 92 BPM)
// ---------------------------------------------------------------------------
function composeLateShiftGlow(): Uint8Array {
  const c = new Composer(92);
  c.setProgram(CH.RHODES, GM.RHODES).setChannel(CH.RHODES, { vol: 95, pan: 55, reverb: 90 });
  c.setProgram(CH.GUITAR, GM.CLEAN_GUITAR).setChannel(CH.GUITAR, { vol: 70, pan: 75, reverb: 75 });
  c.setProgram(CH.BASS, GM.FINGER_BASS).setChannel(CH.BASS, { vol: 88, pan: 64, reverb: 30 });
  c.setProgram(CH.STRINGS, GM.STRINGS_2).setChannel(CH.STRINGS, { vol: 55, pan: 64, reverb: 100 });
  c.setProgram(CH.LEAD, GM.SOPRANO_SAX).setChannel(CH.LEAD, { vol: 70, pan: 60, reverb: 90 });
  c.setProgram(CH.BELL, GM.VIBES).setChannel(CH.BELL, { vol: 60, pan: 50, reverb: 95 });
  c.setChannel(CH.DRUMS, { vol: 60, reverb: 55 });

  // Am9 — Dm9 — G7 — Cmaj7
  const A = [[57, 60, 64, 67, 71], [50, 53, 57, 60, 64], [55, 59, 62, 65], [60, 64, 67, 71]];
  // Fmaj7 — Em7 — Dm7 — G7
  const B = [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [55, 59, 62, 65]];

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // Intro — rhodes alone
  compBeats13(c, CH.RHODES, t, A, 4, 60);
  c.note(CH.BASS, A[0]![0]! - 12, t, c.bars(4), 65);
  t += 4 * bar;

  // A — guitar comp + rhodes + brushes
  compBeats13(c, CH.RHODES, t, A, 16, 70);
  bassRoot(c, CH.BASS, t, A, 16, -12, 80);
  sustainChords(c, CH.STRINGS, t, A, 16, 45);
  brushedJazzKit(c, t, 16, { kick: 35, snare: 30, ride: 40 });
  for (let b = 0; b < 16; b += 2) {
    const ch = A[b % A.length]!;
    const tt = t + b * bar;
    c.note(CH.GUITAR, ch[0]! + 12, tt + beat, beat * 2, 55);
    c.note(CH.GUITAR, ch[2]! + 12, tt + beat * 3, beat, 50);
  }
  t += 16 * bar;

  // B — soprano sax enters
  compBeats13(c, CH.RHODES, t, B, 8, 65);
  bassRoot(c, CH.BASS, t, B, 8, -12, 75);
  sustainChords(c, CH.STRINGS, t, B, 8, 50);
  brushedJazzKit(c, t, 8, { kick: 35, snare: 30, ride: 38 });
  const sopMel: Array<[number | null, number]> = [
    [77, 1.5], [72, 0.5], [69, 1], [72, 1],
    [76, 1], [72, 1], [69, 2],
    [69, 1], [72, 1], [76, 1.5], [74, 0.5],
    [72, 4],
  ];
  c.phrase(CH.LEAD, t, sopMel, 70);
  t += 8 * bar;

  // A' — full ensemble
  compBeats13(c, CH.RHODES, t, A, 16, 75);
  bassRoot(c, CH.BASS, t, A, 16, -12, 85);
  sustainChords(c, CH.STRINGS, t, A, 16, 55);
  brushedJazzKit(c, t, 16, { kick: 40, snare: 35, ride: 45 });
  for (let b = 0; b < 16; b++) {
    const ch = A[b % A.length]!;
    const tt = t + b * bar;
    if (b % 4 === 0) c.note(CH.BELL, ch[2]! + 12, tt, beat * 4, 65);
  }
  c.phrase(CH.LEAD, t + 4 * bar, sopMel, 75);
  t += 16 * bar;

  // Outro — rhodes lingers
  for (let b = 0; b < 4; b++) {
    const ch = A[b]!;
    const tt = t + b * bar;
    compBeats13(c, CH.RHODES, tt, [ch], 1, 65 - b * 13);
    sustainChords(c, CH.STRINGS, tt, [ch], 1, 50 - b * 10);
    c.note(CH.BASS, ch[0]! - 12, tt, bar, 75 - b * 14);
  }
  c.note(CH.BELL, 76, t, c.bars(4), 60);
  return c.build();
}

// ---------------------------------------------------------------------------
// 31. Storm Window — moody night ambient (D minor, 64 BPM, drumless)
// ---------------------------------------------------------------------------
function composeStormWindow(): Uint8Array {
  const c = new Composer(64);
  c.setProgram(CH.PAD, GM.ATMOSPHERE_FX).setChannel(CH.PAD, { vol: 90, pan: 64, reverb: 127 });
  c.setProgram(CH.STRINGS, GM.STRINGS_2).setChannel(CH.STRINGS, { vol: 75, pan: 64, reverb: 120 });
  c.setProgram(CH.PIANO, GM.PIANO).setChannel(CH.PIANO, { vol: 75, pan: 50, reverb: 100 });
  c.setProgram(CH.BELL, GM.TUBULAR_BELLS).setChannel(CH.BELL, { vol: 60, pan: 75, reverb: 127 });
  c.setProgram(CH.BASS, GM.CONTRABASS).setChannel(CH.BASS, { vol: 70, pan: 64, reverb: 80 });
  c.setProgram(CH.EXTRA, GM.CELLO).setChannel(CH.EXTRA, { vol: 65, pan: 55, reverb: 110 });

  // Dm — Bbmaj7 — Gm7 — A7
  const A = [[50, 53, 57], [46, 50, 53, 57], [43, 46, 50, 53], [45, 49, 52, 55]];
  // Gm — Eb — Dm — A7
  const B = [[43, 46, 50], [39, 43, 46], [38, 41, 45], [45, 49, 52, 55]];

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // Intro — atmosphere swells, low piano notes
  for (let b = 0; b < 4; b++) {
    const ch = A[b]!;
    padChord(c, CH.PAD, ch, t + b * bar, bar, 35 + b * 8);
    if (b >= 2) padChord(c, CH.STRINGS, ch, t + b * bar, bar, 30 + (b - 2) * 8);
    c.note(CH.PIANO, ch[0]! - 12, t + b * bar + beat, beat * 3, 50);
  }
  c.note(CH.BASS, 38 - 12, t, c.bars(4), 55);
  t += 4 * bar;

  // A — strings + low piano stabs + cello line
  sustainChords(c, CH.PAD, t, A, 16, 65);
  sustainChords(c, CH.STRINGS, t, A, 16, 60);
  bassRoot(c, CH.BASS, t, A, 16, -12, 65);
  for (let b = 0; b < 16; b++) {
    const ch = A[b % A.length]!;
    const tt = t + b * bar;
    c.note(CH.PIANO, ch[0]! - 12, tt, bar, 60);
    if (b % 2 === 1) c.note(CH.PIANO, ch[1]!, tt + beat * 2, beat * 2, 55);
    // Cello sustained
    c.note(CH.EXTRA, ch[1]!, tt, bar, 50);
    if (b === 0 || b === 8) c.note(CH.BELL, 62, tt, beat * 4, 60);
  }
  t += 16 * bar;

  // B — descend
  sustainChords(c, CH.PAD, t, B, 8, 75);
  sustainChords(c, CH.STRINGS, t, B, 8, 70);
  bassRoot(c, CH.BASS, t, B, 8, -12, 70);
  for (let b = 0; b < 8; b++) {
    const ch = B[b % B.length]!;
    const tt = t + b * bar;
    c.note(CH.PIANO, ch[0]! - 12, tt, bar, 65);
    c.note(CH.EXTRA, ch[1]!, tt, bar, 60);
    if (b === 0 || b === 4) c.note(CH.BELL, ch[0]!, tt, beat * 4, 65);
  }
  t += 8 * bar;

  // A' — fuller swell
  sustainChords(c, CH.PAD, t, A, 16, 75);
  sustainChords(c, CH.STRINGS, t, A, 16, 70);
  bassRoot(c, CH.BASS, t, A, 16, -12, 70);
  for (let b = 0; b < 16; b++) {
    const ch = A[b % A.length]!;
    const tt = t + b * bar;
    c.note(CH.PIANO, ch[0]! - 12, tt, bar, 65);
    c.note(CH.PIANO, ch[1]!, tt + beat * 2, beat * 2, 60);
    c.note(CH.EXTRA, ch[2]!, tt, bar, 60);
    if (b % 4 === 0) c.note(CH.BELL, ch[0]! + 12, tt, beat * 4, 70);
  }
  t += 16 * bar;

  // Outro — fade with a final bell
  for (let b = 0; b < 4; b++) {
    const ch = A[b]!;
    const tt = t + b * bar;
    padChord(c, CH.PAD, ch, tt, bar, 70 - b * 14);
    padChord(c, CH.STRINGS, ch, tt, bar, 65 - b * 14);
    c.note(CH.BASS, ch[0]! - 12, tt, bar, 60 - b * 12);
  }
  c.note(CH.BELL, 50, t, c.bars(4), 65);
  return c.build();
}

// ---------------------------------------------------------------------------
// 32. Boulevard Sunshine — bright weekend brass (F major, 108 BPM)
// ---------------------------------------------------------------------------
function composeBoulevardSunshine(): Uint8Array {
  const c = new Composer(108);
  const r = rng(0x88c1);
  c.setProgram(CH.LEAD, GM.TRUMPET).setChannel(CH.LEAD, { vol: 85, pan: 60, reverb: 70 });
  c.setProgram(CH.EXTRA, GM.MUTED_TRUMPET).setChannel(CH.EXTRA, { vol: 70, pan: 75, reverb: 70 });
  c.setProgram(CH.PIANO, GM.PIANO).setChannel(CH.PIANO, { vol: 80, pan: 50, reverb: 65 });
  c.setProgram(CH.GUITAR, GM.JAZZ_GUITAR).setChannel(CH.GUITAR, { vol: 65, pan: 70, reverb: 60 });
  c.setProgram(CH.BASS, GM.ACOUSTIC_BASS).setChannel(CH.BASS, { vol: 90, pan: 64, reverb: 30 });
  c.setProgram(CH.STRINGS, GM.STRINGS_2).setChannel(CH.STRINGS, { vol: 55, pan: 64, reverb: 95 });
  c.setChannel(CH.DRUMS, { vol: 65, reverb: 50 });

  // Fmaj7 — Dm7 — Gm7 — C7
  const A = [[53, 57, 60, 64], [50, 53, 57, 60], [43, 46, 50, 53], [48, 52, 55, 58]];
  // Bbmaj7 — Am7 — Gm7 — C7
  const B = [[46, 50, 53, 57], [45, 48, 52, 55], [43, 46, 50, 53], [48, 52, 55, 58]];

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // Intro — piano + walking bass tease
  compBeats13(c, CH.PIANO, t, A, 4, 60);
  walkingBass(c, CH.BASS, t, 41, 4, r, 70);
  brushedJazzKit(c, t, 4, { kick: 40, snare: 30, ride: 40 });
  t += 4 * bar;

  const trumpetMel: Array<[number | null, number]> = [
    [72, 1], [69, 1], [65, 1], [69, 1],
    [72, 1.5], [74, 0.5], [72, 1], [69, 1],
    [70, 1], [72, 1], [74, 1.5], [70, 0.5],
    [69, 2], [65, 1], [62, 1],
  ];

  // A — trumpet leads
  compBeats13(c, CH.PIANO, t, A, 16, 70);
  walkingBass(c, CH.BASS, t, 41, 16, r, 80);
  sustainChords(c, CH.STRINGS, t, A, 16, 40);
  brushedJazzKit(c, t, 16, { kick: 50, snare: 40, ride: 50 });
  for (let b = 0; b < 16; b += 2) {
    const ch = A[b % A.length]!;
    c.note(CH.GUITAR, ch[2]! + 12, t + b * bar + beat * 2, beat, 55);
  }
  c.phrase(CH.LEAD, t, trumpetMel, 80);
  c.phrase(CH.LEAD, t + 8 * bar, trumpetMel, 78);
  t += 16 * bar;

  // B — muted trumpet shadows
  compBeats13(c, CH.PIANO, t, B, 8, 65);
  walkingBass(c, CH.BASS, t, 46, 8, r, 75);
  sustainChords(c, CH.STRINGS, t, B, 8, 45);
  brushedJazzKit(c, t, 8, { kick: 50, snare: 40, ride: 48 });
  for (let b = 0; b < 8; b += 2) {
    const ch = B[b % B.length]!;
    c.note(CH.EXTRA, ch[2]! + 12, t + b * bar + beat, beat * 2, 65);
    c.note(CH.EXTRA, ch[3]! + 12, t + b * bar + beat * 3, beat, 60);
  }
  t += 8 * bar;

  // A' — both trumpets
  compBeats13(c, CH.PIANO, t, A, 16, 72);
  walkingBass(c, CH.BASS, t, 41, 16, r, 85);
  sustainChords(c, CH.STRINGS, t, A, 16, 50);
  brushedJazzKit(c, t, 16, { kick: 55, snare: 45, ride: 55 });
  c.phrase(CH.LEAD, t, trumpetMel, 85);
  c.phrase(CH.LEAD, t + 8 * bar, trumpetMel, 82);
  // Counterline a third below
  for (let b = 0; b < 16; b += 4) {
    const ch = A[b % A.length]!;
    c.note(CH.EXTRA, ch[1]! + 12, t + b * bar, beat * 2, 60);
  }
  t += 16 * bar;

  // Outro — final flourish
  for (let b = 0; b < 4; b++) {
    const ch = A[b]!;
    const tt = t + b * bar;
    compBeats13(c, CH.PIANO, tt, [ch], 1, 65 - b * 13);
    sustainChords(c, CH.STRINGS, tt, [ch], 1, 45 - b * 9);
    c.note(CH.BASS, ch[0]! - 12, tt, bar, 80 - b * 16);
  }
  c.note(CH.LEAD, 65, t + 2 * bar, c.bars(2), 75);
  return c.build();
}

// ---------------------------------------------------------------------------
// 33. Library Hush — minimal day calm (C major, 68 BPM, drumless)
// ---------------------------------------------------------------------------
function composeLibraryHush(): Uint8Array {
  const c = new Composer(68);
  c.setProgram(CH.PIANO, GM.CELESTA).setChannel(CH.PIANO, { vol: 88, pan: 50, reverb: 110 });
  c.setProgram(CH.PAD, GM.WARM_PAD).setChannel(CH.PAD, { vol: 70, pan: 64, reverb: 110 });
  c.setProgram(CH.STRINGS, GM.STRINGS_2).setChannel(CH.STRINGS, { vol: 55, pan: 64, reverb: 105 });
  c.setProgram(CH.EXTRA, GM.CELLO).setChannel(CH.EXTRA, { vol: 60, pan: 70, reverb: 100 });
  c.setProgram(CH.BELL, GM.MUSIC_BOX).setChannel(CH.BELL, { vol: 55, pan: 75, reverb: 115 });
  c.setProgram(CH.BASS, GM.CONTRABASS).setChannel(CH.BASS, { vol: 50, pan: 64, reverb: 75 });

  // Cmaj7 — Em7 — Fmaj7 — G7
  const A = [[60, 64, 67, 71], [52, 55, 59, 62], [53, 57, 60, 64], [55, 59, 62, 65]];
  // Am7 — Dm7 — Em7 — Fmaj7
  const B = [[57, 60, 64, 67], [50, 53, 57, 60], [52, 55, 59, 62], [53, 57, 60, 64]];

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // Intro — celesta drops
  for (let b = 0; b < 4; b++) {
    const ch = A[b]!;
    c.note(CH.PIANO, ch[0]! + 12, t + b * bar, beat * 2, 55);
    c.note(CH.PIANO, ch[2]! + 12, t + b * bar + beat * 2, beat * 2, 50);
    padChord(c, CH.PAD, ch, t + b * bar, bar, 25 + b * 8);
  }
  t += 4 * bar;

  // A — sparse celesta arps + cello drone
  sustainChords(c, CH.PAD, t, A, 16, 60);
  sustainChords(c, CH.STRINGS, t, A, 16, 50);
  bassRoot(c, CH.BASS, t, A, 16, -12, 45);
  for (let b = 0; b < 16; b++) {
    const ch = A[b % A.length]!;
    const tt = t + b * bar;
    c.arp(CH.PIANO, [ch[0]! + 12, ch[1]! + 12, ch[2]! + 12, ch[3]! + 12], tt, bar, 55);
    c.note(CH.EXTRA, ch[1]!, tt, bar, 45);
    if (b % 4 === 0) c.note(CH.BELL, ch[3]! + 12, tt, beat * 4, 55);
  }
  t += 16 * bar;

  // B — softer, more intimate
  sustainChords(c, CH.PAD, t, B, 8, 65);
  sustainChords(c, CH.STRINGS, t, B, 8, 55);
  bassRoot(c, CH.BASS, t, B, 8, -12, 50);
  for (let b = 0; b < 8; b++) {
    const ch = B[b % B.length]!;
    const tt = t + b * bar;
    c.note(CH.PIANO, ch[0]! + 12, tt, beat * 2, 50);
    c.note(CH.PIANO, ch[2]! + 12, tt + beat * 2, beat * 2, 48);
    c.note(CH.EXTRA, ch[2]!, tt, bar, 45);
  }
  t += 8 * bar;

  // A' — counterpoint
  sustainChords(c, CH.PAD, t, A, 16, 65);
  sustainChords(c, CH.STRINGS, t, A, 16, 55);
  bassRoot(c, CH.BASS, t, A, 16, -12, 50);
  for (let b = 0; b < 16; b++) {
    const ch = A[b % A.length]!;
    const tt = t + b * bar;
    c.arp(CH.PIANO, [ch[0]! + 12, ch[2]! + 12, ch[3]! + 12, ch[2]! + 12], tt, bar, 55);
    c.note(CH.EXTRA, ch[1]!, tt, bar, 50);
    if (b % 4 === 2) c.note(CH.BELL, ch[2]! + 12, tt, beat * 4, 55);
  }
  t += 16 * bar;

  // Outro — single celesta note rings out
  for (let b = 0; b < 4; b++) {
    const ch = A[b]!;
    const tt = t + b * bar;
    padChord(c, CH.PAD, ch, tt, bar, 60 - b * 12);
    padChord(c, CH.STRINGS, ch, tt, bar, 50 - b * 10);
    c.note(CH.BASS, ch[0]! - 12, tt, bar, 45 - b * 9);
  }
  c.note(CH.PIANO, 84, t + 1 * bar, c.bars(3), 60);
  return c.build();
}

// ---------------------------------------------------------------------------
// 34. Carnival Lift — celebratory festival (D major, 130 BPM)
// ---------------------------------------------------------------------------
function composeCarnivalLift(): Uint8Array {
  const c = new Composer(130);
  c.setProgram(CH.LEAD, GM.TRUMPET).setChannel(CH.LEAD, { vol: 90, pan: 60, reverb: 70 });
  c.setProgram(CH.EXTRA, GM.BRASS_SECTION).setChannel(CH.EXTRA, { vol: 80, pan: 70, reverb: 75 });
  c.setProgram(CH.PIANO, GM.BRIGHT_PIANO).setChannel(CH.PIANO, { vol: 80, pan: 45, reverb: 60 });
  c.setProgram(CH.BASS, GM.PICK_BASS).setChannel(CH.BASS, { vol: 88, pan: 64, reverb: 30 });
  c.setProgram(CH.STRINGS, GM.STRINGS_1).setChannel(CH.STRINGS, { vol: 65, pan: 64, reverb: 90 });
  c.setProgram(CH.BELL, GM.GLOCKENSPIEL).setChannel(CH.BELL, { vol: 70, pan: 80, reverb: 95 });
  c.setChannel(CH.DRUMS, { vol: 78, reverb: 45 });

  // D — A/C# — Bm — G
  const A = [[50, 54, 57, 62], [49, 52, 57, 61], [47, 50, 54, 59], [55, 59, 62, 67]];
  // Em — A — D — Bm
  const B = [[52, 55, 59, 62], [45, 49, 52, 57], [50, 54, 57, 62], [47, 50, 54, 59]];

  const bar = c.bars(1);
  const beat = c.beats(1);
  const eighth = c.beats(0.5);
  let t = 0;

  // Intro — drums + tambourine ramp-up
  for (let b = 0; b < 4; b++) {
    const tt = t + b * bar;
    c.drum(DRUM.KICK, tt, 95);
    c.drum(DRUM.KICK, tt + beat * 2, 90);
    c.drum(DRUM.SNARE, tt + beat, 85);
    c.drum(DRUM.SNARE, tt + beat * 3, 85);
    for (let i = 0; i < 8; i++) c.drum(DRUM.TAMBOURINE, tt + i * eighth, 50);
    if (b >= 2) padChord(c, CH.STRINGS, A[b]!, tt, bar, 40 + (b - 2) * 10);
  }
  c.note(CH.BASS, A[0]![0]! - 12, t + 3 * bar + beat * 3, beat, 90);
  t += 4 * bar;

  const fanfare: Array<[number | null, number]> = [
    [74, 0.5], [78, 0.5], [81, 1], [78, 1], [74, 1],
    [76, 0.5], [78, 0.5], [81, 1], [85, 2],
    [83, 1], [81, 1], [78, 1], [74, 1],
    [78, 0.5], [76, 0.5], [74, 1], [69, 2],
  ];

  // A — driving brass theme
  for (let b = 0; b < 16; b++) {
    const ch = A[b % A.length]!;
    const tt = t + b * bar;
    c.note(CH.BASS, ch[0]! - 12, tt, bar, 90);
    c.note(CH.BASS, ch[0]! - 12, tt + beat * 2, beat * 2, 80);
    padChord(c, CH.STRINGS, ch, tt, bar, 55);
    c.chord(CH.PIANO, ch, tt, beat, 70);
    c.chord(CH.PIANO, ch, tt + beat * 2, beat, 65);
    c.drum(DRUM.KICK, tt, 100);
    c.drum(DRUM.KICK, tt + beat * 2, 95);
    c.drum(DRUM.SNARE, tt + beat, 88);
    c.drum(DRUM.SNARE, tt + beat * 3, 88);
    for (let i = 0; i < 8; i++) c.drum(DRUM.TAMBOURINE, tt + i * eighth, 45);
    if (b === 0 || b === 8) c.drum(DRUM.CRASH, tt, 95);
  }
  c.phrase(CH.LEAD, t, fanfare, 92);
  c.phrase(CH.LEAD, t + 8 * bar, fanfare, 90);
  t += 16 * bar;

  // B — full brass section, key shift contrast
  for (let b = 0; b < 8; b++) {
    const ch = B[b % B.length]!;
    const tt = t + b * bar;
    c.note(CH.BASS, ch[0]! - 12, tt, bar, 88);
    padChord(c, CH.STRINGS, ch, tt, bar, 60);
    c.chord(CH.EXTRA, ch, tt, beat * 2, 70);
    c.chord(CH.EXTRA, ch, tt + beat * 2, beat * 2, 65);
    c.drum(DRUM.KICK, tt, 100);
    c.drum(DRUM.KICK, tt + beat * 2, 95);
    c.drum(DRUM.SNARE, tt + beat, 88);
    c.drum(DRUM.SNARE, tt + beat * 3, 88);
    for (let i = 0; i < 8; i++) c.drum(DRUM.TAMBOURINE, tt + i * eighth, 50);
    if (b === 0) c.drum(DRUM.CRASH, tt, 95);
    if (b % 2 === 0) c.note(CH.BELL, ch[2]! + 12, tt, beat * 4, 65);
  }
  t += 8 * bar;

  // A' — full ensemble climax
  for (let b = 0; b < 16; b++) {
    const ch = A[b % A.length]!;
    const tt = t + b * bar;
    c.note(CH.BASS, ch[0]! - 12, tt, bar, 95);
    c.note(CH.BASS, ch[0]! - 12, tt + beat * 2, beat * 2, 85);
    padChord(c, CH.STRINGS, ch, tt, bar, 65);
    c.chord(CH.PIANO, ch, tt, beat, 75);
    c.chord(CH.PIANO, ch, tt + beat * 2, beat, 70);
    c.chord(CH.EXTRA, ch, tt, beat * 2, 60);
    c.drum(DRUM.KICK, tt, 105);
    c.drum(DRUM.KICK, tt + beat * 2, 100);
    c.drum(DRUM.SNARE, tt + beat, 92);
    c.drum(DRUM.SNARE, tt + beat * 3, 92);
    for (let i = 0; i < 16; i++) c.drum(DRUM.TAMBOURINE, tt + i * Math.round(beat * 0.25), 45);
    if (b === 0 || b === 8) c.drum(DRUM.CRASH, tt, 100);
  }
  c.phrase(CH.LEAD, t, fanfare, 96);
  c.phrase(CH.LEAD, t + 8 * bar, fanfare, 95);
  t += 16 * bar;

  // Outro — final stab
  for (let b = 0; b < 3; b++) {
    const ch = A[b]!;
    const tt = t + b * bar;
    c.chord(CH.PIANO, ch, tt, beat * 2, 80 - b * 18);
    c.note(CH.BASS, ch[0]! - 12, tt, bar, 90 - b * 22);
    padChord(c, CH.STRINGS, ch, tt, bar, 60 - b * 15);
    c.drum(DRUM.KICK, tt, 95 - b * 22);
  }
  // Cadence stab
  c.chord(CH.PIANO, A[0]!, t + 3 * bar, beat * 4, 95);
  c.chord(CH.EXTRA, A[0]!, t + 3 * bar, beat * 4, 80);
  c.note(CH.BASS, A[0]![0]! - 12, t + 3 * bar, beat * 4, 100);
  c.drum(DRUM.CRASH, t + 3 * bar, 110);
  c.drum(DRUM.KICK, t + 3 * bar, 110);
  return c.build();
}

// ---------------------------------------------------------------------------
// 35. Subterrane — dark synthwave (A minor, 96 BPM)
// ---------------------------------------------------------------------------
function composeSubterrane(): Uint8Array {
  const c = new Composer(96);
  c.setProgram(CH.LEAD, GM.SAW_LEAD).setChannel(CH.LEAD, { vol: 80, pan: 60, reverb: 90 });
  c.setProgram(CH.PAD, GM.SWEEP_PAD).setChannel(CH.PAD, { vol: 75, pan: 64, reverb: 110 });
  c.setProgram(CH.BASS, GM.SYNTH_BASS_2).setChannel(CH.BASS, { vol: 95, pan: 64, reverb: 30 });
  c.setProgram(CH.RHODES, GM.RHODES).setChannel(CH.RHODES, { vol: 65, pan: 70, reverb: 80 });
  c.setProgram(CH.BELL, GM.GLOCKENSPIEL).setChannel(CH.BELL, { vol: 60, pan: 80, reverb: 110 });
  c.setProgram(CH.STRINGS, GM.SYNTH_STRINGS_1).setChannel(CH.STRINGS, { vol: 55, pan: 64, reverb: 100 });
  c.setChannel(CH.DRUMS, { vol: 85, reverb: 50 });

  // Am — F — G — Em
  const A = [[57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 55, 59]];
  // Dm — Am — F — E7
  const B = [[50, 53, 57], [57, 60, 64], [53, 57, 60], [52, 56, 59]];

  const bar = c.bars(1);
  const beat = c.beats(1);
  const eighth = c.beats(0.5);
  let t = 0;

  // Intro — pad swell + bass tease
  for (let b = 0; b < 4; b++) {
    const ch = A[b]!;
    padChord(c, CH.PAD, ch, t + b * bar, bar, 40 + b * 8);
    if (b >= 2) {
      c.note(CH.BASS, ch[0]! - 24, t + b * bar, bar, 80);
      for (let i = 0; i < 8; i++) {
        c.note(CH.BASS, ch[0]! - 12, t + b * bar + i * eighth, Math.round(eighth * 0.9), 55);
      }
    }
  }
  t += 4 * bar;

  // A — driving four-on-floor
  for (let b = 0; b < 16; b++) {
    const ch = A[b % A.length]!;
    const tt = t + b * bar;
    c.note(CH.BASS, ch[0]! - 24, tt, bar, 90);
    for (let i = 0; i < 8; i++) {
      c.note(CH.BASS, ch[0]! - 12, tt + i * eighth, Math.round(eighth * 0.85), 60);
    }
    padChord(c, CH.PAD, ch, tt, bar, 55);
    sustainChords(c, CH.STRINGS, tt, [ch], 1, 45);
    c.chord(CH.RHODES, ch, tt + eighth, Math.round(beat * 1.4), 50);
    c.chord(CH.RHODES, ch, tt + beat * 2 + eighth, Math.round(beat * 1.4), 50);
    for (let i = 0; i < 4; i++) c.drum(DRUM.KICK, tt + i * beat, 95);
    c.drum(DRUM.SNARE, tt + beat, 78);
    c.drum(DRUM.SNARE, tt + beat * 3, 78);
    for (let i = 0; i < 8; i++) c.drum(DRUM.HAT_CLOSED, tt + i * eighth, 38);
  }
  // Sparse saw lead
  const sawMel: Array<[number | null, number]> = [
    [69, 1], [72, 1], [76, 1.5], [72, 0.5],
    [69, 1], [72, 1], [76, 2],
    [74, 1], [72, 1], [69, 1], [67, 1],
    [69, 4],
  ];
  c.phrase(CH.LEAD, t + 4 * bar, sawMel, 70);
  c.phrase(CH.LEAD, t + 12 * bar, sawMel, 68);
  t += 16 * bar;

  // B — half-time, breakdown
  for (let b = 0; b < 8; b++) {
    const ch = B[b % B.length]!;
    const tt = t + b * bar;
    c.note(CH.BASS, ch[0]! - 24, tt, bar, 85);
    padChord(c, CH.PAD, ch, tt, bar, 65);
    sustainChords(c, CH.STRINGS, tt, [ch], 1, 50);
    c.chord(CH.RHODES, ch, tt, beat * 2, 55);
    c.chord(CH.RHODES, ch, tt + beat * 2, beat * 2, 55);
    c.drum(DRUM.KICK, tt, 100);
    c.drum(DRUM.SNARE, tt + beat * 2, 85);
    for (let i = 0; i < 4; i++) c.drum(DRUM.HAT_CLOSED, tt + i * beat + eighth, 45);
    if (b % 2 === 0) c.note(CH.BELL, ch[2]! + 12, tt, beat * 2, 60);
  }
  t += 8 * bar;

  // A' — climax with full lead
  for (let b = 0; b < 16; b++) {
    const ch = A[b % A.length]!;
    const tt = t + b * bar;
    c.note(CH.BASS, ch[0]! - 24, tt, bar, 95);
    for (let i = 0; i < 8; i++) {
      c.note(CH.BASS, ch[0]! - 12, tt + i * eighth, Math.round(eighth * 0.85), 65);
    }
    padChord(c, CH.PAD, ch, tt, bar, 60);
    sustainChords(c, CH.STRINGS, tt, [ch], 1, 55);
    c.chord(CH.RHODES, ch, tt + eighth, Math.round(beat * 1.4), 55);
    c.chord(CH.RHODES, ch, tt + beat * 2 + eighth, Math.round(beat * 1.4), 55);
    for (let i = 0; i < 4; i++) c.drum(DRUM.KICK, tt + i * beat, 100);
    c.drum(DRUM.SNARE, tt + beat, 82);
    c.drum(DRUM.SNARE, tt + beat * 3, 82);
    for (let i = 0; i < 16; i++) c.drum(DRUM.HAT_CLOSED, tt + i * Math.round(beat * 0.25), 35);
  }
  c.phrase(CH.LEAD, t, sawMel, 80);
  c.phrase(CH.LEAD, t + 8 * bar, sawMel, 78);
  t += 16 * bar;

  // Outro — bass and pad fade
  for (let b = 0; b < 4; b++) {
    const ch = A[b]!;
    const tt = t + b * bar;
    c.note(CH.BASS, ch[0]! - 24, tt, bar, 85 - b * 18);
    padChord(c, CH.PAD, ch, tt, bar, 55 - b * 12);
    if (b < 3) {
      c.drum(DRUM.KICK, tt, 95 - b * 22);
      c.drum(DRUM.KICK, tt + beat * 2, 90 - b * 22);
    }
  }
  c.note(CH.BELL, 69, t, c.bars(4), 65);
  return c.build();
}


// ===========================================================================
// Track registry
// ===========================================================================
export const TRACKS: Track[] = [
  // ---- Menu / title themes (StartScreen pool) ----
  { id: "vibescraper-overture", title: "VibeScraper Overture", mood: "epic", bpm: 120, tags: ["title", "menu", "orchestral", "heroic"], category: "menu", blurb: "Heroisches Hauptthema — treibende Streicher, Brass-Fanfaren, Pauke. Modulation zum Höhepunkt.", compose: composeVibescraperOverture },
  { id: "skyline-daybreak", title: "Skyline Daybreak", mood: "title", bpm: 110, tags: ["title", "menu", "adventurous", "uplifting"], category: "menu", blurb: "Aufbruchsstimmung — Klavier rennt, Brass setzt ein, das Orchester reißt mit. Stadt, die wachsen will.", compose: composeSkylineDaybreak },
  // ---- In-game tracks (GameScreen pool, adaptive) ----
  { id: "lobby-sunrise", title: "Lobby Sunrise", mood: "morning", bpm: 86, tags: ["morning", "weekday", "bright"], category: "game", blurb: "Erstes Licht, warme Foyerlampen, der Tag beginnt sanft.", compose: composeLobbySunrise },
  { id: "boulevard-brunch", title: "Boulevard Brunch", mood: "weekend", bpm: 96, tags: ["weekend", "day", "lounge"], category: "game", blurb: "Spätes Frühstück mit Rhodes-Akkorden und Brushed-Becken.", compose: composeBoulevardBrunch },
  { id: "atrium-glow", title: "Atrium Glow", mood: "ambient", bpm: 72, tags: ["calm", "day", "minimal"], category: "game", blurb: "Glasdach, schwebende Pads, gelegentliche Glocken.", compose: composeAtriumGlow },
  { id: "rush-hour", title: "Rush Hour", mood: "rush", bpm: 124, tags: ["weekday", "busy", "office"], category: "game", blurb: "Aufzüge im Akkord, Fahrstuhltanz im Foyer.", compose: composeRushHour },
  { id: "boardroom-hum", title: "Boardroom Hum", mood: "day", bpm: 86, tags: ["weekday", "vibe:corporate", "calm"], category: "game", blurb: "Glaswände, gedämpfte Stimmen, ruhige Aussicht.", compose: composeBoardroomHum },
  { id: "garden-court", title: "Garden Court", mood: "pastoral", bpm: 78, tags: ["day", "vibe:eco", "outdoor"], category: "game", blurb: "Dachgarten im Sommerwind, Flötentupfer im Geäst.", compose: composeGardenCourt },
  { id: "neon-promenade", title: "Neon Promenade", mood: "synthwave", bpm: 100, tags: ["evening", "vibe:luxe", "neon"], category: "game", blurb: "Lichterketten am Boulevard, der Bass zieht durch die Nacht.", compose: composeNeonPromenade },
  { id: "datacenter-drift", title: "Datacenter Drift", mood: "minimal", bpm: 120, tags: ["night", "vibe:corporate", "tech"], category: "game", blurb: "Ozeanblauer Cluster, blinkende LEDs auf 16tel-Raster.", compose: composeDatacenterDrift },
  { id: "penthouse-velvet", title: "Penthouse Velvet", mood: "lounge", bpm: 72, tags: ["night", "vibe:luxe", "slow"], category: "game", blurb: "Marmorboden, Whiskyglas, Skyline draußen vor der Wand.", compose: composePenthouseVelvet },
  { id: "concrete-bloom", title: "Concrete Bloom", mood: "minimal", bpm: 108, tags: ["day", "minimal"], category: "game", blurb: "Wiederkehrendes Marimba-Muster, leicht verschoben gegen sich selbst.", compose: composeConcreteBloom },
  { id: "cathedral-glow", title: "Cathedral Glow", mood: "cathedral", bpm: 60, tags: ["celebrate", "stars:5", "ceremony"], category: "game", blurb: "Buntglas und Pfeifenorgel — wenn der Turm seinen Ritus findet.", compose: composeCathedralGlow },
  { id: "skyline-pulse", title: "Skyline Pulse", mood: "rush", bpm: 128, tags: ["weekday", "busy"], category: "game", blurb: "16tel-Hi-Hat, Stadtfluchten zur Sonnenwende.", compose: composeSkylinePulse },
  { id: "twilight-lounge", title: "Twilight Lounge", mood: "jazz", bpm: 92, tags: ["evening", "vibe:bohemian", "lounge"], category: "game", blurb: "Sechs Akkorde, ein Cocktail, draußen schaltet die Stadt das Licht.", compose: composeTwilightLounge },
  { id: "zenith-drift", title: "Zenith Drift", mood: "night", bpm: 56, tags: ["night", "deep", "ambient"], category: "game", blurb: "Sterne über dem Penthouse, Pads atmen langsam.", compose: composeZenithDrift },
  { id: "crystal-atrium", title: "Crystal Atrium", mood: "ambient", bpm: 68, tags: ["day", "calm", "minimal"], category: "game", blurb: "Glasskulptur im Atrium, Töne wie Tropfen auf Stein.", compose: composeCrystalAtrium },
  { id: "crisis-pulse", title: "Crisis Pulse", mood: "tense", bpm: 132, tags: ["event:fire", "event:blackout", "event:storm", "urgent"], category: "game", blurb: "Pulsierende Sirenen, Hektik in den Korridoren.", compose: composeCrisisPulse },
  // ---- Phase 2 additions: more uptempo tracks ----
  { id: "server-pulse", title: "Server Pulse", mood: "minimal", bpm: 124, tags: ["night", "vibe:corporate", "tech", "techno"], category: "game", blurb: "Bb-Moll Dub-Techno — Off-Beat-Stabs, pulsierender Sub, Glockenspiel-Tropfen.", compose: composeServerPulse },
  { id: "quantum-cascade", title: "Quantum Cascade", mood: "minimal", bpm: 128, tags: ["night", "vibe:corporate", "tech", "techno", "deep"], category: "game", blurb: "Tiefe Minimal-Techno in F-Moll — Pads atmen, Kick treibt, Saw-Lead in der Reprise.", compose: composeQuantumCascade },
  { id: "latency-drift", title: "Latency Drift", mood: "minimal", bpm: 122, tags: ["day", "night", "tech", "melodic"], category: "game", blurb: "C-Moll melodische Minimal — Flöte über Off-Beat-Rhodes, Marimba-Akzente.", compose: composeLatencyDrift },
  { id: "neon-detective", title: "Neon Detective", mood: "jazz", bpm: 112, tags: ["evening", "night", "vibe:bohemian", "saxophone", "noir"], category: "game", blurb: "80er-Noir-Jazz mit Alt-Sax — Walking Fretless, Rhodes-Comping, smoky Solo.", compose: composeNeonDetective },
  { id: "boulevard-midnight", title: "Boulevard at Midnight", mood: "lounge", bpm: 116, tags: ["evening", "night", "vibe:luxe", "saxophone", "synthwave"], category: "game", blurb: "F-Moll 80er-Pop mit Sax-Solo — DX-Bass, Streicher-Pad, Synth-Brass-Swells.", compose: composeBoulevardMidnight },
  // ---- Phase 3.4: twelve more in-game tracks for shuffle-bag depth ----
  { id: "atelier-hours", title: "Atelier Hours", mood: "pastoral", bpm: 96, tags: ["day", "vibe:bohemian", "acoustic"], category: "game", blurb: "Nylon-Gitarre und Flöte in A-Moll — Werkstattlicht, Holzboden, ein gelassener Nachmittag.", compose: composeAtelierHours },
  { id: "skybar-reverie", title: "Skybar Reverie", mood: "lounge", bpm: 88, tags: ["evening", "vibe:luxe", "saxophone"], category: "game", blurb: "G-Dur Lounge — Alt-Sax, Rhodes, fretloser Bass. Die Stadt unter Glas.", compose: composeSkybarReverie },
  { id: "solar-hum", title: "Solar Hum", mood: "ambient", bpm: 72, tags: ["day", "vibe:eco", "calm"], category: "game", blurb: "F-Dur Eco-Ambient — Halo-Pad, Harfe, Panflöte. Solarpanels im Sommerwind.", compose: composeSolarHum },
  { id: "midtown-shuffle", title: "Midtown Shuffle", mood: "weekend", bpm: 102, tags: ["weekend", "day", "bossa", "jazz"], category: "game", blurb: "G-Moll Bossa — Jazzgitarre, Walking Bass, Flöte. Wochenend-Spaziergang.", compose: composeMidtownShuffle },
  { id: "pixel-lobby", title: "Pixel Lobby", mood: "day", bpm: 116, tags: ["day", "playful", "chiptune"], category: "game", blurb: "C-Dur Chiptune — Square-Lead, Saw-Lead, Marimba-Arpeggio. Foyer-Spielzeug.", compose: composePixelLobby },
  { id: "gallery-reverb", title: "Gallery Reverb", mood: "ambient", bpm: 76, tags: ["day", "calm", "culture"], category: "game", blurb: "Es-Dur Galerie-Stille — Harfe, Glockenspiel, Oboe. Hohe weiße Wände.", compose: composeGalleryReverb },
  { id: "late-shift-glow", title: "Late Shift Glow", mood: "evening", bpm: 92, tags: ["evening", "vibe:corporate", "rhodes"], category: "game", blurb: "A-Moll Spätschicht — Rhodes, cleane Gitarre, Sopran-Sax. Ein Bürofenster bleibt an.", compose: composeLateShiftGlow },
  { id: "storm-window", title: "Storm Window", mood: "night", bpm: 64, tags: ["night", "deep", "moody"], category: "game", blurb: "D-Moll Sturm-Ambient — Atmosphäre-Pad, Cello, Glockenspiel. Regen am Glas.", compose: composeStormWindow },
  { id: "boulevard-sunshine", title: "Boulevard Sunshine", mood: "weekend", bpm: 108, tags: ["weekend", "day", "brass"], category: "game", blurb: "F-Dur Sonntags-Brunch — Trompete, Walking Bass, Klavier. Glas in der Sonne.", compose: composeBoulevardSunshine },
  { id: "library-hush", title: "Library Hush", mood: "minimal", bpm: 68, tags: ["day", "calm", "minimal"], category: "game", blurb: "C-Dur Bibliotheks-Stille — Celesta, Spieldose, Cello-Drone. Buchstaubgeflüster.", compose: composeLibraryHush },
  { id: "carnival-lift", title: "Carnival Lift", mood: "celebrate", bpm: 130, tags: ["celebrate", "festival", "brass"], category: "game", blurb: "D-Dur Festival-Fanfare — Trompete, Brass-Section, Tambourin. Konfetti im Aufzug.", compose: composeCarnivalLift },
  { id: "subterrane", title: "Subterrane", mood: "synthwave", bpm: 96, tags: ["night", "vibe:luxe", "dark"], category: "game", blurb: "A-Moll Dark-Synthwave — Saw-Lead, Synth-Bass-2, Sweep-Pad. Untergeschoss bei Nacht.", compose: composeSubterrane },
];

export function trackById(id: string): Track | undefined {
  return TRACKS.find((t) => t.id === id);
}
