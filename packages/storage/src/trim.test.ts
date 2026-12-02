// Ported from the library parts of app/test/trim_test.dart (#116, #120, #136): trimming a track in the library. In
// memory with generated audio bytes, never the real library. The pure loop rules are in track.test.ts; the cases
// through the cloud (#116/AK8) follow with the sync engine (M10), those of the app controller with the app layer.
import { MemoryFileStore } from '@woodshed/platform';
import { beforeEach, describe, expect, it } from 'vitest';
import { dartDoubleString, utcMicros } from './dart.ts';
import { Library, TrimCode, type AudioTrimmer, type TrimProblem } from './library.ts';
import { PlaybackSettings } from './playback-settings.ts';
import { Hlc, StampedRecord, type Json } from './stamps.ts';
import { bytes, hash } from './testing/library-harness.ts';
import { apic, id3 } from './testing/metadata-files.ts';
import { Random } from './testing/random.ts';
import { LoopRange, Track } from './track.ts';

let clock = new Date(Date.UTC(2026, 10, 1));
const sources = new Map<string, Uint8Array>();
const tick = (ms = 1000) => (clock = new Date(clock.getTime() + ms));

/** Cuts nothing but marks the bytes with the range, so every range gives a new file (and ID). The range is written
 *  as the Dart VM writes doubles, so the files and IDs are those of the Flutter test. */
const fakeTrim: AudioTrimmer = async (b, start, end) => ({
  code: TrimCode.ok,
  bytes: new Uint8Array([...b, ...bytes(`|${dartDoubleString(start)}-${dartDoubleString(end)}`)]),
  start,
  end,
});

/** A trimmer that fails with `code` (as the core does). */
const failing =
  (code: number): AudioTrimmer =>
  async () => ({ code, bytes: null, start: 0, end: 0 });

/** #116/AK9: a store whose writes can fail, after leaving part of the file behind (the disk filled up meanwhile). */
class FailingStore extends MemoryFileStore {
  failWrites: string | null = null;
  partialWrites = false;
  override async write(name: string, b: Uint8Array): Promise<void> {
    if (this.failWrites !== null) {
      if (this.partialWrites) this.files.set(name, b.slice(0, 3));
      throw new Error(this.failWrites);
    }
    this.files.set(name, b.slice());
  }
}

class Device {
  readonly store = new FailingStore();
  readonly library: Library;
  constructor(seed: number, duration = 10) {
    this.library = new Library(this.store, {
      probe: () => duration,
      readSource: async (s) => sources.get(s) ?? null,
      now: () => clock,
      saveDelay: 0,
      random: new Random(seed),
    });
  }

  async add(name: string): Promise<Track> {
    if (!sources.has(name)) sources.set(name, bytes(`audio ${name}`));
    const r = await this.library.importFiles([name]);
    const all = [...r.imported, ...r.duplicates];
    expect(all).toHaveLength(1);
    return all[0] as Track;
  }
}

async function device(seed: number, duration = 10): Promise<Device> {
  const d = new Device(seed, duration);
  await d.library.load();
  return d;
}

const problemOf = (l: Library): TrimProblem | null => (l.lastError?.kind === 'trimFailed' ? l.lastError.problem : null);
const settle = () => new Promise((resolve) => setTimeout(resolve));

beforeEach(() => {
  clock = new Date(Date.UTC(2026, 10, 1));
  sources.clear();
});

describe('#136/AK2 loops stay within 0 … duration', () => {
  async function one(): Promise<[Device, Track]> {
    const d = await device(23);
    return [d, await d.add('a.mp3')];
  }

  it('a loop reaching outside the track is clamped when stored', async () => {
    const [d, t] = await one();
    d.library.updateSettings(t.id, new PlaybackSettings({ loopEnabled: true, loopStart: -1, loopEnd: 12 }));
    const n = d.library.track(t.id) as Track;
    expect([n.settings.loopStart, n.settings.loopEnd]).toEqual([0, 10]);
    expect(n.loops.get(n.loopId as string)).toEqual(new LoopRange(0, 10));
    expect(n.settings.loopEnabled).toBe(true);
  });

  it('a reversed loop counts as cleared: none is created', async () => {
    const [d, t] = await one();
    d.library.updateSettings(t.id, new PlaybackSettings({ loopEnabled: true, loopStart: 8, loopEnd: 7 }));
    const n = d.library.track(t.id) as Track;
    expect(n.loopId).toBeNull();
    expect(n.loops.size).toBe(0);
    expect([n.settings.loopEnabled, n.settings.loopStart, n.settings.loopEnd]).toEqual([false, 0, 0]);
  });

  it('a reversed loop over an active one deletes it', async () => {
    const [d, t] = await one();
    d.library.updateSettings(t.id, new PlaybackSettings({ loopEnabled: true, loopStart: 2, loopEnd: 4 }));
    const id = d.library.track(t.id)!.loopId as string;
    d.library.updateSettings(t.id, new PlaybackSettings({ loopEnabled: true, loopStart: 6, loopEnd: 4 }));
    const n = d.library.track(t.id) as Track;
    expect(n.loopId).toBeNull();
    expect(n.loops).toEqual(new Map([[id, null]]));
    expect(n.settings.loopEnabled).toBe(false);
  });

  it('settings without a loop end stay as they are', async () => {
    const [d, t] = await one();
    const s = new PlaybackSettings({ speed: 0.5, loopStart: 3 });
    d.library.updateSettings(t.id, s);
    const n = d.library.track(t.id) as Track;
    expect(n.settings.equals(s)).toBe(true);
    expect(n.loopId).toBeNull();
  });

  // #136 regression (found bug 46), regressions.json seeds 1600748318 and 1592956022: updateSettings stored a loop
  // with its start after its end as the active loop; trimming moved it unchanged, so the trimmed track had the loop
  // 194.93–183.83 s (67.36–14.76 s) in a file of 219.89 s (111.18 s).
  for (const [seed, length, start, end, cut, cutEnd] of [
    [1600748318, 270.0, 219.2, 208.1, 24.27, 244.16],
    [1592956022, 262.5, 167.4, 114.8, 100.04, 211.22],
  ] as const) {
    it(`#136 regression (found bug 46), seed ${seed}: a reversed loop does not survive trimming`, async () => {
      const d = await device(24, length);
      const t = await d.add('a.mp3');
      d.library.updateSettings(t.id, new PlaybackSettings({ loopEnabled: true, loopStart: start, loopEnd: end }));
      const next = await d.library.trimTrack(t.id, cut, cutEnd, fakeTrim);
      const n = d.library.track(next as string) as Track;
      const all = [...n.loops.values()].filter((l): l is LoopRange => l !== null);
      if (n.loopId !== null) all.push(new LoopRange(n.settings.loopStart, n.settings.loopEnd));
      for (const l of all) {
        expect(l.start).toBeGreaterThanOrEqual(0);
        expect(l.start).toBeLessThan(l.end);
        expect(l.end).toBeLessThanOrEqual(n.duration);
      }
      expect(n.loopId).toBeNull();
    });
  }
});

describe('#116 trimming in the library', () => {
  // #120/AK6: M4A goes through the same steps as MP3
  for (const [ext, ids] of [
    ['mp3', '#116/AK5 #116/AK6'],
    ['m4a', '#120/AK6'],
  ] as const) {
    it(`${ids} ${ext}: new ID from the new file; title, artist, folder, playlists, tempo and loops stay`, async () => {
      const d = await device(1);
      const lib = d.library;
      let t = await d.add(`song.${ext}`);
      const folder = lib.createFolder('Gig');
      lib.moveTracks(new Set([t.id]), folder.id);
      lib.editMetadata(t.id, { title: 'Intro', artist: 'Band' });
      const p = lib.createPlaylist('Set');
      lib.addToPlaylist(p.id, [t.id, t.id]);
      // three loops: 3–5 s (active), 0.5–1.5 s (before the cut), 7–9.5 s (over the end)
      lib.updateSettings(
        t.id,
        new PlaybackSettings({ speedEnabled: true, speed: 0.75, loopEnabled: true, loopStart: 3, loopEnd: 5 }),
      );
      t = lib.track(t.id) as Track;
      const loops = new Map([...t.loops, ['aaaaaaaa', new LoopRange(0.5, 1.5)], ['bbbbbbbb', new LoopRange(7, 9.5)]]);
      const old = t.id;
      const withLoops = t.copyWith({ loops });
      expect(withLoops.loops.size).toBe(3);
      // the extra loops go through the shared record, as a sync would bring them
      const state = lib.state;
      await lib.mergeRemote(
        state.copyWith({
          tracks: new Map([
            ...state.tracks,
            [old, state.tracks.get(old)!.update(withLoops.toShared(), new Hlc(clock.getTime() + 1, 0, 'ffff'))],
          ]),
        }),
      );
      expect(lib.track(old)?.loops.size).toBe(3);

      const next = await lib.trimTrack(old, 2, 8, fakeTrim);
      const file = new Uint8Array([...(sources.get(`song.${ext}`) as Uint8Array), ...bytes('|2.0-8.0')]);
      expect(next).toBe(await hash(file)); // the ID is the SHA-256 of the new file
      expect(lib.track(old)).toBeNull();
      const n = lib.track(next as string) as Track;
      expect(n.fileName).toBe(`${next}.${ext}`);
      expect(await d.store.read(Library.trackName(n.fileName))).toEqual(file);
      expect(await d.store.exists(Library.trackName(`${old}.${ext}`))).toBe(false); // the original is not kept
      // AK5
      expect(n.title).toBe('Intro');
      expect(n.artist).toBe('Band');
      expect(n.folderId).toBe(folder.id);
      expect(lib.playlist(p.id)?.entries).toEqual([next, next]);
      expect(lib.playlistTracks(p.id).map((x) => x.id)).toEqual([next, next]);
      expect(n.settings.speedEnabled).toBe(true);
      expect(n.settings.speed).toBe(0.75);
      expect(n.duration).toBe(6);
      expect(n.hasArtwork).toBe(false);
      // AK6: 3–5 s → 1–3 s (active), 0.5–1.5 s dropped, 7–9.5 s → 5–6 s
      expect(n.settings.loopEnabled).toBe(true);
      expect([n.settings.loopStart, n.settings.loopEnd]).toEqual([1, 3]);
      expect(new Set([...n.loops.values()].map((l) => `${l?.start}-${l?.end}`))).toEqual(new Set(['1-3', '5-6']));
      // the old record is a tombstone naming the new track
      const rec = lib.state.tracks.get(old) as StampedRecord;
      expect(rec.alive).toBe(false);
      expect(rec.values.get(Library.replacedByField)).toBe(next);
      // saved: a restart shows the same
      const again = new Library(d.store, { probe: () => 10, readSource: async () => null, now: () => clock });
      await again.load();
      expect(again.tracks.map((x) => x.id)).toEqual([next]);
      expect(again.track(next as string)?.title).toBe('Intro');
    });
  }

  it('#116/AK6 an active loop outside the kept part is switched off', async () => {
    const d = await device(2);
    const t = await d.add('a.mp3');
    d.library.updateSettings(t.id, new PlaybackSettings({ loopEnabled: true, loopStart: 0, loopEnd: 1.5 }));
    const next = await d.library.trimTrack(t.id, 2, 9, fakeTrim);
    const n = d.library.track(next as string) as Track;
    expect(n.loopId).toBeNull();
    expect(n.loops.size).toBe(0);
    expect(n.settings.loopEnabled).toBe(false);
    expect(n.settings.loopEnd).toBe(0);
  });

  it('#116/AK7 less than 1 s, or the end before the start: nothing changes', async () => {
    const d = await device(3);
    const t = await d.add('a.mp3');
    let calls = 0;
    const counting: AudioTrimmer = (b, s, e) => {
      calls++;
      return fakeTrim(b, s, e);
    };
    expect(await d.library.trimTrack(t.id, 2, 2.9, counting)).toBeNull();
    expect(await d.library.trimTrack(t.id, 5, 2, counting)).toBeNull();
    expect(calls).toBe(0);
    expect(problemOf(d.library)).toBe('tooShort');
    // the core refuses a range too short after clamping
    expect(await d.library.trimTrack(t.id, 9, 12, failing(TrimCode.invalidArgument))).toBeNull();
    expect(problemOf(d.library)).toBe('tooShort');
    expect(d.library.tracks.map((x) => x.id)).toEqual([t.id]);
  });

  it('#116/AK9 #120/AK5 a failed cut or write leaves the track unchanged and names the reason', async () => {
    const d = await device(4);
    const t = await d.add('a.mp3');
    const before = JSON.stringify(d.library.state.toJson());
    const files = new Set(d.store.files.keys());
    const problem = async (trim: AudioTrimmer): Promise<TrimProblem> => {
      expect(await d.library.trimTrack(t.id, 1, 5, trim)).toBeNull();
      const m = d.library.lastError;
      if (m?.kind !== 'trimFailed') throw new Error('no trimFailed');
      expect(m.title).toBe(t.title);
      d.library.lastError = null;
      return m.problem;
    };

    expect(await problem(failing(TrimCode.unsupportedFormat))).toBe('format');
    expect(await problem(failing(TrimCode.outOfMemory))).toBe('memory');
    // #120/AK5: MP4 files the core cannot cut name their own reason
    expect(await problem(failing(TrimCode.multipleTracks))).toBe('multipleTracks');
    expect(await problem(failing(TrimCode.fragmented))).toBe('fragmented');
    expect(await problem(failing(-99))).toBe('failed');
    expect(
      await problem(async () => {
        throw new Error('worker gone');
      }),
    ).toBe('failed');
    // no space for the new file (file system: ENOSPC, browser: QuotaExceededError)
    d.store.failWrites = 'FileSystemException: Cannot write, OS Error: No space left on device, errno = 28';
    expect(await problem(fakeTrim)).toBe('noSpace');
    d.store.failWrites = 'QuotaExceededError: The quota has been exceeded.';
    expect(await problem(fakeTrim)).toBe('noSpace');
    d.store.failWrites = 'IO error';
    expect(await problem(fakeTrim)).toBe('failed');
    // a write that left part of the new file behind: it is removed
    d.store.partialWrites = true;
    d.store.failWrites = 'No space left on device, errno = 28';
    expect(await problem(fakeTrim)).toBe('noSpace');
    d.store.partialWrites = false;
    d.store.failWrites = null;
    expect(JSON.stringify(d.library.state.toJson())).toBe(before);
    expect(new Set(d.store.files.keys())).toEqual(files); // no new file left behind
    expect(d.library.tracks.map((x) => x.id)).toEqual([t.id]);
  });

  it('#116/AK9 a DOMException of the browser for a full quota counts as no space', async () => {
    const d = await device(4);
    const t = await d.add('a.mp3');
    const quota = new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    d.store.write = async () => {
      throw quota;
    };
    expect(await d.library.trimTrack(t.id, 1, 5, fakeTrim)).toBeNull();
    expect(problemOf(d.library)).toBe('noSpace');
  });

  it('#116 #120/AK1 other file types are not trimmed, M4A and MP4 are; nor a file only on another device', async () => {
    const d = await device(5);
    sources.set('b.ogg', bytes('vorbis'));
    const t = (await d.library.importFiles(['b.ogg'])).imported[0] as Track;
    expect(Library.trimmable(t)).toBe(false);
    for (const ext of ['mp3', 'MP3', 'wav', 'flac', 'aac', 'm4a', 'M4A', 'mp4']) {
      expect(Library.trimmable(t.copyWith({ fileName: `x.${ext}` }))).toBe(true);
    }
    expect(Library.trimmable(t.copyWith({ fileName: 'x.m4b' }))).toBe(false);
    expect(await d.library.trimTrack(t.id, 1, 5, fakeTrim)).toBeNull();
    expect(problemOf(d.library)).toBe('format');
    // a file missing on this device
    const m = await d.add('c.mp3');
    await d.store.delete(Library.trackName(m.fileName));
    expect(await d.library.trimTrack(m.id, 1, 5, fakeTrim)).toBeNull();
    expect(problemOf(d.library)).toBe('notOnDevice');
    expect(d.library.track(m.id)).not.toBeNull();
  });

  it('#116 an unknown track is not trimmed; a library turned read-only names that reason', async () => {
    const d = await device(6);
    expect(await d.library.trimTrack('unknown', 1, 5, fakeTrim)).toBeNull();
    expect(d.library.lastError).toBeNull();
    // loaded again from a file of a newer app (#36/AK4): the tracks shown stay, nothing is written
    const t = await d.add('a.mp3');
    d.store.files.set(Library.indexName, bytes('{"formatVersion": 99}'));
    await d.library.load();
    expect(d.library.readOnly).toBe(true);
    expect(await d.library.trimTrack(t.id, 1, 5, fakeTrim)).toBeNull();
    expect(problemOf(d.library)).toBe('readOnly');
  });
});

describe('#116 trimming, details', () => {
  const withCover = (cover: Uint8Array) => new Uint8Array([...id3(3, [['APIC', apic(3, cover)]]), ...bytes('audio')]);

  it('#116/AK5 the cover picture moves to the new ID; the old one is removed', async () => {
    const d = await device(20);
    const cover = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
    sources.set('c.mp3', withCover(cover));
    const t = (await d.library.importFiles(['c.mp3'])).imported[0] as Track;
    expect(t.hasArtwork).toBe(true);
    const next = await d.library.trimTrack(t.id, 1, 5, fakeTrim);
    const n = d.library.track(next as string) as Track;
    expect(n.hasArtwork).toBe(true);
    expect(d.store.files.get(Library.artworkNameFor(next as string))).toEqual(cover);
    expect(d.store.files.has(Library.artworkNameFor(t.id))).toBe(false);
  });

  it('#116 a track deleted while it is cut leaves no new file behind', async () => {
    const d = await device(21);
    const cover = new Uint8Array([0xff, 0xd8, 9, 0xff, 0xd9]);
    sources.set('c.mp3', withCover(cover));
    const t = (await d.library.importFiles(['c.mp3'])).imported[0] as Track;
    const files = new Set(d.store.files.keys());
    files.delete(Library.trackName(t.fileName));
    files.delete(Library.artworkNameFor(t.id));
    const deleting: AudioTrimmer = async (b, s, e) => {
      d.library.delete(new Set([t.id]));
      await settle();
      // the old picture is still there while the cut runs (deleted only afterwards)
      d.store.files.set(Library.artworkNameFor(t.id), cover);
      return fakeTrim(b, s, e);
    };
    expect(await d.library.trimTrack(t.id, 1, 5, deleting)).toBeNull();
    expect(d.library.tracks).toEqual([]);
    const left = [...d.store.files.keys()].filter((k) => k !== Library.indexName && k !== Library.artworkNameFor(t.id));
    // neither the new audio file nor its picture stay
    expect(new Set(left)).toEqual(new Set([...files].filter((k) => k !== Library.indexName)));
  });

  it('#116 the trimmed file already in the library: it stays one track', async () => {
    const d = await device(22);
    const t = await d.add('a.mp3');
    sources.set('same.mp3', new Uint8Array([...(sources.get('a.mp3') as Uint8Array), ...bytes('|1.0-5.0')]));
    const dup = await d.add('same.mp3');
    const next = await d.library.trimTrack(t.id, 1, 5, fakeTrim);
    expect(next).toBe(dup.id);
    expect(d.library.tracks.map((x) => x.id)).toEqual([dup.id]);
    expect(d.library.track(dup.id)?.title).toBe(t.title);
  });

  it('#116 device lists and the loaded track follow the new ID; listeners hear of it', async () => {
    const d = await device(23);
    const t = await d.add('a.mp3');
    await d.library.markUsed(t.id);
    await d.library.setKeepOffline(new Set([t.id]), true);
    d.library.inUse = t.id;
    let notified = 0;
    d.library.addListener(() => notified++);
    const next = await d.library.trimTrack(t.id, 1, 5, fakeTrim);
    expect(notified).toBeGreaterThan(0);
    expect(d.library.inUse).toBe(next);
    expect(d.library.keptOffline(next as string)).toBe(true);
    expect(d.library.device.keepOffline).toEqual(new Set([next]));
    expect([...d.library.device.lastUsed.keys()]).toEqual([next]);
    // the measured storage follows (old file gone, new one there)
    await settle();
    expect(d.library.storage?.used).toBe([...d.store.files.values()].reduce((s, b) => s + b.length, 0));
  });

  it('#116 a held track trimmed is no longer held', async () => {
    const d = await device(26);
    const t = await d.add('a.mp3');
    await d.library.markSynced();
    tick(86_400_000);
    await d.library.mergeRemote(
      d.library.state.copyWith({ tracks: new Map(), purged: new Hlc(clock.getTime(), 0, 'b') }),
    );
    expect(d.library.device.heldTracks).toEqual(new Set([t.id]));
    const next = await d.library.trimTrack(t.id, 1, 5, fakeTrim);
    expect(next).not.toBeNull();
    expect(d.library.device.heldTracks.size).toBe(0);
  });

  it('#116 importing the old file again on the same device brings it back', async () => {
    const d = await device(24);
    const t = await d.add('a.mp3');
    const next = (await d.library.trimTrack(t.id, 1, 5, fakeTrim)) as string;
    tick();
    await d.library.importFiles(['a.mp3']);
    tick();
    d.library.editMetadata(next, { title: 'saved again' });
    await d.library.save();
    expect(new Set(d.library.tracks.map((x) => x.id))).toEqual(new Set([t.id, next]));
    expect(d.library.state.tracks.get(t.id)?.alive).toBe(true);
    // deleted again it is an ordinary deletion, not a replacement any more
    d.library.delete(new Set([t.id]));
    await d.library.save();
    const rec = d.library.state.tracks.get(t.id) as StampedRecord;
    expect(rec.alive).toBe(false);
    expect(rec.values.has(Library.replacedByField)).toBe(false);
  });

  it('#116 replacements are followed, also over several trims; a damaged cycle ends', async () => {
    const d = await device(25);
    const t = await d.add('a.mp3');
    const p = d.library.createPlaylist('Set');
    const first = (await d.library.trimTrack(t.id, 1, 9, fakeTrim)) as string;
    const second = await d.library.trimTrack(first, 1, 5, fakeTrim);
    expect(d.library.current(t.id)).toBe(second);
    expect(d.library.current(first)).toBe(second);
    expect(d.library.current('unknown')).toBe('unknown');
    // an entry made elsewhere for the very first ID finds the latest track
    const s = d.library.state;
    await d.library.mergeRemote(
      s.copyWith({
        playlists: new Map([
          [
            p.id,
            s.playlists.get(p.id)!.update(
              new Map<string, Json>([
                ['name', 'Set'],
                ['shared', true],
                ['entries', [t.id]],
              ]),
              new Hlc(clock.getTime() + 5, 0, 'ffff'),
            ),
          ],
        ]),
      }),
    );
    expect(d.library.playlistTracks(p.id).map((x) => x.id)).toEqual([second]);
    // two tombstones naming each other (a damaged file): no endless loop
    const stamp = new Hlc(clock.getTime() + 9, 0, 'ffff');
    const loop = (to: string) =>
      new StampedRecord(new Map([['replacedBy', to]]), new Map([['replacedBy', stamp]]), stamp);
    await d.library.mergeRemote(
      d.library.state.copyWith({
        tracks: new Map([...d.library.state.tracks, ['x', loop('y')], ['y', loop('x')]]),
      }),
    );
    expect(['x', 'y']).toContain(d.library.current('x'));
  });

  it('#116 a file name starting with its dot is judged by that ending', () => {
    const t = new Track({
      id: 'a',
      fileName: '.mp3',
      originalFileName: '.mp3',
      title: 't',
      duration: 9,
      hasArtwork: false,
      dateAdded: utcMicros(2026),
      customOrder: 0,
    });
    expect(Library.trimmable(t)).toBe(true);
    expect(Library.trimmable(t.copyWith({ fileName: 'mp3' }))).toBe(false);
  });
});
