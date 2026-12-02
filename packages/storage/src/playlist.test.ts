// Ported from app/test/playlist_test.dart (#114): playlists next to folders, libraries in memory with generated audio
// bytes; never the real library. The cases between devices through the cloud (CloudSync) follow with the sync engine
// (M10, @woodshed/sync).
import { MemoryFileStore } from '@woodshed/platform';
import { beforeEach, describe, expect, it } from 'vitest';
import { DeviceSettings } from './device-settings.ts';
import { Library } from './library.ts';
import { Hlc, SharedState, StampedRecord, type Json } from './stamps.ts';
import { bytes, text } from './testing/library-harness.ts';
import { Random } from './testing/random.ts';
import { Playlist } from './track.ts';

let clock = new Date(Date.UTC(2026, 10, 1));
const sources = new Map<string, Uint8Array>();
const DAY = 86_400_000;

/** One device: its own library in memory. */
class Device {
  readonly library: Library;
  constructor(
    readonly seed: number,
    readonly store = new MemoryFileStore(),
  ) {
    this.library = this.open();
  }

  open(): Library {
    return new Library(this.store, {
      probe: () => 2.5,
      readSource: async (s) => sources.get(s) ?? null,
      now: () => (clock = new Date(clock.getTime() + 1000)),
      saveDelay: 0,
      random: new Random(this.seed),
    });
  }

  async add(name: string): Promise<string> {
    if (!sources.has(name)) sources.set(name, bytes(`audio ${name}`));
    const r = await this.library.importFiles([name]);
    const all = [...r.imported, ...r.duplicates];
    expect(all).toHaveLength(1);
    return all[0]!.id;
  }

  titles(playlistId: string): string[] {
    return this.library.playlistTracks(playlistId).map((t) => t.title);
  }

  get saved(): { [key: string]: Json } {
    return JSON.parse(text(this.store.files.get(Library.indexName))) as { [key: string]: Json };
  }
}

async function device(seed: number): Promise<Device> {
  const d = new Device(seed);
  await d.library.load();
  return d;
}

beforeEach(() => {
  clock = new Date(Date.UTC(2026, 10, 1));
  sources.clear();
});

describe('#114 playlists in the library', () => {
  it('#114/AK1 create, rename and delete a playlist; its tracks stay in the library', async () => {
    const a = await device(1);
    const x = await a.add('Bossa.mp3');
    const p = a.library.createPlaylist('  Band  ');
    expect(a.library.playlists.map((q) => q.name)).toEqual(['Band']);
    expect(a.library.createPlaylist(' ', { fallback: 'New' }).name).toBe('New');
    a.library.addToPlaylist(p.id, [x]);
    a.library.renamePlaylist(p.id, 'Konzert');
    a.library.renamePlaylist(p.id, '   '); // blank keeps the name
    expect(a.library.playlist(p.id)?.name).toBe('Konzert');
    a.library.deletePlaylist(p.id);
    expect(a.library.playlist(p.id)).toBeNull();
    expect(a.library.playlists.map((q) => q.name)).toEqual(['New']);
    expect(a.library.track(x)).not.toBeNull();
    expect(a.library.state.playlists.get(p.id)?.alive).toBe(false);
  });

  it('#114/AK2 add tracks to a playlist and remove them; they stay in the library', async () => {
    const a = await device(1);
    const x = await a.add('Bossa.mp3');
    const y = await a.add('Zebra.mp3');
    const p = a.library.createPlaylist('Band');
    a.library.addToPlaylist(p.id, [x, y, 'unknown']);
    expect(a.titles(p.id)).toEqual(['Bossa', 'Zebra']);
    a.library.addToPlaylist(p.id, [y], { at: 0 });
    expect(a.titles(p.id)).toEqual(['Zebra', 'Bossa', 'Zebra']);
    a.library.removeFromPlaylist(p.id, 1);
    a.library.removeFromPlaylist(p.id, 7); // no such row
    expect(a.titles(p.id)).toEqual(['Zebra', 'Zebra']);
    expect(a.library.tracks).toHaveLength(2);
  });

  it('#114/AK3 the same track in several playlists and several times in one, one file', async () => {
    const a = await device(1);
    const x = await a.add('Bossa.mp3');
    const p = a.library.createPlaylist('Band');
    const q = a.library.createPlaylist('Solo');
    a.library.addToPlaylist(p.id, [x, x]);
    a.library.addToPlaylist(p.id, [x]);
    a.library.addToPlaylist(q.id, [x]);
    expect(a.titles(p.id)).toEqual(['Bossa', 'Bossa', 'Bossa']);
    expect(a.titles(q.id)).toEqual(['Bossa']);
    expect([...a.store.files.keys()].filter((k) => k.startsWith('Tracks/'))).toHaveLength(1);
  });

  it('#114/AK4 the order changes by moving rows and is kept after a restart', async () => {
    const a = await device(1);
    const ids: string[] = [];
    for (const n of ['A.mp3', 'B.mp3', 'C.mp3']) ids.push(await a.add(n));
    const p = a.library.createPlaylist('Band');
    a.library.addToPlaylist(p.id, ids);
    a.library.movePlaylistEntry(p.id, 0, 3); // A to the end
    expect(a.titles(p.id)).toEqual(['B', 'C', 'A']);
    a.library.movePlaylistEntry(p.id, 2, 0); // A back to the front
    a.library.movePlaylistEntry(p.id, 1, 3); // B to the end
    a.library.movePlaylistEntry(p.id, 5, 0); // no such row
    expect(a.titles(p.id)).toEqual(['A', 'C', 'B']);
    const again = a.open();
    await again.load();
    expect(again.playlistTracks(p.id).map((t) => t.title)).toEqual(['A', 'C', 'B']);
  });

  it('#114/AK7 a track deleted from the library leaves every playlist', async () => {
    const a = await device(1);
    const x = await a.add('Bossa.mp3');
    const y = await a.add('Zebra.mp3');
    const p = a.library.createPlaylist('Band');
    const q = a.library.createPlaylist('Solo');
    a.library.addToPlaylist(p.id, [x, y, x]);
    a.library.addToPlaylist(q.id, [x]);
    a.library.delete(new Set([x]));
    expect(a.titles(p.id)).toEqual(['Zebra']);
    expect(a.titles(q.id)).toEqual([]);
    expect(a.library.playlist(p.id)?.entries).toEqual([y]);
  });

  it('#114/AK8 playlists are stored in library.json and read again', async () => {
    const a = await device(1);
    const x = await a.add('Bossa.mp3');
    const p = a.library.createPlaylist('Band');
    a.library.addToPlaylist(p.id, [x]);
    const json = a.saved as { playlists: { [id: string]: { values: Json } }; formatVersion: Json };
    expect(json.playlists[p.id]?.values).toEqual({ name: 'Band', shared: true, entries: [x] });
    expect(json.formatVersion).toBe(SharedState.formatVersion);
    const again = a.open();
    await again.load();
    expect(again.playlists.map((q) => q.name)).toEqual(['Band']);
  });

  it('#114/AK8 a library.json without playlists (before #114) loads and is written as before', async () => {
    const a = await device(1);
    await a.add('Bossa.mp3');
    expect(Object.hasOwn(a.saved, 'playlists')).toBe(false);
    expect(a.library.playlists).toEqual([]);
  });

  it('#114/AK9 a new playlist is shared; it can be kept on this device only', async () => {
    const a = await device(1);
    const p = a.library.createPlaylist('Band');
    expect(a.library.playlist(p.id)?.shared).toBe(true);
    const x = await a.add('Bossa.mp3');
    a.library.addToPlaylist(p.id, [x, x]);
    const local = a.library.setPlaylistShared(p.id, false);
    expect(a.library.playlist(local)?.shared).toBe(false);
    expect(a.library.playlists.map((q) => q.name)).toEqual(['Band']);
    expect(a.titles(local)).toEqual(['Bossa', 'Bossa']);
    expect(a.library.setPlaylistShared(local, false)).toBe(local); // no change
    expect(a.library.setPlaylistShared('unknown', true)).toBe('unknown');
    const again = a.open();
    await again.load();
    expect(again.playlist(local)?.shared).toBe(false);
    expect(a.library.setPlaylistShared(local, true)).toBe(local);
    expect(a.library.playlist(local)?.shared).toBe(true);
  });

  it('#114/AK2, AK4 the first and the last row, and a row moved onto itself', async () => {
    const a = await device(1);
    const ids: string[] = [];
    for (const n of ['A.mp3', 'B.mp3', 'C.mp3']) ids.push(await a.add(n));
    const p = a.library.createPlaylist('Band');
    a.library.addToPlaylist(p.id, ids);
    a.library.movePlaylistEntry(p.id, 0, 2); // before the last row
    expect(a.titles(p.id)).toEqual(['B', 'A', 'C']);
    a.library.movePlaylistEntry(p.id, 1, 1); // onto itself
    a.library.movePlaylistEntry(p.id, 1, 2); // just after itself
    expect(a.titles(p.id)).toEqual(['B', 'A', 'C']);
    a.library.movePlaylistEntry(p.id, -1, 0);
    expect(a.titles(p.id)).toEqual(['B', 'A', 'C']);
    a.library.removeFromPlaylist(p.id, 0);
    a.library.removeFromPlaylist(p.id, -1);
    a.library.removeFromPlaylist(p.id, 2);
    expect(a.titles(p.id)).toEqual(['A', 'C']);
    a.library.addToPlaylist(p.id, [ids[1]!], { at: -3 });
    a.library.addToPlaylist(p.id, [ids[1]!], { at: 99 });
    expect(a.titles(p.id)).toEqual(['B', 'A', 'C', 'B']);
    a.library.addToPlaylist('unknown', [ids[0]!]);
    a.library.removeFromPlaylist('unknown', 0);
    expect(a.library.playlistTracks('unknown')).toEqual([]);
  });

  it('#114 every change of a playlist tells the listeners and is saved; no change, no message', async () => {
    const a = await device(1);
    const x = await a.add('Bossa.mp3');
    let notified = 0;
    a.library.addListener(() => notified++);
    const saved = () => text(a.store.files.get(Library.indexName));
    const p = a.library.createPlaylist('Band');
    expect(notified).toBe(1);
    expect(saved()).toContain('Band');
    a.library.renamePlaylist(p.id, 'Konzert');
    expect(notified).toBe(2);
    expect(saved()).toContain('Konzert');
    a.library.renamePlaylist(p.id, 'Konzert');
    a.library.renamePlaylist('unknown', 'X');
    expect(notified).toBe(2);
    a.library.addToPlaylist(p.id, [x]);
    expect(notified).toBe(3);
    const local = a.library.setPlaylistShared(p.id, false);
    expect(notified).toBe(4);
    expect(saved()).toContain(local);
    a.library.deletePlaylist(local);
    expect(notified).toBe(5);
    a.library.deletePlaylist(local);
    expect(notified).toBe(5);
  });

  it('#114/AK9 a playlist without the sharing field counts as shared', () => {
    const p = Playlist.fromShared('p', new Map([['name', 'Band']]));
    expect(p.shared).toBe(true);
    expect(p.entries).toEqual([]);
    expect(Playlist.fromShared('p', new Map()).name).toBe('');
  });

  it('#114 a damaged playlist in library.json counts as damaged', async () => {
    const a = await device(1);
    const p = a.library.createPlaylist('Band');
    const json = a.saved as { playlists: { [id: string]: { values: { [k: string]: Json } } } };
    json.playlists[p.id]!.values['entries'] = [1, 2];
    a.store.files.set(Library.indexName, bytes(JSON.stringify(json)));
    const again = a.open();
    await again.load();
    expect(again.lastError?.kind).toBe('corrupt');
  });
});

describe('#114, #107 held playlists on this device', () => {
  async function synced(): Promise<Device> {
    const a = new Device(1);
    await a.library.load();
    await a.library.markSynced();
    return a;
  }

  async function horizon(a: Device, known: Map<string, StampedRecord> = new Map()): Promise<void> {
    clock = new Date(clock.getTime() + DAY);
    await a.library.mergeRemote(new SharedState({ purged: new Hlc(clock.getTime(), 0, 'b'), playlists: known }));
  }

  it('a held playlist without a record is dropped when loading', async () => {
    const a = await synced();
    a.library.createPlaylist('Band');
    const raw = JSON.parse(text(a.store.files.get(DeviceSettings.fileName))) as { [k: string]: Json };
    raw['heldPlaylists'] = ['ghost'];
    a.store.files.set(DeviceSettings.fileName, bytes(JSON.stringify(raw)));
    const again = a.open();
    await again.load();
    expect(again.device.heldPlaylists.size).toBe(0);
    expect(again.heldNames).toEqual([]);
  });

  it('more held playlists are remembered as they come', async () => {
    const a = await synced();
    const p = a.library.createPlaylist('Band');
    await horizon(a);
    const q = a.library.createPlaylist('Solo');
    await horizon(a);
    expect(a.library.device.heldPlaylists).toEqual(new Set([p.id, q.id]));
    const again = a.open();
    await again.load();
    expect(again.device.heldPlaylists).toEqual(new Set([p.id, q.id]));
    expect(again.heldNames).toEqual(['Band', 'Solo']);
  });

  it('a held playlist deleted meanwhile is no longer held after a restart and stays deleted', async () => {
    const a = await synced();
    const p = a.library.createPlaylist('Band');
    const q = a.library.createPlaylist('Solo');
    await horizon(a);
    a.library.deletePlaylist(p.id);
    await a.library.keepHeld();
    expect(a.library.playlist(p.id)).toBeNull();
    expect(a.library.state.playlists.get(p.id)?.alive ?? false).toBe(false);
    expect(a.library.state.playlists.get(q.id)?.alive).toBe(true);

    const b = await synced();
    const r = b.library.createPlaylist('Etüden');
    await horizon(b);
    b.library.deletePlaylist(r.id);
    const again = b.open();
    await again.load();
    expect(again.device.heldPlaylists.size).toBe(0);
  });

  it('#114, #107 an own playlist the purge horizon would kill is held back', () => {
    const mine = new SharedState({
      playlists: new Map([
        [
          'p',
          StampedRecord.create(
            new Map<string, Json>([
              ['name', 'Band'],
              ['shared', true],
              ['entries', []],
            ]),
            new Hlc(1000, 0, 'a'),
          ),
        ],
      ]),
    });
    const remote = new SharedState({ purged: new Hlc(5000, 0, 'b') });
    expect(mine.lostTo(remote).playlists).toEqual(new Set(['p']));
    expect(mine.merge(remote).playlists.get('p')?.alive).toBe(false);
    const kept = mine.restamp(new Set(), new Set(), new Hlc(6000, 0, 'a'), new Set(['p']));
    expect(kept.merge(remote).playlists.get('p')?.alive).toBe(true);
    const first = mine.beforeFirstSync(remote, new Hlc(6000, 0, 'a'));
    expect(first.merge(remote).playlists.get('p')?.alive).toBe(true);
  });

  it('#114, #107 a held playlist is named and kept or removed on request', async () => {
    const a = new Device(1);
    await a.library.load();
    await a.library.markSynced();
    const p = a.library.createPlaylist('Band');
    clock = new Date(clock.getTime() + DAY);
    await a.library.mergeRemote(new SharedState({ purged: new Hlc(clock.getTime(), 0, 'b') }));
    expect(a.library.heldNames).toEqual(['Band']);
    expect(a.library.state.playlists.size).toBe(0);
    expect(a.library.device.heldPlaylists).toEqual(new Set([p.id]));
    await a.library.keepHeld();
    expect(a.library.heldNames).toEqual([]);
    expect(a.library.state.playlists.get(p.id)?.alive).toBe(true);

    const q = a.library.createPlaylist('Solo');
    clock = new Date(clock.getTime() + DAY);
    await a.library.mergeRemote(
      new SharedState({
        purged: new Hlc(clock.getTime(), 0, 'b'),
        playlists: new Map([[p.id, a.library.state.playlists.get(p.id)!]]),
      }),
    );
    expect(a.library.heldNames).toEqual(['Solo']);
    await a.library.removeHeld();
    expect(a.library.playlist(q.id)).toBeNull();
    expect(a.library.playlist(p.id)).not.toBeNull();
  });
});
