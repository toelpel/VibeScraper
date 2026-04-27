/**
 * Type shim for midi-writer-js.
 *
 * The package ships a `package.json` with `exports` but mismatched `types`
 * paths, so vue-tsc can't resolve the bundled .d.ts. This file declares the
 * surface we actually use, scoped narrowly enough for the Composer to be
 * type-safe.
 */
declare module "midi-writer-js" {
  export class Track {
    setTempo(bpm: number, tick?: number): void;
    setTimeSignature(numerator: number, denominator: number, midiclockspertick?: number, notespermidiclock?: number): void;
    addEvent(event: unknown, mapFunction?: (event: unknown, index: number) => unknown): Track;
    addTrackName(name: string): void;
    addText(text: string): void;
    addMarker(text: string): void;
    addLyric(text: string): void;
    controllerChange(controllerNumber: number, controllerValue: number): void;
    setPitchBend(bend: number): void;
    mergeTrack(track: Track): void;
    removeEventsByName(name: string): void;
  }

  export interface NoteEventFields {
    pitch: Array<string | number>;
    duration: string;
    velocity?: number;
    channel?: number;
    wait?: string;
    sequential?: boolean;
    startTick?: number;
    tick?: number;
    repeat?: number;
    grace?: string | string[];
  }
  export class NoteEvent {
    constructor(fields: NoteEventFields);
  }

  export class ProgramChangeEvent {
    constructor(fields: { instrument: number; channel?: number; delta?: number });
  }

  export class ControllerChangeEvent {
    constructor(fields: { controllerNumber: number; controllerValue: number; channel?: number; delta?: number });
  }

  export class PitchBendEvent {
    constructor(fields: { bend: number; channel?: number; delta?: number });
  }

  export class TempoEvent {
    constructor(fields: { bpm: number; tick?: number });
  }

  export class Writer {
    constructor(tracks: Track | Track[], options?: { middleC?: string; ticksPerBeat?: number });
    buildFile(): Uint8Array;
    base64(): string;
    dataUri(): string;
    setOption(key: string, value: number | string): Writer;
  }

  const _default: {
    Track: typeof Track;
    NoteEvent: typeof NoteEvent;
    ProgramChangeEvent: typeof ProgramChangeEvent;
    ControllerChangeEvent: typeof ControllerChangeEvent;
    PitchBendEvent: typeof PitchBendEvent;
    TempoEvent: typeof TempoEvent;
    Writer: typeof Writer;
  };
  export default _default;
}
