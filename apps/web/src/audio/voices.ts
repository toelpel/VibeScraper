/**
 * Synth voices used by the procedural music engine.
 *
 * Every voice is a pure function that schedules WebAudio nodes at a given
 * `startAt`. Once the envelope decays the nodes self-stop, so callers don't
 * need to track lifecycle. Output is wired into the caller-provided
 * `out` AudioNode (typically a per-track gain).
 *
 * Frequencies are in Hz. For musical ergonomics tracks use the `mtof()`
 * helper to convert MIDI notes (60 = C4, 69 = A4, …) to Hz.
 */

const A4 = 440;

export function mtof(midi: number): number {
  return A4 * Math.pow(2, (midi - 69) / 12);
}

interface NoteOpts {
  /** Peak gain (post-envelope). Default 0.07. */
  level?: number;
  /** Detune in cents for slight chorus. Default 0. */
  detune?: number;
  /** Pan -1..1. Default 0. */
  pan?: number;
}

function applyPan(
  ctx: AudioContext,
  out: AudioNode,
  pan: number,
): AudioNode {
  if (pan === 0) return out;
  const p = ctx.createStereoPanner();
  p.pan.value = Math.max(-1, Math.min(1, pan));
  p.connect(out);
  return p;
}

/**
 * Slow, evolving pad — the harmonic bed of most tracks.
 * Two detuned saws + sine sub through a swept low-pass.
 */
export function playPad(
  ctx: AudioContext,
  out: AudioNode,
  startAt: number,
  freq: number,
  durSec: number,
  opts: NoteOpts & { brightness?: number } = {},
): void {
  const level = opts.level ?? 0.045;
  const detune = opts.detune ?? 8;
  const sink = applyPan(ctx, out, opts.pan ?? 0);

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  const lpStart = 600 * (opts.brightness ?? 1);
  const lpPeak = 1800 * (opts.brightness ?? 1);
  filter.frequency.setValueAtTime(lpStart, startAt);
  filter.frequency.linearRampToValueAtTime(lpPeak, startAt + durSec * 0.5);
  filter.frequency.linearRampToValueAtTime(lpStart, startAt + durSec);
  filter.Q.value = 0.7;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(level, startAt + Math.min(0.8, durSec * 0.3));
  gain.gain.setValueAtTime(level, startAt + Math.max(0.05, durSec - 0.6));
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durSec);

  filter.connect(gain).connect(sink);

  // Three voices: detuned sawtooths + a sub sine for body.
  for (const cfg of [
    { type: "sawtooth" as const, mult: 1, det: -detune },
    { type: "sawtooth" as const, mult: 1, det: +detune },
    { type: "sine" as const, mult: 0.5, det: 0 },
    { type: "triangle" as const, mult: 2, det: 0 },
  ]) {
    const o = ctx.createOscillator();
    o.type = cfg.type;
    o.frequency.value = freq * cfg.mult;
    o.detune.value = cfg.det;
    o.connect(filter);
    o.start(startAt);
    o.stop(startAt + durSec + 0.2);
  }
}

/**
 * Sustained organ-like voice for the cathedral track. Pure stacked sines.
 */
export function playOrgan(
  ctx: AudioContext,
  out: AudioNode,
  startAt: number,
  freq: number,
  durSec: number,
  opts: NoteOpts = {},
): void {
  const level = opts.level ?? 0.05;
  const sink = applyPan(ctx, out, opts.pan ?? 0);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(level, startAt + 0.4);
  gain.gain.setValueAtTime(level, startAt + Math.max(0.05, durSec - 0.4));
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durSec);
  gain.connect(sink);
  for (const [mult, lvl] of [
    [1, 1],
    [2, 0.5],
    [3, 0.25],
    [4, 0.18],
    [0.5, 0.7],
  ] as const) {
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.value = freq * mult;
    const g = ctx.createGain();
    g.gain.value = lvl;
    o.connect(g).connect(gain);
    o.start(startAt);
    o.stop(startAt + durSec + 0.2);
  }
}

/**
 * Lead/melody voice — triangle with subtle vibrato.
 */
export function playLead(
  ctx: AudioContext,
  out: AudioNode,
  startAt: number,
  freq: number,
  durSec: number,
  opts: NoteOpts & { vibrato?: number } = {},
): void {
  const level = opts.level ?? 0.06;
  const sink = applyPan(ctx, out, opts.pan ?? 0);
  const osc = ctx.createOscillator();
  osc.type = "triangle";
  osc.frequency.value = freq;

  // Vibrato LFO
  const vibAmt = opts.vibrato ?? 4;
  if (vibAmt > 0) {
    const lfo = ctx.createOscillator();
    lfo.type = "sine";
    lfo.frequency.value = 5.5;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = vibAmt;
    lfo.connect(lfoGain).connect(osc.detune);
    lfo.start(startAt + 0.05);
    lfo.stop(startAt + durSec + 0.05);
  }

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 3200;
  filter.Q.value = 0.5;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, startAt);
  gain.gain.linearRampToValueAtTime(level, startAt + 0.025);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durSec);

  osc.connect(filter).connect(gain).connect(sink);
  osc.start(startAt);
  osc.stop(startAt + durSec + 0.05);
}

/**
 * Bell — FM synthesis (carrier modulated by sine), for sparkle / motifs.
 */
export function playBell(
  ctx: AudioContext,
  out: AudioNode,
  startAt: number,
  freq: number,
  durSec: number,
  opts: NoteOpts = {},
): void {
  const level = opts.level ?? 0.08;
  const sink = applyPan(ctx, out, opts.pan ?? 0);

  const carrier = ctx.createOscillator();
  carrier.type = "sine";
  carrier.frequency.value = freq;

  const mod = ctx.createOscillator();
  mod.type = "sine";
  mod.frequency.value = freq * 3.01;
  const modGain = ctx.createGain();
  modGain.gain.setValueAtTime(freq * 5, startAt);
  modGain.gain.exponentialRampToValueAtTime(0.01, startAt + durSec * 0.6);
  mod.connect(modGain).connect(carrier.frequency);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, startAt);
  gain.gain.linearRampToValueAtTime(level, startAt + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durSec);

  carrier.connect(gain).connect(sink);
  carrier.start(startAt);
  mod.start(startAt);
  carrier.stop(startAt + durSec + 0.05);
  mod.stop(startAt + durSec + 0.05);
}

/**
 * Rhodes-like FM keyboard voice — warm, percussive electric piano.
 */
export function playRhodes(
  ctx: AudioContext,
  out: AudioNode,
  startAt: number,
  freq: number,
  durSec: number,
  opts: NoteOpts = {},
): void {
  const level = opts.level ?? 0.075;
  const sink = applyPan(ctx, out, opts.pan ?? 0);

  const carrier = ctx.createOscillator();
  carrier.type = "sine";
  carrier.frequency.value = freq;

  const mod = ctx.createOscillator();
  mod.type = "sine";
  mod.frequency.value = freq * 14.0;
  const modGain = ctx.createGain();
  modGain.gain.setValueAtTime(freq * 1.6, startAt);
  modGain.gain.exponentialRampToValueAtTime(0.001, startAt + 0.4);
  mod.connect(modGain).connect(carrier.frequency);

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 2400;
  filter.Q.value = 0.4;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, startAt);
  gain.gain.linearRampToValueAtTime(level, startAt + 0.005);
  gain.gain.exponentialRampToValueAtTime(level * 0.4, startAt + 0.25);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durSec);

  carrier.connect(filter).connect(gain).connect(sink);
  carrier.start(startAt);
  mod.start(startAt);
  carrier.stop(startAt + durSec + 0.05);
  mod.stop(startAt + durSec + 0.05);
}

/**
 * Plucked nylon-string-ish — short attack triangle with quick decay.
 */
export function playPluck(
  ctx: AudioContext,
  out: AudioNode,
  startAt: number,
  freq: number,
  durSec: number,
  opts: NoteOpts = {},
): void {
  const level = opts.level ?? 0.07;
  const sink = applyPan(ctx, out, opts.pan ?? 0);

  const o1 = ctx.createOscillator();
  o1.type = "triangle";
  o1.frequency.value = freq;
  const o2 = ctx.createOscillator();
  o2.type = "sawtooth";
  o2.frequency.value = freq * 2;
  const o2g = ctx.createGain();
  o2g.gain.value = 0.18;

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(3500, startAt);
  filter.frequency.exponentialRampToValueAtTime(700, startAt + durSec * 0.8);
  filter.Q.value = 1.4;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, startAt);
  gain.gain.linearRampToValueAtTime(level, startAt + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durSec);

  o1.connect(filter);
  o2.connect(o2g).connect(filter);
  filter.connect(gain).connect(sink);
  o1.start(startAt);
  o2.start(startAt);
  o1.stop(startAt + durSec + 0.05);
  o2.stop(startAt + durSec + 0.05);
}

/**
 * Marimba/wood block — sine + click, exponentially decaying.
 */
export function playMarimba(
  ctx: AudioContext,
  out: AudioNode,
  startAt: number,
  freq: number,
  durSec: number,
  opts: NoteOpts = {},
): void {
  const level = opts.level ?? 0.09;
  const sink = applyPan(ctx, out, opts.pan ?? 0);

  const o1 = ctx.createOscillator();
  o1.type = "sine";
  o1.frequency.value = freq;
  const o2 = ctx.createOscillator();
  o2.type = "sine";
  o2.frequency.value = freq * 4;
  const o2g = ctx.createGain();
  o2g.gain.setValueAtTime(level * 0.7, startAt);
  o2g.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.08);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, startAt);
  gain.gain.linearRampToValueAtTime(level, startAt + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durSec);

  o1.connect(gain).connect(sink);
  o2.connect(o2g).connect(sink);
  o1.start(startAt);
  o2.start(startAt);
  o1.stop(startAt + durSec + 0.05);
  o2.stop(startAt + 0.12);
}

/**
 * Flute-ish lead — sine with slight breath noise and vibrato.
 */
export function playFlute(
  ctx: AudioContext,
  out: AudioNode,
  startAt: number,
  freq: number,
  durSec: number,
  opts: NoteOpts = {},
): void {
  const level = opts.level ?? 0.07;
  const sink = applyPan(ctx, out, opts.pan ?? 0);

  const osc = ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.value = freq;

  const lfo = ctx.createOscillator();
  lfo.type = "sine";
  lfo.frequency.value = 5;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 6;
  lfo.connect(lfoGain).connect(osc.detune);

  // Breath: short noise burst overlaid at attack
  const breathDur = 0.18;
  const noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * breathDur), ctx.sampleRate);
  const data = noiseBuf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1);
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuf;
  const nFilter = ctx.createBiquadFilter();
  nFilter.type = "bandpass";
  nFilter.frequency.value = freq * 2;
  nFilter.Q.value = 5;
  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(level * 0.18, startAt);
  nGain.gain.exponentialRampToValueAtTime(0.0001, startAt + breathDur);
  noise.connect(nFilter).connect(nGain).connect(sink);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, startAt);
  gain.gain.linearRampToValueAtTime(level, startAt + 0.06);
  gain.gain.setValueAtTime(level, startAt + Math.max(0.06, durSec - 0.15));
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durSec);

  osc.connect(gain).connect(sink);
  lfo.start(startAt + 0.1);
  noise.start(startAt);
  osc.start(startAt);
  osc.stop(startAt + durSec + 0.05);
  lfo.stop(startAt + durSec + 0.05);
}

/**
 * Sub bass — sine with slight saw harmonic.
 */
export function playBass(
  ctx: AudioContext,
  out: AudioNode,
  startAt: number,
  freq: number,
  durSec: number,
  opts: NoteOpts & { punchy?: boolean } = {},
): void {
  const level = opts.level ?? 0.16;
  const sink = applyPan(ctx, out, opts.pan ?? 0);

  const o1 = ctx.createOscillator();
  o1.type = "sine";
  o1.frequency.value = freq;
  const o2 = ctx.createOscillator();
  o2.type = "sawtooth";
  o2.frequency.value = freq;
  const o2g = ctx.createGain();
  o2g.gain.value = opts.punchy ? 0.18 : 0.08;

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = opts.punchy ? 600 : 350;
  filter.Q.value = 0.7;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, startAt);
  gain.gain.linearRampToValueAtTime(level, startAt + 0.01);
  gain.gain.setValueAtTime(level, startAt + Math.max(0.05, durSec - 0.06));
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durSec);

  o1.connect(filter);
  o2.connect(o2g).connect(filter);
  filter.connect(gain).connect(sink);
  o1.start(startAt);
  o2.start(startAt);
  o1.stop(startAt + durSec + 0.05);
  o2.stop(startAt + durSec + 0.05);
}

/**
 * Upright/jazz bass — pluck with quick decay and woody tone.
 */
export function playUpright(
  ctx: AudioContext,
  out: AudioNode,
  startAt: number,
  freq: number,
  durSec: number,
  opts: NoteOpts = {},
): void {
  const level = opts.level ?? 0.15;
  const sink = applyPan(ctx, out, opts.pan ?? 0);

  const o = ctx.createOscillator();
  o.type = "sine";
  o.frequency.value = freq;
  // Pitch-up at attack for "thump"
  o.frequency.setValueAtTime(freq * 1.6, startAt);
  o.frequency.exponentialRampToValueAtTime(freq, startAt + 0.04);

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(900, startAt);
  filter.frequency.exponentialRampToValueAtTime(220, startAt + durSec);
  filter.Q.value = 1.0;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, startAt);
  gain.gain.linearRampToValueAtTime(level, startAt + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durSec);

  o.connect(filter).connect(gain).connect(sink);
  o.start(startAt);
  o.stop(startAt + durSec + 0.05);
}

// ---- Drums ----------------------------------------------------------------

let sharedNoiseBuf: AudioBuffer | null = null;
function noiseBuffer(ctx: AudioContext): AudioBuffer {
  if (sharedNoiseBuf && sharedNoiseBuf.sampleRate === ctx.sampleRate) {
    return sharedNoiseBuf;
  }
  const len = Math.floor(ctx.sampleRate * 1.0);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  sharedNoiseBuf = buf;
  return buf;
}

export function playKick(
  ctx: AudioContext,
  out: AudioNode,
  startAt: number,
  opts: { level?: number; soft?: boolean } = {},
): void {
  const level = opts.level ?? 0.32;
  const o = ctx.createOscillator();
  o.type = "sine";
  o.frequency.setValueAtTime(opts.soft ? 110 : 150, startAt);
  o.frequency.exponentialRampToValueAtTime(38, startAt + 0.18);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, startAt);
  gain.gain.linearRampToValueAtTime(level, startAt + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.32);

  o.connect(gain).connect(out);
  o.start(startAt);
  o.stop(startAt + 0.4);

  // Click — adds presence
  if (!opts.soft) {
    const n = ctx.createBufferSource();
    n.buffer = noiseBuffer(ctx);
    const nf = ctx.createBiquadFilter();
    nf.type = "highpass";
    nf.frequency.value = 1500;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(level * 0.25, startAt);
    ng.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.03);
    n.connect(nf).connect(ng).connect(out);
    n.start(startAt);
    n.stop(startAt + 0.05);
  }
}

export function playSnare(
  ctx: AudioContext,
  out: AudioNode,
  startAt: number,
  opts: { level?: number; brushed?: boolean } = {},
): void {
  const level = opts.level ?? 0.18;
  const n = ctx.createBufferSource();
  n.buffer = noiseBuffer(ctx);
  const nf = ctx.createBiquadFilter();
  nf.type = opts.brushed ? "lowpass" : "highpass";
  nf.frequency.value = opts.brushed ? 5500 : 1700;
  nf.Q.value = 0.5;
  const ng = ctx.createGain();
  const dec = opts.brushed ? 0.24 : 0.16;
  ng.gain.setValueAtTime(0, startAt);
  ng.gain.linearRampToValueAtTime(level, startAt + 0.003);
  ng.gain.exponentialRampToValueAtTime(0.0001, startAt + dec);
  n.connect(nf).connect(ng).connect(out);
  n.start(startAt);
  n.stop(startAt + dec + 0.05);

  if (!opts.brushed) {
    // Body tone
    const o = ctx.createOscillator();
    o.type = "triangle";
    o.frequency.setValueAtTime(220, startAt);
    o.frequency.exponentialRampToValueAtTime(150, startAt + 0.08);
    const og = ctx.createGain();
    og.gain.setValueAtTime(level * 0.45, startAt);
    og.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.1);
    o.connect(og).connect(out);
    o.start(startAt);
    o.stop(startAt + 0.12);
  }
}

export function playHat(
  ctx: AudioContext,
  out: AudioNode,
  startAt: number,
  opts: { level?: number; open?: boolean } = {},
): void {
  const level = opts.level ?? 0.06;
  const n = ctx.createBufferSource();
  n.buffer = noiseBuffer(ctx);
  const hp = ctx.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 7000;
  const ng = ctx.createGain();
  const dec = opts.open ? 0.22 : 0.045;
  ng.gain.setValueAtTime(0, startAt);
  ng.gain.linearRampToValueAtTime(level, startAt + 0.001);
  ng.gain.exponentialRampToValueAtTime(0.0001, startAt + dec);
  n.connect(hp).connect(ng).connect(out);
  n.start(startAt);
  n.stop(startAt + dec + 0.05);
}

export function playRimshot(
  ctx: AudioContext,
  out: AudioNode,
  startAt: number,
  opts: { level?: number } = {},
): void {
  const level = opts.level ?? 0.12;
  const o = ctx.createOscillator();
  o.type = "square";
  o.frequency.setValueAtTime(820, startAt);
  o.frequency.exponentialRampToValueAtTime(420, startAt + 0.04);
  const og = ctx.createGain();
  og.gain.setValueAtTime(level, startAt);
  og.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.07);
  const f = ctx.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = 1200;
  o.connect(f).connect(og).connect(out);
  o.start(startAt);
  o.stop(startAt + 0.08);
}

/** Gated atmospheric clap for synthwave tracks. */
export function playClap(
  ctx: AudioContext,
  out: AudioNode,
  startAt: number,
  opts: { level?: number } = {},
): void {
  const level = opts.level ?? 0.16;
  const slots = [0, 0.012, 0.025, 0.04];
  for (const s of slots) {
    const n = ctx.createBufferSource();
    n.buffer = noiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1500;
    bp.Q.value = 0.7;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(level * (s === 0.04 ? 1.2 : 0.6), startAt + s);
    ng.gain.exponentialRampToValueAtTime(0.0001, startAt + s + (s === 0.04 ? 0.18 : 0.04));
    n.connect(bp).connect(ng).connect(out);
    n.start(startAt + s);
    n.stop(startAt + s + 0.22);
  }
}

/** Soft mallet for celebratory motifs. */
export function playMallet(
  ctx: AudioContext,
  out: AudioNode,
  startAt: number,
  freq: number,
  durSec: number,
  opts: NoteOpts = {},
): void {
  const level = opts.level ?? 0.07;
  const sink = applyPan(ctx, out, opts.pan ?? 0);
  const o = ctx.createOscillator();
  o.type = "sine";
  o.frequency.value = freq;
  const o2 = ctx.createOscillator();
  o2.type = "sine";
  o2.frequency.value = freq * 2.01;
  const og2 = ctx.createGain();
  og2.gain.setValueAtTime(level * 0.5, startAt);
  og2.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.15);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, startAt);
  gain.gain.linearRampToValueAtTime(level, startAt + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durSec);

  o.connect(gain).connect(sink);
  o2.connect(og2).connect(sink);
  o.start(startAt);
  o2.start(startAt);
  o.stop(startAt + durSec + 0.05);
  o2.stop(startAt + 0.2);
}
