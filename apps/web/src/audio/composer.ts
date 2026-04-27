/**
 * MIDI composition helpers.
 *
 * Each track in `tracks.ts` builds a Standard MIDI File (SMF) at runtime via
 * this `Composer` class, then hands the bytes to SpessaSynth's `Sequencer`
 * for playback through the GeneralUser GS SoundFont.
 *
 * The composer hides midi-writer-js's per-track sequential cursor model
 * behind an absolute-tick API: schedule any note at any tick on any channel,
 * and we pivot into per-channel SMF tracks at `build()` time. This is much
 * easier to compose against than chasing a timeline cursor.
 *
 * Conventions:
 *   - Time unit: ticks, with `TPB = 128` ticks/beat.
 *   - Channels: 0-15 (we use 0-indexed; midi-writer-js is 1-indexed and we
 *     translate at the boundary).
 *   - Channel 9 is the GM drum channel (-> midi-writer-js channel 10).
 *   - Velocity: 1-127 here (then clamped/scaled to midi-writer-js's 1-100).
 */

import MidiWriter, { type Track as MwTrack } from "midi-writer-js";

const TPB = 128;

/** General MIDI program numbers we actually use. */
export const GM = {
  PIANO: 0,
  BRIGHT_PIANO: 1,
  ELEC_GRAND: 2,
  RHODES: 4,
  CHORUSED_PIANO: 5,
  CELESTA: 8,
  GLOCKENSPIEL: 9,
  MUSIC_BOX: 10,
  VIBES: 11,
  MARIMBA: 12,
  TUBULAR_BELLS: 14,
  HAMMOND_ORGAN: 16,
  PERCUSSIVE_ORGAN: 17,
  ROCK_ORGAN: 18,
  CHURCH_ORGAN: 19,
  REED_ORGAN: 20,
  ACCORDION: 21,
  HARMONICA: 22,
  NYLON_GUITAR: 24,
  STEEL_GUITAR: 25,
  JAZZ_GUITAR: 26,
  CLEAN_GUITAR: 27,
  ACOUSTIC_BASS: 32,
  FINGER_BASS: 33,
  PICK_BASS: 34,
  FRETLESS_BASS: 35,
  SLAP_BASS_1: 36,
  SYNTH_BASS_1: 38,
  SYNTH_BASS_2: 39,
  VIOLIN: 40,
  VIOLA: 41,
  CELLO: 42,
  CONTRABASS: 43,
  TREMOLO_STRINGS: 44,
  PIZZICATO_STRINGS: 45,
  HARP: 46,
  TIMPANI: 47,
  STRINGS_1: 48,
  STRINGS_2: 49,
  SYNTH_STRINGS_1: 50,
  SYNTH_STRINGS_2: 51,
  CHOIR_AAH: 52,
  VOICE_OOH: 53,
  SYNTH_VOICE: 54,
  ORCHESTRA_HIT: 55,
  TRUMPET: 56,
  TROMBONE: 57,
  TUBA: 58,
  MUTED_TRUMPET: 59,
  FRENCH_HORN: 60,
  BRASS_SECTION: 61,
  SYNTH_BRASS_1: 62,
  SOPRANO_SAX: 64,
  ALTO_SAX: 65,
  TENOR_SAX: 66,
  OBOE: 68,
  ENGLISH_HORN: 69,
  BASSOON: 70,
  CLARINET: 71,
  FLUTE: 73,
  RECORDER: 74,
  PAN_FLUTE: 75,
  WHISTLE: 78,
  SQUARE_LEAD: 80,
  SAW_LEAD: 81,
  CALLIOPE: 82,
  CHIFF_LEAD: 83,
  CHARANG_LEAD: 84,
  AGE_PAD: 88,
  WARM_PAD: 89,
  POLYSYNTH_PAD: 90,
  CHOIR_PAD: 91,
  BOWED_PAD: 92,
  METALLIC_PAD: 93,
  HALO_PAD: 94,
  SWEEP_PAD: 95,
  ATMOSPHERE_FX: 99,
  BRIGHTNESS_FX: 100,
} as const;

/** Drum-kit notes on channel 9. */
export const DRUM = {
  KICK: 36,
  KICK_SOFT: 35,
  SIDE_STICK: 37,
  SNARE: 38,
  CLAP: 39,
  SNARE_2: 40,
  TOM_LOW_FLOOR: 41,
  HAT_CLOSED: 42,
  TOM_HIGH_FLOOR: 43,
  HAT_PEDAL: 44,
  TOM_LOW: 45,
  HAT_OPEN: 46,
  TOM_LOW_MID: 47,
  TOM_HIGH_MID: 48,
  CRASH: 49,
  TOM_HIGH: 50,
  RIDE: 51,
  CHINA: 52,
  RIDE_BELL: 53,
  TAMBOURINE: 54,
  SPLASH: 55,
  COWBELL: 56,
  TRIANGLE_MUTE: 80,
  TRIANGLE_OPEN: 81,
  SHAKER: 82,
} as const;

interface ScheduledNote {
  ch: number;
  midi: number;
  tick: number;
  durationTicks: number;
  velocity: number;
}

interface ScheduledCC {
  ch: number;
  controller: number;
  value: number;
  tick: number;
}

/**
 * Builds a multi-channel MIDI file via absolute-tick scheduling.
 *
 *   const c = new Composer({ bpm: 90 });
 *   c.setProgram(0, GM.PIANO);
 *   c.note(0, 60, 0, c.beats(1), 80);
 *   const bytes = c.build();
 *
 * One channel = one midi-writer-js Track with that channel's program change.
 * We add a separate master track that just carries the tempo/time signature.
 */
export class Composer {
  private notes: ScheduledNote[] = [];
  private ccs: ScheduledCC[] = [];
  private programs = new Map<number, number>();
  private channelVolumes = new Map<number, number>();
  private channelPans = new Map<number, number>();
  private channelReverbs = new Map<number, number>();

  constructor(public readonly bpm: number) {}

  beats(b: number): number { return Math.round(b * TPB); }
  bars(b: number): number { return this.beats(b * 4); }

  /** Set the GM program for a channel. */
  setProgram(ch: number, program: number): this {
    this.programs.set(ch, program);
    return this;
  }

  /** Set per-channel mix params (volume 0-127, pan 0-127 [64=center], reverb 0-127). */
  setChannel(ch: number, opts: { vol?: number; pan?: number; reverb?: number; chorus?: number } = {}): this {
    if (opts.vol !== undefined) this.channelVolumes.set(ch, clamp(opts.vol, 0, 127));
    if (opts.pan !== undefined) this.channelPans.set(ch, clamp(opts.pan, 0, 127));
    if (opts.reverb !== undefined) this.channelReverbs.set(ch, clamp(opts.reverb, 0, 127));
    if (opts.chorus !== undefined) this.cc(ch, 93, clamp(opts.chorus, 0, 127), 0);
    return this;
  }

  /** Schedule a single note. Returns the tick where it ends. */
  note(ch: number, midi: number, tick: number, durationTicks: number, velocity = 80): number {
    if (midi >= 0 && midi <= 127 && durationTicks > 0) {
      this.notes.push({ ch, midi, tick: Math.max(0, Math.round(tick)), durationTicks: Math.max(1, Math.round(durationTicks)), velocity: clamp(velocity, 1, 127) });
    }
    return tick + durationTicks;
  }

  /** Schedule a chord — same start tick for all notes. */
  chord(ch: number, midis: number[], tick: number, durationTicks: number, velocity = 80): number {
    for (const m of midis) this.note(ch, m, tick, durationTicks, velocity);
    return tick + durationTicks;
  }

  /** Schedule an arpeggio — notes spaced evenly across totalTicks. */
  arp(ch: number, midis: number[], tick: number, totalTicks: number, velocity = 80, gate = 0.95): number {
    if (midis.length === 0) return tick;
    const step = totalTicks / midis.length;
    for (let i = 0; i < midis.length; i++) {
      this.note(ch, midis[i]!, tick + Math.round(i * step), Math.max(8, Math.round(step * gate)), velocity);
    }
    return tick + totalTicks;
  }

  /**
   * Schedule a melodic phrase as `[midi|null, beats]` tuples.
   * `null` = rest. Returns the end tick.
   */
  phrase(
    ch: number,
    startTick: number,
    notes: ReadonlyArray<readonly [number | null, number]>,
    velocity = 80,
    gate = 0.92,
  ): number {
    let cursor = startTick;
    for (const [midi, beats] of notes) {
      const dur = this.beats(beats);
      if (midi !== null) {
        this.note(ch, midi, cursor, Math.max(8, Math.round(dur * gate)), velocity);
      }
      cursor += dur;
    }
    return cursor;
  }

  /** Drum hit (channel 9). Velocity is auto-clamped. */
  drum(midi: number, tick: number, velocity = 90): void {
    this.note(9, midi, tick, this.beats(0.1), velocity);
  }

  /** Schedule a CC event (controller change). */
  cc(ch: number, controller: number, value: number, tick: number): void {
    this.ccs.push({ ch, controller, value: clamp(value, 0, 127), tick: Math.max(0, Math.round(tick)) });
  }

  /** Sustain pedal on/off. */
  sustain(ch: number, on: boolean, tick: number): void {
    this.cc(ch, 64, on ? 127 : 0, tick);
  }

  build(): Uint8Array {
    // Group notes by channel
    const byChannel = new Map<number, ScheduledNote[]>();
    for (const n of this.notes) {
      const arr = byChannel.get(n.ch) ?? [];
      arr.push(n);
      byChannel.set(n.ch, arr);
    }
    const ccByChannel = new Map<number, ScheduledCC[]>();
    for (const cc of this.ccs) {
      const arr = ccByChannel.get(cc.ch) ?? [];
      arr.push(cc);
      ccByChannel.set(cc.ch, arr);
    }

    // Master track: tempo only
    const master = new MidiWriter.Track();
    master.setTempo(this.bpm);

    const mwTracks: MwTrack[] = [master];

    // Make sure every channel that has CCs/programs/mix-state but no notes
    // still gets a track (so the program change reaches the synth).
    const allChannels = new Set<number>([
      ...byChannel.keys(),
      ...this.programs.keys(),
      ...this.channelVolumes.keys(),
      ...this.channelPans.keys(),
      ...this.channelReverbs.keys(),
      ...ccByChannel.keys(),
    ]);

    const sortedChannels = [...allChannels].sort((a, b) => a - b);

    for (const ch of sortedChannels) {
      const t = new MidiWriter.Track();
      const program = this.programs.get(ch);
      if (program !== undefined) {
        t.addEvent(new MidiWriter.ProgramChangeEvent({ instrument: program }));
      }
      const writerCh = ch + 1; // midi-writer-js channels are 1-indexed

      // Initial mix CCs at tick 0
      const vol = this.channelVolumes.get(ch);
      if (vol !== undefined) {
        t.addEvent(new MidiWriter.ControllerChangeEvent({ controllerNumber: 7, controllerValue: vol, channel: writerCh } as never));
      }
      const pan = this.channelPans.get(ch);
      if (pan !== undefined) {
        t.addEvent(new MidiWriter.ControllerChangeEvent({ controllerNumber: 10, controllerValue: pan, channel: writerCh } as never));
      }
      const reverb = this.channelReverbs.get(ch);
      if (reverb !== undefined) {
        t.addEvent(new MidiWriter.ControllerChangeEvent({ controllerNumber: 91, controllerValue: reverb, channel: writerCh } as never));
      }

      // Inline CCs — midi-writer-js's ControllerChangeEvent only supports
      // `delta` (offset from previous event), not absolute `startTick`. We
      // emit them in tick order with their delta computed from a running
      // cursor on this track.
      const channelCCs = (ccByChannel.get(ch) ?? []).slice().sort((a, b) => a.tick - b.tick);
      let ccCursor = 0;
      for (const cc of channelCCs) {
        const delta = Math.max(0, cc.tick - ccCursor);
        t.addEvent(new MidiWriter.ControllerChangeEvent({
          controllerNumber: cc.controller,
          controllerValue: cc.value,
          channel: writerCh,
          delta,
        }));
        ccCursor = cc.tick;
      }

      // Notes (in tick order)
      const channelNotes = (byChannel.get(ch) ?? []).slice().sort((a, b) => a.tick - b.tick);
      for (const n of channelNotes) {
        // midi-writer-js velocity is 1-100; scale from 1-127.
        const vel = Math.max(1, Math.min(100, Math.round((n.velocity / 127) * 100)));
        t.addEvent(new MidiWriter.NoteEvent({
          pitch: [n.midi],
          duration: `T${n.durationTicks}`,
          velocity: vel,
          channel: writerCh,
          startTick: n.tick,
        } as never));
      }
      mwTracks.push(t);
    }

    return new MidiWriter.Writer(mwTracks).buildFile();
  }
}

function clamp(n: number, lo: number, hi: number): number {
  return n < lo ? lo : n > hi ? hi : n;
}

// ---------------------------------------------------------------------------
// Reusable musical patterns.
// All take the composer's tick-domain so they can be combined freely.
// ---------------------------------------------------------------------------

export interface DrumPatternOpts {
  kick?: number;
  snare?: number;
  hat?: number;
  open?: number;
  ride?: number;
  clap?: number;
}

/**
 * Standard 4-on-the-floor pattern over `bars` bars. Velocities default sane.
 */
export function fourOnFloor(c: Composer, startTick: number, bars: number, opts: DrumPatternOpts = {}): void {
  const beat = c.beats(1);
  const kick = opts.kick ?? 95;
  const snare = opts.snare ?? 85;
  const hat = opts.hat ?? 55;
  const open = opts.open ?? 70;
  for (let bar = 0; bar < bars; bar++) {
    const b = startTick + bar * beat * 4;
    for (let i = 0; i < 4; i++) c.drum(DRUM.KICK, b + i * beat, kick);
    c.drum(DRUM.SNARE, b + beat, snare);
    c.drum(DRUM.SNARE, b + beat * 3, snare);
    for (let i = 0; i < 8; i++) {
      const t = b + Math.round(i * beat * 0.5 + beat * 0.25);
      const isOpen = i === 6;
      c.drum(isOpen ? DRUM.HAT_OPEN : DRUM.HAT_CLOSED, t, isOpen ? open : hat);
    }
  }
}

/** Brushed-jazz kit: soft kick on 1, brushed snare on 2 & 4, ride on offbeats. */
export function brushedJazzKit(c: Composer, startTick: number, bars: number, opts: DrumPatternOpts = {}): void {
  const beat = c.beats(1);
  const kick = opts.kick ?? 50;
  const snare = opts.snare ?? 40;
  const ride = opts.ride ?? 45;
  for (let bar = 0; bar < bars; bar++) {
    const b = startTick + bar * beat * 4;
    c.drum(DRUM.KICK_SOFT, b, kick);
    c.drum(DRUM.SIDE_STICK, b + beat, snare);
    c.drum(DRUM.SIDE_STICK, b + beat * 3, snare);
    // Ride: jazz "ding ding-da ding" — beats 1, 2, 2.66, 3, 4, 4.66
    for (const off of [0, 1, 1.66, 2, 3, 3.66]) {
      c.drum(DRUM.RIDE, b + Math.round(off * beat), ride);
    }
  }
}

/** Bossa pattern: kick on 1+3.5, side-stick on 2&4, hats throughout. */
export function bossaKit(c: Composer, startTick: number, bars: number, opts: DrumPatternOpts = {}): void {
  const beat = c.beats(1);
  const kick = opts.kick ?? 65;
  const snare = opts.snare ?? 55;
  const hat = opts.hat ?? 50;
  for (let bar = 0; bar < bars; bar++) {
    const b = startTick + bar * beat * 4;
    c.drum(DRUM.KICK_SOFT, b, kick);
    c.drum(DRUM.KICK_SOFT, b + Math.round(beat * 2.5), kick - 10);
    c.drum(DRUM.SIDE_STICK, b + beat, snare);
    c.drum(DRUM.SIDE_STICK, b + beat * 3, snare);
    for (const off of [0.5, 1.5, 2.5, 3.5]) {
      c.drum(DRUM.HAT_CLOSED, b + Math.round(off * beat), hat);
    }
  }
}

/** Walking upright bass — root on 1, then chord-tone walk. */
export function walkingBass(
  c: Composer,
  ch: number,
  startTick: number,
  rootMidi: number,
  bars: number,
  rng: () => number,
  velocity = 75,
): void {
  const beat = c.beats(1);
  const tones = [rootMidi, rootMidi + 7, rootMidi + 12, rootMidi + 4, rootMidi + 5, rootMidi + 9, rootMidi + 10];
  for (let bar = 0; bar < bars; bar++) {
    const b = startTick + bar * beat * 4;
    const seq = [rootMidi, tones[1 + Math.floor(rng() * 5)]!, tones[1 + Math.floor(rng() * 5)]!, tones[1 + Math.floor(rng() * 5)]!];
    for (let i = 0; i < 4; i++) {
      c.note(ch, seq[i]!, b + i * beat, Math.round(beat * 0.92), velocity);
    }
  }
}

/** Sustained pad chord — just one chord across `durationTicks`. */
export function padChord(c: Composer, ch: number, midis: number[], startTick: number, durationTicks: number, velocity = 50): void {
  for (const m of midis) c.note(ch, m, startTick, durationTicks, velocity);
}

/** Deterministic seeded RNG (xorshift). */
export function rng(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
