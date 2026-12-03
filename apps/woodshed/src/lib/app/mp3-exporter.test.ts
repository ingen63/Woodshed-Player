// #141/AK7–AK14 (#176): the export of tracks as MP3 files with a fake encoder and a folder in memory, as the group
// «#141 TrackExporter» of app/test/export_test.dart. The real encoder is tested in the core (mp3_export_tests) and in
// the plugin tauri-audio; names, tag and frames in packages/storage.
import { WpCode } from '@woodshed/audio-web';
import { id3v2Tag, mp3Frames, readMetadata, type Track } from '@woodshed/storage';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ExportFolder } from '@woodshed/platform';
import { Mp3Exporter, problemOf, type Mp3Encode } from './mp3-exporter.ts';
import { eventually, loadedApp, sources, type TestApp } from './testing/test-app.ts';
import type { ExportProblem } from './track-export.ts';

/** Two MPEG frame headers with some bytes: what an MP3 file holds besides its tags. */
const frames = new Uint8Array([
  0xff,
  0xfb,
  0x90,
  0x00,
  ...Array<number>(20).fill(7),
  0xff,
  0xfb,
  0x90,
  0x00,
  ...Array<number>(20).fill(9),
]);
const id3v1 = (): number[] => [...'TAG'].map((c) => c.charCodeAt(0)).concat(Array<number>(125).fill(0x41));
const bytesOf = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));

/** A folder in memory: files by path, the folders that exist. */
class FakeFolder implements ExportFolder {
  readonly files = new Map<string, Uint8Array>();
  readonly folders = new Set<string>(['/out']);
  caseInsensitive = true;
  failRead = false;
  failWrite = false;
  readonly removed: string[] = [];

  #folderOf(path: string): string {
    return path.slice(0, path.lastIndexOf('/'));
  }

  async list(folder: string): Promise<string[]> {
    if (!this.folders.has(folder)) throw new Error('no folder');
    return [...this.files.keys()].filter((p) => this.#folderOf(p) === folder).map((p) => p.slice(folder.length + 1));
  }
  async read(path: string): Promise<Uint8Array> {
    const b = this.files.get(path);
    if (b === undefined || this.failRead) throw new Error('missing');
    return b;
  }
  async write(path: string, bytes: Uint8Array): Promise<void> {
    if (!this.folders.has(this.#folderOf(path))) throw new Error('no folder');
    if (this.failWrite) {
      this.files.set(path, bytes.slice(0, 1)); // half written
      throw new Error('disk full');
    }
    this.files.set(path, bytes);
  }
  async remove(path: string): Promise<void> {
    this.removed.push(path);
    if (path.endsWith('remove-fails')) throw new Error('busy');
    this.files.delete(path);
  }
  names(): string[] {
    return [...this.files.keys()].map((p) => p.slice(p.lastIndexOf('/') + 1));
  }
}

interface Setup {
  a: TestApp;
  out: FakeFolder;
  encoded: [string, string][];
  encodeCode: number;
  gate: Promise<void> | null;
  gateOpen: (() => void) | null;
  fetchOk: boolean;
  fetched: string[];
}

let s: Setup;

beforeEach(async () => {
  s = {
    a: await loadedApp(),
    out: new FakeFolder(),
    encoded: [],
    encodeCode: WpCode.ok,
    gate: null,
    gateOpen: null,
    fetchOk: true,
    fetched: [],
  };
});

const encode: Mp3Encode = async (input, output, o) => {
  s.encoded.push([input, output]);
  o.onProgress(0.5);
  if (s.gate !== null) {
    let open = false;
    await Promise.race([s.gate.then(() => (open = true)), o.cancel]);
    if (!open) {
      await s.out.write(output, new Uint8Array([1, 2, 3])); // half written
      return WpCode.cancelled;
    }
  }
  if (s.encodeCode === WpCode.ok) await s.out.write(output, frames);
  return s.encodeCode;
};

function exporter(o: { encode?: Mp3Encode; fetchAudio?: (t: Track) => Promise<boolean> } = {}): Mp3Exporter {
  return new Mp3Exporter({
    library: s.a.library,
    fetchAudio:
      o.fetchAudio ??
      (async (t) => {
        s.fetched.push(t.id);
        return s.fetchOk;
      }),
    encode: o.encode ?? encode,
    folder: s.out,
  });
}

async function add(name: string, bytes: number[]): Promise<Track> {
  sources.set(name, new Uint8Array(bytes));
  const r = await s.a.library.importFiles([name]);
  const t = r.imported[0];
  if (t === undefined) throw new Error(`not imported: ${name}`);
  return t;
}

const never = new Promise<void>(() => undefined);
const quiet = { cancel: never, progress: () => undefined };
const file = (name: string): Uint8Array => s.out.files.get(`/out/${name}`) ?? new Uint8Array();
const track = (t: Track): Track => s.a.library.track(t.id) as Track;

describe('#141 the MP3 export', () => {
  it('#141/AK9: an MP3 keeps its frames, the tag comes from the library', async () => {
    const t = await add('a.mp3', [...id3v2Tag({ title: 'Old', year: 1999 }), ...frames, ...id3v1()]);
    s.a.library.editMetadata(t.id, { title: 'Minor Swing', artist: 'Trio' });
    s.a.library.editYear(t.id, 1937);
    const r = await exporter().run([track(t)], '/out', quiet);
    expect(r).toEqual({ exported: ['Minor Swing - Trio - 1937.mp3'], failures: [], cancelled: false });
    expect(s.encoded).toEqual([]); // not encoded again
    const b = file('Minor Swing - Trio - 1937.mp3');
    expect(mp3Frames(b)).toEqual(frames);
    const m = readMetadata(b);
    expect([m.title, m.artist, m.year]).toEqual(['Minor Swing', 'Trio', 1937]);
  });

  it('#141/AK10: other formats are encoded, the tag goes in front, no part file stays', async () => {
    const t = await add('b.wav', bytesOf('RIFF....WAVE'));
    const r = await exporter().run([t], '/out', quiet);
    expect(r.exported).toEqual(['b.mp3']);
    expect(s.encoded).toEqual([[s.a.library.filePath(t), '/out/b.mp3.part']]);
    const b = file('b.mp3');
    expect(mp3Frames(b)).toEqual(frames);
    expect(readMetadata(b).title).toBe('b');
    expect(s.out.names()).toEqual(['b.mp3']);
  });

  it('#141/AK7: names taken in the folder or in the same export get a number; nothing is overwritten', async () => {
    const ts = [
      await add('x1.mp3', [...frames, 1]),
      await add('x2.mp3', [...frames, 2]),
      await add('x3.mp3', [...frames, 3]),
    ];
    for (const t of ts) s.a.library.editMetadata(t.id, { title: 'Same', artist: null });
    s.out.files.set('/out/same.MP3', new Uint8Array([0])); // the same name on macOS and Windows (#60)
    const r = await exporter().run(ts.map(track), '/out', quiet);
    expect(r.exported).toEqual(['Same (2).mp3', 'Same (3).mp3', 'Same (4).mp3']);
    expect(file('same.MP3')).toEqual(new Uint8Array([0]));
  });

  it('#141/AK7: where the case counts (Linux) another case is another name', async () => {
    s.out.caseInsensitive = false;
    const t = await add('y.mp3', [...frames, 1]);
    s.a.library.editMetadata(t.id, { title: 'Same', artist: null });
    s.out.files.set('/out/same.MP3', new Uint8Array([0]));
    s.out.files.set('/out/Same.mp3', new Uint8Array([0]));
    const r = await exporter().run([track(t)], '/out', quiet);
    expect(r.exported).toEqual(['Same (2).mp3']);
  });

  it('#141/AK11: tempo, loop and the other settings do not change the file', async () => {
    const t = await add('c.mp3', [...frames]);
    s.a.library.updateSettings(
      t.id,
      t.settings.copyWith({ speedEnabled: true, speed: 0.5, loopEnabled: true, loopStart: 0, loopEnd: 1 }),
    );
    await exporter().run([track(t)], '/out', quiet);
    expect(mp3Frames(file('c.mp3'))).toEqual(frames);
  });

  it('#141/AK12: cancel stops; files written before stay, a half-written one goes', async () => {
    const a = await add('d1.mp3', [...frames, 1]);
    const b = await add('d2.wav', bytesOf('RIFF1'));
    const c = await add('d3.wav', bytesOf('RIFF2'));
    s.gate = new Promise((r) => (s.gateOpen = r));
    let cancelNow: () => void = () => undefined;
    const cancel = new Promise<void>((r) => (cancelNow = r));
    const steps: [number, number, number][] = [];
    const running = exporter().run([a, b, c], '/out', { cancel, progress: (i, n, f) => steps.push([i, n, f]) });
    await eventually(() => s.encoded.length > 0, 'the second track is encoded');
    cancelNow();
    const r = await running;
    expect(r).toEqual({ exported: ['d1.mp3'], failures: [], cancelled: true });
    expect(s.encoded.length).toBe(1); // d3 not started
    expect(s.out.names()).toEqual(['d1.mp3']);
    expect(steps[0]).toEqual([0, 3, 0]);
    expect(steps).toContainEqual([1, 3, 0.5]);
    expect(steps.at(-1)?.[0]).toBe(1);
  });

  it('#141/AK12: cancelled before the start, nothing is exported', async () => {
    const a = await add('k1.mp3', [...frames, 1]);
    const b = await add('k2.mp3', [...frames, 2]);
    const steps: number[] = [];
    const r = await exporter().run([a, b], '/out', { cancel: Promise.resolve(), progress: (i) => steps.push(i) });
    expect(r).toEqual({ exported: [], failures: [], cancelled: true });
    expect(s.out.files.size).toBe(0);
    expect(steps).toEqual([]);
  });

  it('#141/AK12: a cancel while an MP3 is read stops before it is written', async () => {
    const a = await add('m1.mp3', [...frames, 1]);
    let cancelNow: () => void = () => undefined;
    const cancel = new Promise<void>((r) => (cancelNow = r));
    const read = s.a.library.readAudio.bind(s.a.library);
    s.a.library.readAudio = async (t) => {
      cancelNow();
      await cancel;
      return read(t);
    };
    const r = await exporter().run([a], '/out', { cancel, progress: () => undefined });
    expect(r).toEqual({ exported: [], failures: [], cancelled: true });
    expect(s.out.files.size).toBe(0);
  });

  it('#141/AK12: progress per track and at the end', async () => {
    const a = await add('p1.mp3', [...frames, 1]);
    const b = await add('p2.wav', bytesOf('RIFF3'));
    const steps: [number, number, number][] = [];
    await exporter().run([a, b], '/out', { cancel: never, progress: (i, n, f) => steps.push([i, n, f]) });
    expect(steps).toEqual([
      [0, 2, 0],
      [1, 2, 0],
      [1, 2, 0.5],
      [2, 2, 0],
    ]);
  });

  it('#141/AK13: a failing track is named, the others are exported', async () => {
    const a = await add('e1.wav', bytesOf('RIFF4'));
    const b = await add('e2.mp3', [...frames, 5]);
    const cases: [number, ExportProblem][] = [
      [WpCode.unsupportedFormat, 'format'],
      [WpCode.fileNotFound, 'format'],
      [WpCode.unsupportedSampleRate, 'format'],
      [WpCode.fileUnreadable, 'format'],
      [WpCode.encoderUnavailable, 'encoderMissing'],
      [WpCode.fileUnwritable, 'write'],
      [WpCode.outOfMemory, 'failed'],
    ];
    for (const [code, problem] of cases) {
      s.encodeCode = code;
      s.out.files.clear();
      const r = await exporter().run([a, b], '/out', quiet);
      expect(
        r.failures.map((f) => [f.track.id, f.problem]),
        String(code),
      ).toEqual([[a.id, problem]]);
      expect(r.exported).toEqual(['e2.mp3']);
      expect(r.cancelled).toBe(false);
      expect(s.out.files.has('/out/e1.mp3.part')).toBe(false);
    }
    for (const [code, problem] of cases) expect(problemOf(code)).toBe(problem);
  });

  it('#141/AK13: an encoder that throws, an MP3 without frames, an unwritable folder', async () => {
    const a = await add('f1.wav', bytesOf('RIFF6'));
    const b = await add('f2.mp3', [...id3v2Tag({ title: 'only a tag' })]);
    const throwing = exporter({
      encode: async (_i, o) => {
        await s.out.write(o, new Uint8Array([1, 2])); // half written, then a failure
        throw new Error('x');
      },
    });
    const r = await throwing.run([a, b], '/out', quiet);
    expect(r.failures.map((f) => f.problem)).toEqual(['failed', 'format']);
    expect(s.out.files.size).toBe(0); // no part file stays
    const r2 = await exporter().run([track(b)], '/out/missing', quiet);
    expect(r2.failures.map((f) => f.problem)).toEqual(['write']);
    const c = await add('f3.mp3', [...frames, 8]);
    const r3 = await exporter().run([c], '/out/missing', quiet);
    expect(r3.failures.map((f) => f.problem)).toEqual(['write']);
  });

  it('#141/AK13: a file that cannot be written goes; an encoded file that cannot be read back fails as write', async () => {
    const a = await add('w1.mp3', [...frames, 1]);
    s.out.failWrite = true;
    const r = await exporter().run([a], '/out', quiet);
    expect(r.failures.map((f) => f.problem)).toEqual(['write']);
    expect(s.out.files.size).toBe(0);
    expect(s.out.removed).toEqual(['/out/w1.mp3']);
    s.out.failWrite = false;
    s.out.failRead = true;
    const b = await add('w2.wav', bytesOf('RIFF7'));
    const r2 = await exporter().run([b], '/out', quiet);
    expect(r2.failures.map((f) => f.problem)).toEqual(['write']);
    expect(s.out.files.size).toBe(0);
  });

  it('#141/AK13: an MP3 whose file cannot be read is a format problem', async () => {
    const a = await add('r.mp3', [...frames, 1]);
    s.a.library.readAudio = () => Promise.reject(new Error('gone'));
    const r = await exporter().run([a], '/out', quiet);
    expect(r.failures.map((f) => f.problem)).toEqual(['format']);
  });

  it('a part file that cannot be removed does not stop the export', async () => {
    const a = await add('remove-fails.wav', bytesOf('RIFF8'));
    s.encodeCode = WpCode.unsupportedFormat;
    const r = await exporter({
      encode: async () => WpCode.unsupportedFormat,
    }).run([a], '/out', quiet);
    expect(r.failures.map((f) => f.problem)).toEqual(['format']);
  });

  it('#141/AK14: a track only in the cloud is loaded first; failing that, it fails', async () => {
    const a = await add('g1.mp3', [...frames, 9]);
    await s.a.library.setKeepOffline(new Set(), true);
    await s.a.library.setCacheLimit(1);
    expect(await s.a.library.trimCache({ inCloud: () => true })).toEqual([a.id]);
    s.fetchOk = false;
    const r = await exporter().run([a], '/out', quiet);
    expect(s.fetched).toEqual([a.id]);
    expect(r.failures.map((f) => f.problem)).toEqual(['notLoaded']);
    expect(s.out.files.size).toBe(0);
    // loaded: the file is back and exported
    const ok = exporter({ fetchAudio: (t) => s.a.library.addAudio(t.id, new Uint8Array([...frames, 9])) });
    const r2 = await ok.run([a], '/out', quiet);
    expect(r2.exported).toEqual(['g1.mp3']);
  });

  it('a track on this device is not loaded again', async () => {
    const a = await add('h.mp3', [...frames]);
    await exporter().run([a], '/out', quiet);
    expect(s.fetched).toEqual([]);
  });
});
