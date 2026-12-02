// Ported from app/test/library_year_test.dart (#141/AK1–AK3, #140/AK12a): the year in the library: from the tag on
// import, set by the command line, read once for the tracks already there. In memory, never the real library.
import { MemoryFileStore } from '@woodshed/platform';
import { beforeEach, describe, expect, it } from 'vitest';
import { DeviceSettings } from './device-settings.ts';
import { Library } from './library.ts';
import { bytes, text as decoded } from './testing/library-harness.ts';
import { id3, text } from './testing/metadata-files.ts';
import { Random } from './testing/random.ts';
import type { Track } from './track.ts';

const tagged = (year: string, title = 'Getaggt') =>
  id3(3, [
    ['TIT2', text(0, title)],
    ['TYER', text(0, year)],
  ]);

let sourceFiles = new Map<string, Uint8Array>();
const source = (name: string) => {
  sourceFiles.set(`/quelle/${name}`, bytes(`audio ${name}`));
  return `/quelle/${name}`;
};
const taggedSource = (name: string, year: string) => {
  sourceFiles.set(`/quelle/${name}`, new Uint8Array([...tagged(year, name), ...bytes(name)]));
  return `/quelle/${name}`;
};

function lib(store: MemoryFileStore, random: Random | undefined = new Random(1)): Library {
  return new Library(store, {
    probe: () => 2.5,
    readSource: async (s) => sourceFiles.get(s) ?? null,
    saveDelay: 0,
    ...(random === undefined ? {} : { random }),
  });
}

async function loaded(store = new MemoryFileStore()): Promise<Library> {
  const l = lib(store);
  await l.load();
  return l;
}

const store = (l: Library) => l.store as MemoryFileStore;

async function imported(l: Library, path: string): Promise<Track> {
  const r = await l.importFiles([path]);
  expect(r.imported).toHaveLength(1);
  return r.imported[0] as Track;
}

beforeEach(() => {
  sourceFiles = new Map();
});

it('#141/AK2 an imported MP3 takes the year from its tag', async () => {
  const l = await loaded();
  const t = await imported(l, taggedSource('a.mp3', '1937'));
  expect(t.year).toBe(1937);
  const again = await loaded(store(l));
  expect(again.tracks[0]?.year).toBe(1937);
});

it('#141/AK2 without a year in the tag it stays empty', async () => {
  const l = await loaded();
  expect((await imported(l, source('b.mp3'))).year).toBeNull();
});

describe('#140/AK12a editYear', () => {
  it('sets, keeps and clears the year', async () => {
    const l = await loaded();
    const t = await imported(l, source('c.mp3'));
    expect(l.editYear(t.id, 1937)).toBe(true);
    expect(l.track(t.id)?.year).toBe(1937);
    expect((await loaded(store(l))).track(t.id)?.year).toBe(1937);
    expect(l.editYear(t.id, 1937)).toBe(true);
    expect(l.editYear(t.id, null)).toBe(true);
    expect(l.track(t.id)?.year).toBeNull();
  });

  it('refuses an unknown track and a year that is not four digits', async () => {
    const l = await loaded();
    const t = await imported(l, source('d.mp3'));
    expect(l.editYear('f'.repeat(64), 1937)).toBe(false);
    expect(l.editYear(t.id, 0)).toBe(false);
    expect(l.editYear(t.id, 10000)).toBe(false);
    expect(l.editYear(t.id, 1)).toBe(true);
    expect(l.editYear(t.id, 9999)).toBe(true);
    expect(l.track(t.id)?.year).toBe(9999);
  });

  it('notifies listeners only on a change', async () => {
    const l = await loaded();
    const t = await imported(l, source('e.mp3'));
    let calls = 0;
    l.addListener(() => calls++);
    l.editYear(t.id, 1937);
    expect(calls).toBe(1);
    l.editYear(t.id, 1937);
    expect(calls).toBe(1);
  });
});

/** Counts the audio files read and can hold the next read back until `gate` resolves. */
class CountingStore extends MemoryFileStore {
  readonly reads: string[] = [];
  gate: Promise<void> | null = null;
  onRead: (() => void) | null = null;

  override async read(name: string): Promise<Uint8Array | null> {
    if (name.startsWith('Tracks/')) {
      this.reads.push(name);
      this.onRead?.();
      if (this.gate !== null) await this.gate;
    }
    return super.read(name);
  }
}

describe('#141/AK3 fillYears', () => {
  /** A library whose tracks were imported before the year existed: the stored files carry a tag now. */
  async function older(base = new MemoryFileStore()): Promise<[Library, string, string]> {
    const l = await loaded(base);
    const a = await imported(l, source('a.mp3'));
    const b = await imported(l, source('b.mp3'));
    base.files.set(Library.trackName(a.fileName), tagged('1937'));
    base.files.set(Library.trackName(b.fileName), tagged('1941'));
    return [l, a.id, b.id];
  }

  it('reads the year of tracks without one, once per device', async () => {
    const [l, a, b] = await older();
    expect(await l.fillYears()).toBe(2);
    expect(l.track(a)?.year).toBe(1937);
    expect(l.track(b)?.year).toBe(1941);
    const again = await loaded(store(l));
    expect(again.track(a)?.year).toBe(1937);
    // the second start reads nothing
    store(l).files.set(Library.trackName(again.track(a)!.fileName), tagged('1999'));
    again.editYear(a, null);
    expect(await again.fillYears()).toBe(0);
    expect(again.track(a)?.year).toBeNull();
  });

  it('a year set already stays', async () => {
    const [l, a, b] = await older();
    l.editYear(a, 1950);
    expect(await l.fillYears()).toBe(1);
    expect(l.track(a)?.year).toBe(1950);
    expect(l.track(b)?.year).toBe(1941);
  });

  it('skips tracks whose file is not on this device', async () => {
    const [l, a, b] = await older();
    // the file of a was removed from the cache (#39): the track stays, its file is not here
    await l.setKeepOffline(new Set([b]), true);
    await l.setCacheLimit(1);
    expect(await l.trimCache({ inCloud: () => true })).toEqual([a]);
    expect(l.hasFile(a)).toBe(false);
    expect(await l.fillYears()).toBe(1);
    expect(l.track(a)?.year).toBeNull();
    expect(l.track(b)?.year).toBe(1941);
  });

  /** `older` with a store that counts reads, loaded anew. */
  async function counted(): Promise<[Library, CountingStore, string, string]> {
    const base = new CountingStore();
    const [, a, b] = await older(base);
    const again = lib(base, undefined);
    await again.load();
    base.reads.length = 0;
    return [again, base, a, b];
  }

  it('a track with a year is not read, and listeners hear of the change once', async () => {
    const [l, s, a, b] = await counted();
    l.editYear(a, 1950);
    let calls = 0;
    l.addListener(() => calls++);
    expect(await l.fillYears()).toBe(1);
    expect(s.reads).toEqual([`Tracks/${l.track(b)!.fileName}`]);
    expect(calls).toBe(1);
  });

  it('a year set while the file is read stays', async () => {
    const [l, s, a, b] = await counted();
    let open: () => void = () => undefined;
    s.gate = new Promise((resolve) => (open = resolve));
    s.onRead = () => {
      // the user sets the year of a while its file is read
      if (s.reads.length === 1) l.editYear(a, 1950);
    };
    const running = l.fillYears();
    await Promise.resolve();
    open();
    expect(await running).toBe(1);
    expect(l.track(a)?.year).toBe(1950);
    expect(l.track(b)?.year).toBe(1941);
  });

  it('nothing to read still marks the device and does not save', async () => {
    const l = await loaded();
    await l.importFiles([source('x.mp3')]);
    let calls = 0;
    l.addListener(() => calls++);
    expect(await l.fillYears()).toBe(0);
    expect(calls).toBe(0);
    expect(decoded(store(l).files.get(DeviceSettings.fileName))).toContain('"yearsRead":true');
  });
});
