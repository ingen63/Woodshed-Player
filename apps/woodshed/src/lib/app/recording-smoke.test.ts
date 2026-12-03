// #162/AK4, AK6 (#179): the flow of the smoke test of the recording (recording-smoke.ts) with a fake recorder that
// follows the artificial input, as app/test/recording_smoke_test.dart; the built app runs it with the real core and
// its artificial input in tools/smoke_app.sh (mode record, CI on Windows and Linux).
import { WpRecCode } from '@woodshed/audio-web';
import { afterEach, describe, expect, it } from 'vitest';
import { PracticeRecording } from './practice-recording.ts';
import type { RecorderError } from './recording-controller.ts';
import type { RecSource } from './recording-port.ts';
import { flacBits, RecInput, smokeRecording } from './recording-smoke.ts';
import { en, FakeRecorder, recordingTest, type RecordingTest } from './testing/recording-fakes.ts';
import { sources, src } from './testing/test-app.ts';

/** The head of a FLAC file (marker and STREAMINFO) with `bits` per sample. */
function flac(bits: number, tag = 0): Uint8Array {
  const b = new Uint8Array(43);
  b[42] = tag; // each take its own content, so it is no duplicate
  b.set([0x66, 0x4c, 0x61, 0x43]); // fLaC
  b[4] = 0x00; // STREAMINFO
  b[20] = ((bits - 1) >> 4) & 1;
  b[21] = ((bits - 1) & 0x0f) << 4;
  return b;
}

/** What goes wrong in a test of a failing step. */
interface Odd {
  /** The core refuses the `n`-th change of the input (from 1). */
  refuseInput?: number;
  /** The tone comes in as silence. */
  silentTone?: boolean;
  /** The file of the recording is gone at its end. */
  lost?: boolean;
  /** The `n`-th armed start (from 1) and the following ones fail. */
  armFailsFrom?: number;
  /** A tone opens no take. */
  deaf?: boolean;
  /** Silence ends no take. */
  endless?: boolean;
  /** Bits per sample of the armed takes. */
  armedBits?: number;
  /** The refused input refuses nothing, or only the start of the record button. */
  denied?: 'ignored' | 'plainOnly';
}

/** A recorder that follows the input of the core: a tone opens an armed take, silence ends it. */
class InputRecorder extends FakeRecorder {
  input: RecInput = RecInput.device;
  bits = 24;
  changes = 0;
  armedStarts = 0;
  readonly startedFrom: RecSource[] = [];

  constructor(readonly odd: Odd = {}) {
    super();
  }

  #refused(armed: boolean, source: RecSource): RecorderError | null {
    const plain = this.odd.denied === 'plainOnly' && armed;
    // the input belongs to the microphone; the system sound is not refused
    if (this.input !== RecInput.denied || this.odd.denied === 'ignored' || plain || source !== 'microphone')
      return null;
    return { code: WpRecCode.accessDenied, osStatus: 0, message: 'refused' };
  }

  /** FakeRecorder.startArmed starts through start. */
  #arming = false;

  override start(path: string, source: RecSource): Promise<RecorderError | null> {
    const refused = this.#refused(this.#arming, source);
    if (refused !== null) return Promise.resolve(refused);
    this.startedFrom.push(source);
    const r = super.start(path, source);
    sources.set(path, flac(this.bits, this.starts));
    this.seconds = this.odd.silentTone === true ? 10 : 2;
    return r;
  }

  override async startArmed(
    path: string,
    source: RecSource,
    a: Parameters<FakeRecorder['startArmed']>[2],
  ): Promise<RecorderError | null> {
    const refused = this.#refused(true, source);
    if (refused !== null) return refused;
    this.armedStarts++;
    const from = this.odd.armFailsFrom;
    if (from !== undefined && this.armedStarts >= from) return { code: WpRecCode.start, osStatus: 0, message: 'x' };
    this.bits = this.odd.armedBits ?? this.bits;
    this.#arming = true;
    try {
      return await super.startArmed(path, source, a);
    } finally {
      this.#arming = false;
    }
  }

  override exists(path: string): Promise<boolean> {
    return this.odd.lost === true ? Promise.resolve(false) : super.exists(path);
  }

  set(input: RecInput): boolean {
    if (++this.changes === this.odd.refuseInput) return false;
    this.input = input;
    this.onlySilence = input !== RecInput.tone || this.odd.silentTone === true;
    if (input === RecInput.tone && this.gate === 'armed' && this.odd.deaf !== true) {
      this.keptSeconds = 1;
      this.gate = 'recording';
    } else if (input === RecInput.silence && this.gate === 'recording' && this.odd.endless !== true) {
      this.keptSeconds = 2;
      this.gate = 'done';
    }
    return true;
  }
}

let t: RecordingTest;
let practice: PracticeRecording;
let set = false;
let ticking: ReturnType<typeof setInterval> | undefined;

async function setUp(rec: InputRecorder, duration?: number): Promise<void> {
  t = await recordingTest({
    rec,
    now: () => new Date(2026, 11, 3, 10, 0, 0),
    ...(duration === undefined ? {} : { duration }),
  });
  practice = new PracticeRecording({ app: t.app.controller, recording: t.recording });
  set = true;
  // the timers of the recording and the loads of the player run on their own, as in the app
  ticking = setInterval(() => {
    t.tick();
    t.app.finishLoads();
  }, 1);
}

const run = (rec: InputRecorder) =>
  smokeRecording(t.app.controller, {
    recording: t.recording,
    practice,
    setInput: (input) => Promise.resolve(rec.set(input)),
    l: en,
    guardMs: 300,
    pause: () => new Promise((r) => setTimeout(r, 5)),
    now: () => new Date(2026, 11, 3, 10, 0, 0),
  });

afterEach(() => {
  clearInterval(ticking);
  if (!set) return;
  set = false;
  practice.dispose();
  t.recording.dispose();
});

describe('#162 smoke test of the recording', () => {
  it('flacBits reads the bits per sample of STREAMINFO', () => {
    expect(flacBits(flac(24))).toBe(24);
    expect(flacBits(flac(16))).toBe(16);
    expect(flacBits(new TextEncoder().encode('RIFF....WAVEfmt ................'))).toBeNull();
    expect(flacBits(flac(24).subarray(0, 21))).toBeNull();
    expect(flacBits(flac(24).subarray(0, 22))).toBe(24);
    const riff = flac(24);
    riff.set([0x52, 0x49, 0x46, 0x46]); // RIFF, STREAMINFO byte as in FLAC
    expect(flacBits(riff)).toBeNull();
    const other = flac(24);
    other[4] = 0x04; // not STREAMINFO first
    expect(flacBits(other)).toBeNull();
  });

  it('#162/AK4 #162/AK6 one recording, «Armed» with three phases, a refused microphone', async () => {
    const rec = new InputRecorder();
    await setUp(rec);
    // the source chosen on this device is not the microphone: the flow names it; «Armed» is set to go off after a take
    t.recording.choose('system');
    await t.app.library.setArmKeepsOn(false);
    expect(await run(rec)).toBeNull();
    // one take of the record button and three of «Armed» in Recordings › 2026-12-03
    expect(t.app.library.tracks).toHaveLength(4);
    const day = t.app.library.folderPath(['Recordings', '2026-12-03']);
    expect(t.app.library.tracks.filter((x) => x.folderId === day)).toHaveLength(3);
    expect(practice.on).toBe(false);
    expect(rec.input).toBe(RecInput.device);
    expect(new Set(rec.startedFrom)).toEqual(new Set(['microphone']));
    // «Armed» ends a take after the shortest pause
    expect(rec.arming?.silenceSeconds).toBe(1);
  });

  it('names a recording that is not FLAC with 24 bit', async () => {
    const rec = new InputRecorder();
    rec.bits = 16;
    await setUp(rec);
    // the recording of the record button, before the takes of «Armed»
    expect(await run(rec)).toMatch(/^«Recording .*» is not FLAC with 24 bit \(16\)$/);
  });

  it('names a missing microphone and a refused start', async () => {
    const rec = new InputRecorder();
    rec.sources.delete('microphone');
    await setUp(rec);
    expect(await run(rec)).toBe('no microphone source');
    const failing = new InputRecorder();
    t.recording.dispose();
    practice.dispose();
    clearInterval(ticking);
    failing.failWith = { code: WpRecCode.noInput, osStatus: 0, message: 'no device' };
    await setUp(failing);
    expect(await run(failing)).toBe('recording did not start: failed no device');
  });

  it('names an input the core refused', async () => {
    const rec = new InputRecorder();
    await setUp(rec);
    const r = await smokeRecording(t.app.controller, {
      recording: t.recording,
      practice,
      setInput: () => Promise.resolve(false),
      l: en,
    });
    expect(r).toBe('no artificial input');
  });
});

describe('#162 smoke test of the recording names each failing step', () => {
  const cases: [string, Odd, string | RegExp][] = [
    ['tone refused', { refuseInput: 2 }, 'no tone'],
    ['silence refused', { refuseInput: 3 }, 'no silence'],
    ['silent tone', { silentTone: true }, 'the tone came in as silence'],
    ['file lost', { lost: true }, 'recording not saved: saved'],
    ['«Armed» refused', { armFailsFrom: 1 }, '«Armed» did not switch on: failed'],
    ['second phase not armed', { armFailsFrom: 2 }, 'phase 2: not armed'],
    ['deaf', { deaf: true }, 'phase 1: no take started'],
    ['endless take', { endless: true }, 'phase 1: take not in Recordings › 2026-12-03'],
    ['armed takes not FLAC 24', { armedBits: 16 }, /is not FLAC with 24 bit \(16\)$/],
    ['refused microphone ignored', { denied: 'ignored' }, 'refused microphone: undefined'],
    ['refused only for the record button', { denied: 'plainOnly' }, 'refused microphone: «Armed» did not report it'],
  ];
  for (const [what, odd, expected] of cases) {
    it(what, async () => {
      const rec = new InputRecorder(odd);
      await setUp(rec);
      const r = await run(rec);
      if (typeof expected === 'string') expect(r).toBe(expected);
      else expect(r).toMatch(expected);
    });
  }

  it('a recording shorter than a second, and one of exactly a second', async () => {
    const short = new InputRecorder();
    await setUp(short, 0.5);
    expect(await run(short)).toBe('recording only 0.5 s');
    clearInterval(ticking);
    practice.dispose();
    t.recording.dispose();
    const second = new InputRecorder();
    await setUp(second, 1);
    expect(await run(second)).toBeNull();
  });

  it('a busy recording', async () => {
    const rec = new InputRecorder();
    await setUp(rec);
    t.recording.reserve({});
    expect(await run(rec)).toBe('recording did not start: busy ');
  });

  it('a fourth take in the folder of the day', async () => {
    const rec = new InputRecorder();
    await setUp(rec);
    // a title already in Recordings › 2026-12-03
    const old = await t.app.controller.importFiles([src('/x/old.wav')]);
    t.app.library.moveTracks(
      new Set([old.imported[0]!.id]),
      t.app.library.createFolder('2026-12-03', {
        parentId: t.app.library.createFolder('Recordings').id,
      }).id,
    );
    expect(await run(rec)).toBe('4 takes instead of 3');
  });
});
