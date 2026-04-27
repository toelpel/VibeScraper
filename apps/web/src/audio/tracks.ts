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
    [89, 1], [88, 1], [86, 2],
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
  // Slow flute melody — one note every 2 beats
  const fluteB: Array<[number | null, number]> = [
    [76, 2], [74, 2],   // C — D over Cmaj9
    [72, 2], [71, 2],   // C — B over G/B
    [72, 2], [74, 2],   // C — D over Am9
    [71, 2], [67, 2],   // B — G over F#m7b5
    [76, 2], [79, 2],
    [78, 2], [76, 2],
    [74, 2], [72, 2],
    [71, 4],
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
  // Flute counter-melody
  const fluteAp: Array<[number | null, number]> = [
    [83, 4], [81, 4],
    [79, 2], [76, 2], [72, 4],
    [78, 4], [76, 4],
    [74, 2], [71, 2], [67, 4],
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
  // Final bell pair
  c.note(CH.BELL, 76, t + 3 * bar, c.beats(6), 70);
  c.note(CH.BELL, 81, t + 3 * bar + c.beats(1), c.beats(5), 65);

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
  // Lead sax-like over the bridge
  const leadB: Array<[number | null, number]> = [
    [62, 2], [65, 1], [69, 1],
    [72, 1.5], [69, 0.5], [65, 2],
    [69, 1], [65, 1], [62, 2],
    [67, 1], [69, 1], [71, 2],
    [62, 2], [65, 1], [69, 1],
    [72, 1.5], [69, 0.5], [65, 2],
    [67, 1], [69, 1], [65, 2],
    [62, 4],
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
  // Final flute long note
  c.note(CH.LEAD, 79, t + 3 * bar, c.beats(6), 70);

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
  // Soaring lead — composed over the whole bridge
  const leadB: Array<[number | null, number]> = [
    [69, 1], [72, 1], [76, 2],     // over Am
    [77, 1], [76, 1], [72, 2],     // over F
    [76, 0.5], [79, 0.5], [81, 1], [84, 2], // over C
    [79, 1], [76, 1], [72, 2],     // over G
    [69, 1], [72, 1], [76, 1], [79, 1],
    [77, 1], [76, 1], [72, 2],
    [76, 1], [79, 1], [84, 2],
    [79, 1], [76, 1], [72, 2],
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
  // Final sax note
  c.note(CH.LEAD, 65, t + 3 * bar, c.beats(8), 65);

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
      c.note(CH.BELL, 72, tt, c.beats(6), 70);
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
  // Final grand chord
  c.note(CH.BELL, 86, t + 7 * bar, c.beats(8), 90);
  c.note(CH.BELL, 81, t + 7 * bar, c.beats(8), 80);
  c.note(CH.BELL, 78, t + 7 * bar, c.beats(8), 75);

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
  // Sustained lead
  const phrases: Array<Array<[number | null, number]>> = [
    [[71, 1], [74, 1], [78, 2]],
    [[79, 1], [78, 1], [74, 2]],
    [[71, 0.5], [74, 0.5], [78, 1], [83, 2]],
    [[81, 1], [78, 1], [74, 2]],
    [[78, 1], [83, 1], [86, 2]],
    [[84, 1], [83, 1], [78, 2]],
    [[81, 1], [78, 1], [74, 2]],
    [[78, 4]],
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
  c.note(CH.LEAD, 60, t + 3 * bar, c.beats(8), 65);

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
  // Flute — extremely slow melody
  const fluteNotes = [78, 81, 78, 74, 73, 74, 78, 81];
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
  // Final pair of bells
  c.note(CH.BELL, 73, t + 3 * bar, c.beats(8), 70);
  c.note(CH.BELL, 78, t + 3 * bar + beat, c.beats(7), 65);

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
  // Tritone alarm motif on bars 1, 3, 5, 7
  for (let b = 1; b < 8; b += 2) {
    const chord = A[b % A.length]!;
    const motif = [chord[0]! + 12, chord[0]! + 18, chord[0]! + 12, chord[0]! + 18];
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
  // Alarm — swirling
  const phrases: Array<Array<[number | null, number]>> = [
    [[69, 1], [72, 1], [69, 1], [75, 1]],
    [[75, 0.5], [72, 0.5], [69, 1], [75, 2]],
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
    // Alarm every bar
    const chord = A[b % A.length]!;
    const motif = [chord[0]! + 12, chord[0]! + 18, chord[0]! + 12, chord[0]! + 18];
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
// 17. VibeScraper Overture — opulent main title in D major
// ===========================================================================
function composeVibescraperOverture(): Uint8Array {
  const c = new Composer(76);
  c.setProgram(MENU_CH.PIANO, GM.PIANO).setChannel(MENU_CH.PIANO, { vol: 70, pan: 50, reverb: 95 });
  c.setProgram(MENU_CH.STRINGS_LOW, GM.STRINGS_2).setChannel(MENU_CH.STRINGS_LOW, { vol: 95, pan: 64, reverb: 110 });
  c.setProgram(MENU_CH.CONTRABASS, GM.CONTRABASS).setChannel(MENU_CH.CONTRABASS, { vol: 90, pan: 64, reverb: 80 });
  c.setProgram(MENU_CH.VIOLINS, GM.STRINGS_1).setChannel(MENU_CH.VIOLINS, { vol: 95, pan: 75, reverb: 110 });
  c.setProgram(MENU_CH.HORN, GM.FRENCH_HORN).setChannel(MENU_CH.HORN, { vol: 90, pan: 50, reverb: 95 });
  c.setProgram(MENU_CH.FLUTE, GM.FLUTE).setChannel(MENU_CH.FLUTE, { vol: 80, pan: 80, reverb: 100 });
  c.setProgram(MENU_CH.OBOE, GM.OBOE).setChannel(MENU_CH.OBOE, { vol: 75, pan: 45, reverb: 95 });
  c.setProgram(MENU_CH.TIMPANI, GM.TIMPANI).setChannel(MENU_CH.TIMPANI, { vol: 100, pan: 64, reverb: 90 });
  c.setProgram(MENU_CH.BRASS, GM.BRASS_SECTION).setChannel(MENU_CH.BRASS, { vol: 85, pan: 60, reverb: 90 });
  c.setProgram(MENU_CH.CHOIR, GM.CHOIR_AAH).setChannel(MENU_CH.CHOIR, { vol: 65, pan: 64, reverb: 127 });
  c.setProgram(MENU_CH.HARP, GM.HARP).setChannel(MENU_CH.HARP, { vol: 70, pan: 35, reverb: 100 });
  c.setChannel(MENU_CH.DRUMS, { vol: 80, reverb: 85 });

  // D major progression — D - A - Bm - F#m / G - D - G - A (8-bar phrase)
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
  // B section — modulated, more pensive: Bm - F#m - G - D / Em - Bm - G - A
  const B_PROG = [
    [47, 50, 54, 59],   // Bm
    [42, 45, 49, 54],   // F#m
    [43, 47, 50, 55],   // G
    [50, 54, 57, 62],   // D
    [40, 43, 47, 52],   // Em
    [47, 50, 54, 59],   // Bm
    [43, 47, 50, 55],   // G
    [45, 49, 52, 57],   // A
  ];

  // Main melodic theme — singable, 8-bar arc
  // Notes are absolute MIDI; phrased as [midi|null, beats]
  const themeMain: Array<[number | null, number]> = [
    // D bar
    [74, 1], [81, 1], [78, 2],          // D5 A5 F#5
    // A bar
    [76, 1], [73, 1], [76, 2],          // E5 C#5 E5
    // Bm bar
    [74, 1], [78, 1], [81, 2],          // D5 F#5 A5
    // F#m bar
    [78, 2], [73, 2],                   // F#5 C#5
    // G bar
    [79, 1], [83, 1], [86, 2],          // G5 B5 D6
    // D bar
    [81, 2], [78, 2],                   // A5 F#5
    // G bar
    [79, 1], [81, 1], [83, 2],          // G5 A5 B5
    // A bar (turn-around back into reprise)
    [81, 2], [73, 2],                   // A5 C#5
  ];

  // Counter-melody played by horn an octave lower
  const themeHorn = themeMain.map(([m, b]) => [m === null ? null : m - 12, b] as [number | null, number]);

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // ---- Intro (8 bars): mysterious, slow build ---------------------
  // bars 1-4: solo low strings + slow contrabass
  for (let b = 0; b < 4; b++) {
    const chord = A_PROG[b]!;
    padChord(c, MENU_CH.STRINGS_LOW, chord, t + b * bar, bar, 65);
    c.note(MENU_CH.CONTRABASS, chord[0]! - 12, t + b * bar, bar, 70);
  }
  // bars 5-6: horn fanfare hint (D - F# - A - D motif)
  c.note(MENU_CH.HORN, 62, t + 4 * bar, beat * 2, 80);
  c.note(MENU_CH.HORN, 66, t + 4 * bar + beat * 2, beat * 2, 85);
  c.note(MENU_CH.HORN, 69, t + 5 * bar, beat * 2, 85);
  c.note(MENU_CH.HORN, 74, t + 5 * bar + beat * 2, beat * 2, 90);
  for (let b = 4; b < 6; b++) {
    const chord = A_PROG[b]!;
    padChord(c, MENU_CH.STRINGS_LOW, chord, t + b * bar, bar, 70);
    c.note(MENU_CH.CONTRABASS, chord[0]! - 12, t + b * bar, bar, 75);
  }
  // bars 7-8: harp arpeggio + timpani roll into A section
  for (let b = 6; b < 8; b++) {
    const chord = A_PROG[b]!;
    padChord(c, MENU_CH.STRINGS_LOW, chord, t + b * bar, bar, 75);
    c.note(MENU_CH.CONTRABASS, chord[0]! - 12, t + b * bar, bar, 75);
    // Harp arpeggio sweeps up
    const arp = [chord[0]!, chord[1]!, chord[2]!, chord[3]!, chord[2]! + 12, chord[3]! + 12, chord[2]! + 19, chord[3]! + 19];
    for (let i = 0; i < arp.length; i++) {
      c.note(MENU_CH.HARP, arp[i]!, t + b * bar + Math.round(i * beat * 0.5), Math.round(beat * 0.45), 60 + i * 4);
    }
  }
  // Timpani roll on bar 8 (4 hits crescendo)
  c.note(MENU_CH.TIMPANI, 38, t + 7 * bar + beat * 2, beat, 65);
  c.note(MENU_CH.TIMPANI, 38, t + 7 * bar + beat * 2 + Math.round(beat * 0.5), Math.round(beat * 0.5), 75);
  c.note(MENU_CH.TIMPANI, 38, t + 7 * bar + beat * 3, Math.round(beat * 0.5), 90);
  c.note(MENU_CH.TIMPANI, 38, t + 7 * bar + beat * 3 + Math.round(beat * 0.5), Math.round(beat * 0.5), 105);
  // Cymbal swell into A
  c.drum(DRUM.CRASH, t + 7 * bar + beat * 3, 70);
  t += 8 * bar;

  // ---- A (8 bars): main theme on flute + violin, full strings ----
  for (let b = 0; b < 8; b++) {
    const chord = A_PROG[b]!;
    const tt = t + b * bar;
    padChord(c, MENU_CH.STRINGS_LOW, chord, tt, bar, 80);
    padChord(c, MENU_CH.VIOLINS, chord.slice(2), tt, bar, 50);
    c.note(MENU_CH.CONTRABASS, chord[0]! - 12, tt, bar, 85);
    // Timpani on beat 1 of each phrase
    if (b % 4 === 0) c.note(MENU_CH.TIMPANI, chord[0]! - 12, tt, beat, 90);
    if (b === 3 || b === 7) {
      // Pickup hits on bar 4 + 8
      c.note(MENU_CH.TIMPANI, chord[0]! - 12, tt + beat * 3, Math.round(beat * 0.5), 70);
      c.note(MENU_CH.TIMPANI, chord[0]! - 12, tt + beat * 3 + Math.round(beat * 0.5), Math.round(beat * 0.5), 85);
    }
  }
  // Theme on flute (top) + violin (8va lower implied via sustained chord)
  c.phrase(MENU_CH.FLUTE, t, themeMain, 90);
  c.phrase(MENU_CH.VIOLINS, t, themeMain.map(([m, b]) => [m === null ? null : m - 12, b] as [number | null, number]), 75);
  t += 8 * bar;

  // ---- B (8 bars): bridge — woodwind duet, more intimate -------
  for (let b = 0; b < 8; b++) {
    const chord = B_PROG[b]!;
    const tt = t + b * bar;
    padChord(c, MENU_CH.STRINGS_LOW, chord, tt, bar, 70);
    c.note(MENU_CH.CONTRABASS, chord[0]! - 12, tt, bar, 75);
    // Soft choir hint
    if (b >= 4) {
      padChord(c, MENU_CH.CHOIR, chord.slice(0, 3), tt, bar, 50);
    }
  }
  // Oboe + flute duet over the bridge
  const oboeBridge: Array<[number | null, number]> = [
    // Bm
    [71, 2], [74, 2],
    // F#m
    [73, 2], [69, 2],
    // G
    [74, 1], [76, 1], [79, 2],
    // D
    [78, 2], [74, 2],
    // Em
    [76, 2], [79, 2],
    // Bm
    [78, 2], [74, 2],
    // G
    [74, 1], [76, 1], [79, 2],
    // A
    [76, 2], [73, 2],
  ];
  c.phrase(MENU_CH.OBOE, t, oboeBridge, 75);
  // Flute echoes a third higher, delayed by half a bar
  const fluteBridge = oboeBridge.map(([m, b]) => [m === null ? null : m + 4, b] as [number | null, number]);
  c.phrase(MENU_CH.FLUTE, t + beat * 2, fluteBridge.slice(0, 14), 65);
  // Light timpani on big chord changes
  for (const b of [0, 2, 4, 6]) {
    c.note(MENU_CH.TIMPANI, B_PROG[b]![0]! - 12, t + b * bar, beat, 65);
  }
  t += 8 * bar;

  // ---- A' (8 bars): full orchestra, choir, brass, timpani ------
  for (let b = 0; b < 8; b++) {
    const chord = A_PROG[b]!;
    const tt = t + b * bar;
    padChord(c, MENU_CH.STRINGS_LOW, chord, tt, bar, 95);
    padChord(c, MENU_CH.VIOLINS, chord.slice(2), tt, bar, 70);
    padChord(c, MENU_CH.CHOIR, chord.slice(0, 3), tt, bar, 75);
    c.note(MENU_CH.CONTRABASS, chord[0]! - 12, tt, bar, 95);
    // Brass stabs on beat 1 of each bar
    c.chord(MENU_CH.BRASS, chord, tt, Math.round(beat * 0.5), 75);
    // Timpani on beat 1 + 3 of each phrase
    if (b % 2 === 0) c.note(MENU_CH.TIMPANI, chord[0]! - 12, tt, beat, 95);
  }
  // Melody — flute + violin (octave) + horn (lower octave) all together
  c.phrase(MENU_CH.FLUTE, t, themeMain, 100);
  c.phrase(MENU_CH.VIOLINS, t, themeMain, 90);
  c.phrase(MENU_CH.HORN, t, themeHorn, 90);
  // Cymbal swell at start
  c.drum(DRUM.CRASH, t, 100);
  // Big crescendo into outro
  for (let i = 0; i < 4; i++) {
    c.note(MENU_CH.TIMPANI, 38, t + 7 * bar + beat * 3 + Math.round(i * beat * 0.25), Math.round(beat * 0.25), 80 + i * 8);
  }
  t += 8 * bar;

  // ---- Outro (8 bars): grand resolution + plagal cadence -------
  // Bars 1-4: D - G - D - D (sustained, choir + strings + horns)
  const outroProg = [A_PROG[0]!, A_PROG[4]!, A_PROG[0]!, A_PROG[0]!, A_PROG[4]!, A_PROG[0]!, A_PROG[0]!, A_PROG[0]!];
  for (let b = 0; b < 8; b++) {
    const chord = outroProg[b]!;
    const tt = t + b * bar;
    padChord(c, MENU_CH.STRINGS_LOW, chord, tt, bar, 95);
    padChord(c, MENU_CH.VIOLINS, chord.slice(2), tt, bar, 80);
    padChord(c, MENU_CH.CHOIR, chord.slice(0, 3), tt, bar, 80);
    c.note(MENU_CH.CONTRABASS, chord[0]! - 12, tt, bar, 90);
    // Brass sustains
    c.chord(MENU_CH.BRASS, chord, tt, bar, 70);
    // Horn melody — final restatement of the hook
    if (b < 2) {
      c.note(MENU_CH.HORN, chord[0]!, tt, bar, 90);
    }
  }
  // Final timpani roll + crash
  for (let i = 0; i < 6; i++) {
    c.note(MENU_CH.TIMPANI, 38, t + 6 * bar + Math.round(i * beat * 0.5), Math.round(beat * 0.4), 80 + i * 5);
  }
  c.drum(DRUM.CRASH, t + 7 * bar, 110);
  // Final tutti chord on bar 8 (held)
  c.chord(MENU_CH.BRASS, A_PROG[0]!.concat([74, 78]), t + 7 * bar, c.beats(6), 100);
  c.chord(MENU_CH.VIOLINS, A_PROG[0]!.concat([74, 78, 81]), t + 7 * bar, c.beats(6), 95);
  c.chord(MENU_CH.STRINGS_LOW, A_PROG[0]!, t + 7 * bar, c.beats(6), 100);
  c.chord(MENU_CH.CHOIR, A_PROG[0]!, t + 7 * bar, c.beats(6), 90);

  return c.build();
}

// ===========================================================================
// 18. Skyline Daybreak — quieter title alternative, intimate → climax
// ===========================================================================
function composeSkylineDaybreak(): Uint8Array {
  const c = new Composer(70);
  c.setProgram(MENU_CH.PIANO, GM.PIANO).setChannel(MENU_CH.PIANO, { vol: 100, pan: 50, reverb: 95 });
  c.setProgram(MENU_CH.STRINGS_LOW, GM.STRINGS_2).setChannel(MENU_CH.STRINGS_LOW, { vol: 85, pan: 64, reverb: 110 });
  c.setProgram(MENU_CH.VIOLINS, GM.STRINGS_1).setChannel(MENU_CH.VIOLINS, { vol: 90, pan: 75, reverb: 110 });
  c.setProgram(MENU_CH.CONTRABASS, GM.CONTRABASS).setChannel(MENU_CH.CONTRABASS, { vol: 75, pan: 64, reverb: 75 });
  c.setProgram(MENU_CH.HORN, GM.FRENCH_HORN).setChannel(MENU_CH.HORN, { vol: 80, pan: 50, reverb: 95 });
  c.setProgram(MENU_CH.FLUTE, GM.FLUTE).setChannel(MENU_CH.FLUTE, { vol: 80, pan: 75, reverb: 100 });
  c.setProgram(MENU_CH.OBOE, GM.OBOE).setChannel(MENU_CH.OBOE, { vol: 70, pan: 40, reverb: 95 });
  c.setProgram(MENU_CH.BRASS, GM.BRASS_SECTION).setChannel(MENU_CH.BRASS, { vol: 80, pan: 60, reverb: 90 });
  c.setProgram(MENU_CH.CHOIR, GM.CHOIR_AAH).setChannel(MENU_CH.CHOIR, { vol: 60, pan: 64, reverb: 127 });
  c.setProgram(MENU_CH.HARP, GM.HARP).setChannel(MENU_CH.HARP, { vol: 65, pan: 35, reverb: 100 });
  c.setProgram(MENU_CH.TIMPANI, GM.TIMPANI).setChannel(MENU_CH.TIMPANI, { vol: 90, pan: 64, reverb: 90 });

  // Am - F - C - G  (vi-IV-I-V in C major; nostalgia chord progression)
  const A_PROG = [
    [57, 60, 64, 67],   // Am
    [53, 57, 60, 65],   // F
    [48, 52, 55, 60],   // C
    [55, 59, 62, 67],   // G
  ];
  // Dm - Am - F - G - C - Am - F - G  (B section, deeper journey)
  const B_PROG = [
    [50, 53, 57, 60],   // Dm
    [57, 60, 64, 67],   // Am
    [53, 57, 60, 65],   // F
    [55, 59, 62, 67],   // G
    [48, 52, 55, 60],   // C
    [57, 60, 64, 67],   // Am
    [53, 57, 60, 65],   // F
    [55, 59, 62, 67],   // G
  ];

  // Solo piano theme — wistful, descending phrase
  const pianoTheme: Array<[number | null, number]> = [
    // Am
    [72, 1.5], [76, 0.5], [79, 1], [76, 1],
    // F
    [77, 1], [74, 1], [72, 2],
    // C
    [76, 1], [79, 1], [83, 2],
    // G
    [79, 1], [76, 1], [74, 2],
  ];
  // Flute melody — same shape, octave higher, slight variation
  const fluteTheme: Array<[number | null, number]> = [
    [84, 1.5], [88, 0.5], [91, 1], [88, 1],
    [89, 1], [86, 1], [84, 2],
    [88, 1], [91, 1], [95, 2],
    [91, 1], [88, 1], [86, 2],
  ];

  const bar = c.bars(1);
  const beat = c.beats(1);
  let t = 0;

  // ---- Intro (8 bars): solo piano, then strings join ------------
  // Bars 1-4: piano alone, sparse arpeggio
  for (let b = 0; b < 4; b++) {
    const chord = A_PROG[b]!;
    const tt = t + b * bar;
    // Left hand: bass + chord
    c.note(MENU_CH.PIANO, chord[0]! - 12, tt, bar, 60);
    c.chord(MENU_CH.PIANO, chord.slice(1), tt + beat, beat * 3, 50);
    // Right hand: melody arpeggio
    const arp = [chord[2]!, chord[3]!, chord[2]! + 12, chord[3]!];
    for (let i = 0; i < arp.length; i++) {
      c.note(MENU_CH.PIANO, arp[i]!, tt + i * beat, Math.round(beat * 0.85), 65);
    }
  }
  // Bars 5-8: strings sneak in, harp adds shimmer
  for (let b = 4; b < 8; b++) {
    const chord = A_PROG[b % 4]!;
    const tt = t + b * bar;
    c.note(MENU_CH.PIANO, chord[0]! - 12, tt, bar, 65);
    c.chord(MENU_CH.PIANO, chord.slice(1), tt + beat, beat * 3, 55);
    padChord(c, MENU_CH.STRINGS_LOW, chord, tt, bar, 50 + (b - 4) * 8);
    c.note(MENU_CH.CONTRABASS, chord[0]! - 12, tt, bar, 60);
    // Harp arpeggio on bars 7-8
    if (b >= 6) {
      const arp = [chord[0]! + 12, chord[2]! + 12, chord[3]! + 12, chord[2]! + 12, chord[1]! + 12, chord[2]! + 12, chord[3]! + 12, chord[2]! + 19];
      for (let i = 0; i < arp.length; i++) {
        c.note(MENU_CH.HARP, arp[i]!, tt + Math.round(i * beat * 0.5), Math.round(beat * 0.45), 50);
      }
    }
  }
  t += 8 * bar;

  // ---- A (8 bars): piano + strings + flute melody ---------------
  for (let b = 0; b < 8; b++) {
    const chord = A_PROG[b % 4]!;
    const tt = t + b * bar;
    padChord(c, MENU_CH.STRINGS_LOW, chord, tt, bar, 75);
    c.note(MENU_CH.CONTRABASS, chord[0]! - 12, tt, bar, 75);
    // Piano comp
    c.note(MENU_CH.PIANO, chord[0]! - 12, tt, bar, 60);
    c.chord(MENU_CH.PIANO, chord.slice(1), tt + beat, beat * 3, 55);
    // Violins doubling middle voices
    c.note(MENU_CH.VIOLINS, chord[2]!, tt, bar, 60);
    // Soft timpani on bar 1 of each phrase
    if (b === 0 || b === 4) c.note(MENU_CH.TIMPANI, chord[0]! - 12, tt, beat, 75);
  }
  // Piano theme (low) + flute (high) — 4-bar theme repeated twice
  c.phrase(MENU_CH.PIANO, t, pianoTheme, 80);
  c.phrase(MENU_CH.FLUTE, t + 4 * bar, fluteTheme, 80);
  t += 8 * bar;

  // ---- B (8 bars): bridge — modulates, oboe + horn duet --------
  for (let b = 0; b < 8; b++) {
    const chord = B_PROG[b]!;
    const tt = t + b * bar;
    padChord(c, MENU_CH.STRINGS_LOW, chord, tt, bar, 80);
    c.note(MENU_CH.CONTRABASS, chord[0]! - 12, tt, bar, 75);
    c.chord(MENU_CH.PIANO, chord.slice(1), tt + beat, beat * 2.5, 50);
    // Choir starts whispering halfway through
    if (b >= 4) padChord(c, MENU_CH.CHOIR, chord.slice(0, 3), tt, bar, 55);
  }
  // Oboe call + horn answer (call-and-response)
  const oboeCalls: Array<Array<[number | null, number]>> = [
    [[74, 1], [77, 1], [76, 2]],   // Dm
    [[null, 4]],
    [[72, 1], [77, 1], [76, 2]],   // F
    [[null, 4]],
    [[72, 1], [76, 1], [79, 2]],   // C
    [[null, 4]],
    [[72, 1], [77, 1], [76, 2]],   // F
    [[null, 4]],
  ];
  const hornAnswers: Array<Array<[number | null, number]>> = [
    [[null, 4]],
    [[60, 1], [64, 1], [67, 2]],   // Am
    [[null, 4]],
    [[62, 1], [67, 1], [71, 2]],   // G
    [[null, 4]],
    [[57, 1], [60, 1], [64, 2]],   // Am
    [[null, 4]],
    [[62, 1], [67, 1], [71, 2]],   // G
  ];
  for (let b = 0; b < 8; b++) {
    c.phrase(MENU_CH.OBOE, t + b * bar, oboeCalls[b]!, 75);
    c.phrase(MENU_CH.HORN, t + b * bar, hornAnswers[b]!, 75);
  }
  // Crescendo into climax (last bar)
  for (let i = 0; i < 4; i++) {
    c.note(MENU_CH.TIMPANI, 38, t + 7 * bar + beat * 3 + Math.round(i * beat * 0.25), Math.round(beat * 0.25), 75 + i * 8);
  }
  c.drum(DRUM.CRASH, t + 7 * bar + beat * 3, 75);
  t += 8 * bar;

  // ---- A' Climax (8 bars): full orchestra, choir, brass --------
  for (let b = 0; b < 8; b++) {
    const chord = A_PROG[b % 4]!;
    const tt = t + b * bar;
    padChord(c, MENU_CH.STRINGS_LOW, chord, tt, bar, 100);
    padChord(c, MENU_CH.VIOLINS, chord.slice(2), tt, bar, 85);
    padChord(c, MENU_CH.CHOIR, chord.slice(0, 3), tt, bar, 80);
    c.note(MENU_CH.CONTRABASS, chord[0]! - 12, tt, bar, 95);
    c.chord(MENU_CH.PIANO, chord, tt, beat, 75);
    c.chord(MENU_CH.PIANO, chord, tt + beat * 2, beat, 70);
    // Brass on beat 1
    c.chord(MENU_CH.BRASS, chord, tt, Math.round(beat * 0.5), 80);
    // Timpani every 2 beats
    c.note(MENU_CH.TIMPANI, chord[0]! - 12, tt, beat, 95);
    c.note(MENU_CH.TIMPANI, chord[0]! - 12, tt + beat * 2, beat, 80);
  }
  // Triple-melody climax: piano + flute + violin + horn all on theme
  c.phrase(MENU_CH.PIANO, t, pianoTheme, 90);
  c.phrase(MENU_CH.PIANO, t + 4 * bar, pianoTheme, 90);
  c.phrase(MENU_CH.FLUTE, t, fluteTheme, 95);
  c.phrase(MENU_CH.FLUTE, t + 4 * bar, fluteTheme, 95);
  // Violin doubles flute one octave lower
  c.phrase(MENU_CH.VIOLINS, t, fluteTheme.map(([m, b]) => [m === null ? null : m - 12, b] as [number | null, number]), 80);
  c.phrase(MENU_CH.VIOLINS, t + 4 * bar, fluteTheme.map(([m, b]) => [m === null ? null : m - 12, b] as [number | null, number]), 80);
  // Horn plays piano line one octave lower
  c.phrase(MENU_CH.HORN, t, pianoTheme.map(([m, b]) => [m === null ? null : m - 12, b] as [number | null, number]), 85);
  c.phrase(MENU_CH.HORN, t + 4 * bar, pianoTheme.map(([m, b]) => [m === null ? null : m - 12, b] as [number | null, number]), 85);
  c.drum(DRUM.CRASH, t, 110);
  t += 8 * bar;

  // ---- Outro (8 bars): wind down, solo piano returns ----------
  // Bars 1-4: orchestra fades, piano persists
  for (let b = 0; b < 4; b++) {
    const chord = A_PROG[b]!;
    const tt = t + b * bar;
    padChord(c, MENU_CH.STRINGS_LOW, chord, tt, bar, 80 - b * 10);
    padChord(c, MENU_CH.CHOIR, chord.slice(0, 3), tt, bar, 60 - b * 10);
    c.note(MENU_CH.CONTRABASS, chord[0]! - 12, tt, bar, 70);
    // Piano arpeggio
    c.note(MENU_CH.PIANO, chord[0]! - 12, tt, bar, 70);
    const arp = [chord[1]!, chord[2]!, chord[3]!, chord[2]!];
    for (let i = 0; i < arp.length; i++) {
      c.note(MENU_CH.PIANO, arp[i]!, tt + i * beat, Math.round(beat * 0.85), 60);
    }
  }
  // Bars 5-7: solo piano with sparse harp
  for (let b = 4; b < 7; b++) {
    const chord = A_PROG[b % 4]!;
    const tt = t + b * bar;
    c.note(MENU_CH.PIANO, chord[0]! - 12, tt, bar, 65);
    c.chord(MENU_CH.PIANO, chord.slice(1), tt + beat, beat * 3, 55);
    if (b === 5) {
      const arp = [chord[0]! + 12, chord[2]! + 12, chord[3]! + 12, chord[2]! + 19];
      for (let i = 0; i < arp.length; i++) {
        c.note(MENU_CH.HARP, arp[i]!, tt + Math.round(i * beat), Math.round(beat * 0.85), 50);
      }
    }
  }
  // Bar 8: final C major chord — soft, sustained
  c.chord(MENU_CH.PIANO, [48, 60, 64, 67, 72], t + 7 * bar, c.beats(6), 65);
  padChord(c, MENU_CH.STRINGS_LOW, [48, 55, 60, 64], t + 7 * bar, c.beats(6), 60);
  padChord(c, MENU_CH.CHOIR, [48, 55, 60], t + 7 * bar, c.beats(6), 50);
  c.note(MENU_CH.CONTRABASS, 36, t + 7 * bar, c.beats(6), 70);

  return c.build();
}

// ===========================================================================
// Track registry
// ===========================================================================
export const TRACKS: Track[] = [
  // ---- Menu / title themes (StartScreen pool) ----
  { id: "vibescraper-overture", title: "VibeScraper Overture", mood: "epic", bpm: 76, tags: ["title", "menu", "orchestral"], category: "menu", blurb: "Hauptthema — Streicher, Hörner, Pauke, ein Versprechen vom Bauen.", compose: composeVibescraperOverture },
  { id: "skyline-daybreak", title: "Skyline Daybreak", mood: "title", bpm: 70, tags: ["title", "menu", "intimate"], category: "menu", blurb: "Soloklavier zur Morgendämmerung, dann hebt sich das ganze Orchester.", compose: composeSkylineDaybreak },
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
];

export function trackById(id: string): Track | undefined {
  return TRACKS.find((t) => t.id === id);
}
