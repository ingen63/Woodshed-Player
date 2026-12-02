// Ported from app/test/playlist_sort_test.dart (#124): sorting a playlist once by title, artist, duration or date added.
// Libraries in memory with generated audio bytes; never the real library. #124/AK4 (the same order on another device
// through the cloud) follows with the sync engine (M10, @woodshed/sync).
import { MemoryFileStore } from '@woodshed/platform';
import { beforeEach, describe, expect, it } from 'vitest';
import { Library } from './library.ts';
import { bytes } from './testing/library-harness.ts';
import { Random } from './testing/random.ts';
import type { PlaylistSortKey } from './track.ts';

let clock = new Date(Date.UTC(2026, 10, 1));

class Device {
  readonly store = new MemoryFileStore();
  readonly library: Library;
  constructor(readonly seed: number) {
    this.library = this.open();
  }

  open(): Library {
    return new Library(this.store, {
      probe: () => null, // durations come from fillDuration
      readSource: async (s) => bytes(`audio ${s}`),
      now: () => (clock = new Date(clock.getTime() + 1000)),
      saveDelay: 0,
      random: new Random(this.seed),
    });
  }

  /** Imports a track and sets its title, artist and duration; tracks are added in this order. */
  async add(title: string, artist: string | null, seconds: number): Promise<string> {
    const r = await this.library.importFiles([`${title}.mp3`]);
    const id = r.imported[0]!.id;
    this.library.editMetadata(id, { title, artist });
    this.library.fillDuration(id, seconds);
    return id;
  }

  titles(playlistId: string): string[] {
    return this.library.playlistTracks(playlistId).map((t) => t.title);
  }
}

let a: Device;
let p: string;
beforeEach(async () => {
  clock = new Date(Date.UTC(2026, 10, 1));
  a = new Device(1);
  await a.library.load();
  // added in this order: Alpha, beta 10, Beta 9, Delta
  const alpha = await a.add('Alpha', 'Zed', 30);
  const beta10 = await a.add('beta 10', 'amy', 10);
  const beta9 = await a.add('Beta 9', null, 20);
  const delta = await a.add('Delta', ' ', 10);
  p = a.library.createPlaylist('Band').id;
  a.library.addToPlaylist(p, [beta9, alpha, delta, beta10, alpha]);
});

function sorted(key: PlaylistSortKey, descending = false): string[] {
  a.library.sortPlaylist(p, key, { descending });
  return a.titles(p);
}

describe('#124 sorting a playlist', () => {
  it('#124/AK1 by title, ascending and descending, in natural order', () => {
    expect(sorted('title')).toEqual(['Alpha', 'Alpha', 'Beta 9', 'beta 10', 'Delta']);
    expect(sorted('title', true)).toEqual(['Delta', 'beta 10', 'Beta 9', 'Alpha', 'Alpha']);
  });

  it('#124/AK1 by artist; tracks without an artist come last either way, by title', () => {
    expect(sorted('artist')).toEqual([
      'beta 10', // amy
      'Alpha', // Zed
      'Alpha',
      'Beta 9', // no artist
      'Delta', // blank artist
    ]);
    expect(sorted('artist', true)).toEqual(['Alpha', 'Alpha', 'beta 10', 'Delta', 'Beta 9']);
  });

  it('#124/AK1 by duration; equal durations go by title', () => {
    expect(sorted('duration')).toEqual([
      'beta 10', // 10 s
      'Delta', // 10 s
      'Beta 9', // 20 s
      'Alpha', // 30 s
      'Alpha',
    ]);
    expect(sorted('duration', true)).toEqual(['Alpha', 'Alpha', 'Beta 9', 'Delta', 'beta 10']);
  });

  it('#124/AK1 by date added, oldest or newest first', () => {
    expect(sorted('dateAdded')).toEqual(['Alpha', 'Alpha', 'beta 10', 'Beta 9', 'Delta']);
    expect(sorted('dateAdded', true)).toEqual(['Delta', 'Beta 9', 'beta 10', 'Alpha', 'Alpha']);
  });

  it('#124/AK2 equal rows keep their order; the old row of each new row is returned', () => {
    // rows: 0 Beta 9, 1 Alpha, 2 Delta, 3 beta 10, 4 Alpha
    expect(a.library.sortPlaylist(p, 'title')).toEqual([1, 4, 0, 3, 2]);
    // now: 0 Alpha, 1 Alpha, 2 Beta 9, 3 beta 10, 4 Delta; the two Alpha rows stay in order
    expect(a.library.sortPlaylist(p, 'dateAdded', { descending: true })).toEqual([4, 2, 3, 0, 1]);
  });

  it('#124/AK2 the order, repeats included, is kept after a restart', async () => {
    const before = sorted('duration', true);
    const again = a.open();
    await again.load();
    expect(again.playlistTracks(p).map((t) => t.title)).toEqual(before);
    expect(again.playlist(p)?.entries).toEqual(a.library.playlist(p)?.entries);
  });

  it('#124/AK2 sorting tells the listeners once and saves; an unknown playlist is left alone', () => {
    let told = 0;
    a.library.addListener(() => told++);
    a.library.sortPlaylist(p, 'title');
    expect(told).toBe(1);
    a.library.sortPlaylist(p, 'title'); // already so
    expect(told).toBe(1);
    expect(a.library.sortPlaylist('nope', 'title')).toBeNull();
    expect(told).toBe(1);
  });

  it('#124/AK2 an empty playlist sorts to nothing', () => {
    const q = a.library.createPlaylist('Leer').id;
    expect(a.library.sortPlaylist(q, 'artist')).toEqual([]);
    expect(a.library.playlistTracks(q)).toEqual([]);
  });

  it('#124/AK3 after sorting, rows can still be moved', () => {
    sorted('title');
    a.library.movePlaylistEntry(p, 4, 0); // Delta to the front
    expect(a.titles(p)).toEqual(['Delta', 'Alpha', 'Alpha', 'Beta 9', 'beta 10']);
  });

  it('#124/AK2 the library is saved after sorting', () => {
    sorted('title');
    expect(a.store.files.has(Library.indexName)).toBe(true);
  });
});
