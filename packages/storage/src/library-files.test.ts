// Ported from the library groups of app/test/track_edit_test.dart (#24), app/test/file_store_test.dart (#35) and
// app/test/appearance_parse_test.dart (#149). Stores in memory only, never the real library; the file system of the
// desktop is modelled by a store that has local paths.
import { MemoryFileStore } from '@woodshed/platform';
import { beforeEach, describe, expect, it } from 'vitest';
import { Library } from './library.ts';
import { readMetadata } from './metadata.ts';
import type { Json } from './stamps.ts';
import { bytes, text } from './testing/library-harness.ts';
import { id3, text as textFrame } from './testing/metadata-files.ts';
import { Random } from './testing/random.ts';
import { Appearance, type Track } from './track.ts';

/** SHA-256 of «abc» (FIPS 180-2, appendix B.1). */
const abcHash = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

/** Root of the desktop library in [DesktopStore]. */
const base = '/lib';

/** A store as on the desktop: every file has a device-local path below [base]. */
class DesktopStore extends MemoryFileStore {
  override localPath(name = ''): string | null {
    return `${base}/${name}`;
  }
  override locate(name: string): string {
    return `${base}/${name}`;
  }
}

const sources = new Map<string, Uint8Array>();

/** A library as on the desktop: sources are read by path. */
function desktop(store: MemoryFileStore = new DesktopStore()): Library {
  return new Library(store, {
    probe: () => 2.5,
    readSource: async (s) => sources.get(s) ?? null,
    saveDelay: 0,
    random: new Random(7),
  });
}

/** A library as in the browser: the file picker hands out keys whose bytes are fetched once. */
class WebLike {
  readonly picked = new Map<string, Uint8Array>();
  readonly library: Library;
  constructor(readonly store: MemoryFileStore = new MemoryFileStore()) {
    this.library = new Library(store, {
      // only the core knows the duration, when loading
      probe: () => null,
      readSource: async (key) => {
        const b = this.picked.get(key) ?? null;
        this.picked.delete(key);
        return b;
      },
      saveDelay: 0,
      random: new Random(5),
    });
  }

  pick(name: string, contents: string): string {
    const key = `web:${this.picked.size + 1}/${name}`;
    this.picked.set(key, bytes(contents));
    return key;
  }
}

/** A source with ID3 tags (title «Tag title», artist «Tag artist»). */
function taggedSource(): string {
  sources.set(
    'src/tagged.mp3',
    id3(3, [
      ['TIT2', textFrame(0, 'Tag title')],
      ['TPE1', textFrame(0, 'Tag artist')],
    ]),
  );
  return 'src/tagged.mp3';
}

function source(name: string, contents: string): string {
  sources.set(`src/${name}`, bytes(contents));
  return `src/${name}`;
}

/** Shared values of track `id` in library.json (format 2, #36). */
function indexTrack(store: MemoryFileStore, id: string): { [k: string]: Json } {
  const j = JSON.parse(text(store.files.get(Library.indexName))) as { tracks: { [id: string]: { values: object } } };
  return j.tracks[id]?.values as { [k: string]: Json };
}

async function loaded(store?: MemoryFileStore): Promise<Library> {
  const l = desktop(store);
  await l.load();
  return l;
}

async function importOne(l: Library, s: string): Promise<Track> {
  const r = await l.importFiles([s]);
  expect(r.imported).toHaveLength(1);
  return r.imported[0] as Track;
}

beforeEach(() => sources.clear());

describe('#24 library', () => {
  it('#24/AK2 change title and artist', async () => {
    const l = await loaded();
    const t = await importOne(l, taggedSource());
    let notified = 0;
    l.addListener(() => notified++);
    expect(l.editMetadata(t.id, { title: '  New title ', artist: ' New artist ' })).toBe(true);
    expect(l.track(t.id)?.title).toBe('New title');
    expect(l.track(t.id)?.artist).toBe('New artist');
    expect(notified).toBeGreaterThan(0);
  });

  it('#24/AK3 saved in library.json and kept after reload', async () => {
    const store = new DesktopStore();
    const l = await loaded(store);
    const t = await importOne(l, taggedSource());
    l.editMetadata(t.id, { title: 'New title', artist: 'New artist' });
    await l.save();
    const json = indexTrack(store, t.id);
    expect(json['title']).toBe('New title');
    expect(json['artist']).toBe('New artist');

    const again = await loaded(store);
    expect(again.track(t.id)?.title).toBe('New title');
    expect(again.track(t.id)?.artist).toBe('New artist');
  });

  it('#24/AK3 also in the browser store (OPFS model)', async () => {
    const store = new MemoryFileStore();
    store.files.set('picked', sources.get(taggedSource()) as Uint8Array);
    const web = () =>
      new Library(store, { probe: () => null, readSource: async (s) => store.files.get(s) ?? null, saveDelay: 0 });
    const w = web();
    await w.load();
    const t = await importOne(w, 'picked');
    w.editMetadata(t.id, { title: 'Web title', artist: '' });
    await w.save();
    const again = web();
    await again.load();
    expect(again.track(t.id)?.title).toBe('Web title');
    expect(again.track(t.id)?.artist).toBeNull();
  });

  it('#24/AK4 audio file, tags and contentHash unchanged', async () => {
    const store = new DesktopStore();
    const l = await loaded(store);
    const t = await importOne(l, taggedSource());
    const name = Library.trackName(t.fileName);
    const before = store.files.get(name);
    l.editMetadata(t.id, { title: 'New title', artist: 'New artist' });
    await l.save();
    // the same bytes object: the file was not written again
    expect(store.files.get(name)).toBe(before);
    const tags = readMetadata(store.files.get(name) as Uint8Array);
    expect(tags.title).toBe('Tag title');
    expect(tags.artist).toBe('Tag artist');
    expect(l.track(t.id)?.contentHash).toBe(t.contentHash);
    expect(indexTrack(store, t.id)['title']).toBe('New title');
    expect(l.track(t.id)?.fileName).toBe(t.fileName);
  });

  it('#24/AK5 blank title rejected, blank artist allowed', async () => {
    const store = new DesktopStore();
    const l = await loaded(store);
    const t = await importOne(l, taggedSource());
    expect(l.editMetadata(t.id, { title: '   ', artist: 'X' })).toBe(false);
    expect(l.editMetadata(t.id, { title: '', artist: 'X' })).toBe(false);
    expect(l.track(t.id)?.title).toBe('Tag title');
    expect(l.track(t.id)?.artist).toBe('Tag artist');

    expect(l.editMetadata(t.id, { title: 'Only title', artist: '  ' })).toBe(true);
    expect(l.track(t.id)?.artist).toBeNull();
    await l.save();
    // #36: a removed artist is a stamped null, so the removal wins over older values when merging.
    expect(indexTrack(store, t.id)['artist']).toBeNull();
  });

  it('#24/AK6 alphabetical sorting uses the new title', async () => {
    const l = await loaded();
    const a = await importOne(l, source('Alpha.mp3', 'audio Alpha'));
    await importOne(l, source('Beta.mp3', 'audio Beta'));
    await importOne(l, source('Gamma.mp3', 'audio Gamma'));
    l.sortOrder = 'alphabetical';
    expect(l.sortedTracks.map((t) => t.title)).toEqual(['Alpha', 'Beta', 'Gamma']);
    l.editMetadata(a.id, { title: 'Zulu', artist: null });
    expect(l.sortedTracks.map((t) => t.title)).toEqual(['Beta', 'Gamma', 'Zulu']);
  });
});

describe('#35/AK1 the library works with any FileStore', () => {
  it('library works with any FileStore', async () => {
    const w = new WebLike();
    await w.library.load();
    const t = await importOne(w.library, w.pick('a.mp3', 'eins'));
    expect([...w.store.files.keys()]).toContain(`Tracks/${t.fileName}`);
    expect([...w.store.files.keys()]).toContain('library.json');
  });
});

describe('#35/AK2 tracks identified by SHA-256, the same file stored once', () => {
  it('import stores the content hash', async () => {
    const store = new DesktopStore();
    const l = await loaded(store);
    const t = await importOne(l, source('a.mp3', 'abc'));
    expect(t.contentHash).toBe(abcHash);
    // #36: the hash is the ID
    expect(t.id).toBe(abcHash);
    expect(l.trackWithHash(abcHash)?.id).toBe(t.id);
    const json = indexTrack(store, abcHash);
    expect(json['fileName']).toBe(`${abcHash}.mp3`);
  });

  it('same contents under another name: no second file', async () => {
    const store = new DesktopStore();
    const l = await loaded(store);
    const first = await importOne(l, source('a.mp3', 'abc'));
    const r = await l.importFiles([
      source('kopie.mp3', 'abc'),
      source('anders.mp3', 'xyz'),
      // duplicate within the same import
      source('nochmal.mp3', 'xyz'),
    ]);
    expect(r.imported.map((t) => t.originalFileName)).toEqual(['anders.mp3']);
    expect(r.duplicates.map((t) => t.id)).toEqual([first.id, r.imported[0]?.id]);
    expect(r.failed).toEqual([]);
    expect(l.tracks).toHaveLength(2);
    expect([...store.files.keys()].filter((k) => k.startsWith('Tracks/'))).toHaveLength(2);
  });
});

describe('#35/AK3 the web file picker adds tracks permanently', () => {
  it('import lands in storage and survives a reload', async () => {
    const w = new WebLike();
    await w.library.load();
    const t = await importOne(w.library, w.pick('Etüde in G.mp3', 'ton'));
    expect(t.title).toBe('Etüde in G');
    // duration known only when loading
    expect(t.duration).toBe(0);
    // picked bytes were taken
    expect(w.picked.size).toBe(0);
    expect(w.library.filePath(t)).toBe(`Tracks/${t.fileName}`);
    // no path in the browser
    expect(w.library.localPath(t)).toBeNull();
    expect(w.store.files.get(`Tracks/${t.fileName}`)).toEqual(bytes('ton'));

    // «Reload»: fresh library on the same storage.
    const again = new WebLike(w.store);
    await again.library.load();
    expect(again.library.tracks.map((x) => x.id)).toEqual([t.id]);
    expect(again.library.tracks[0]?.contentHash).toBe(t.contentHash);
  });

  it('folders, settings and deletion are persisted', async () => {
    const w = new WebLike();
    await w.library.load();
    const t = await importOne(w.library, w.pick('a.mp3', 'a'));
    const f = w.library.createFolder('Übungen');
    w.library.moveTracks(new Set([t.id]), f.id);
    w.library.updateSettings(t.id, t.settings.copyWith({ speed: 0.75 }));
    const again = new WebLike(w.store);
    await again.library.load();
    expect(again.library.track(t.id)?.folderId).toBe(f.id);
    expect(again.library.track(t.id)?.settings.speed).toBe(0.75);
    again.library.delete(new Set([t.id]));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect([...w.store.files.keys()]).not.toContain(`Tracks/${t.fileName}`);
  });

  it('missing picked file is reported', async () => {
    const w = new WebLike();
    await w.library.load();
    const r = await w.library.importFiles(['web:9/weg.mp3']);
    expect(r.failed).toEqual(['weg.mp3']);
    expect(w.library.tracks).toHaveLength(0);
  });
});

describe('#35/AK4 desktop: path is device-local, old libraries open unchanged', () => {
  it('path only as device-local extra information', async () => {
    const store = new DesktopStore();
    const l = await loaded(store);
    const t = await importOne(l, source('a.mp3', 'abc'));
    expect(l.localPath(t)).toBe(`${base}/Tracks/${t.fileName}`);
    expect(l.filePath(t)).toBe(l.localPath(t));
    const saved = text(store.files.get(Library.indexName));
    expect(saved).not.toContain(base.replaceAll('/', '\\/'));
    expect(saved).not.toContain(`${base}/`);
  });

  it('no library: nothing is created until saving', async () => {
    const store = new DesktopStore();
    const l = await loaded(store);
    expect(l.tracks).toHaveLength(0);
    expect(store.files.has(Library.indexName)).toBe(false);
  });
});

describe('#149 the saved appearance as a plain value', () => {
  it('#149/AK1 the default appearance is dark', () => {
    expect(Appearance.standard).toBe('dark');
  });

  it('#149/AK2 missing, unknown or wrongly typed values mean dark', () => {
    for (const v of [null, undefined, 42, '', 'sepia', 'DARK', 'System']) {
      expect(Appearance.parse(v), String(v)).toBe('dark');
    }
  });

  it('#149/AK3 #149/AK4 every saved value is read back as it is, System too', () => {
    for (const a of Appearance.values) expect(Appearance.parse(a)).toBe(a);
  });
});
