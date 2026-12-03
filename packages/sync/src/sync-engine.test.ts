// #37, #53: sync engine with merging, ported test by test from app/test/sync_test.dart. Every test runs against the
// InMemoryProvider (#37/AK7) and libraries in memory, never a real account or the real library. The group «#107 held
// records in the library itself» tests the library only and is ported in packages/storage/src/held.test.ts.
import {
  DeviceSettings,
  Hlc,
  Library,
  LoopRange,
  PlaybackSettings,
  SharedState,
  StampedRecord,
  Track,
  sameJson,
  type Json,
} from '@woodshed/storage';
import { Random } from '@woodshed/test-kit/random';
import { beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import { CloudOffline, VersionConflict } from './cloud-provider.ts';
import { InMemoryProvider } from './in-memory-provider.ts';
import { CloudSync } from './sync-engine.ts';
import {
  DAY,
  Device,
  bytes,
  clock,
  cloudState,
  device,
  deviceWrites,
  eventually,
  open,
  ownName,
  resetClock,
  sources,
  text,
  tick,
} from './testing/harness.ts';

beforeEach(() => {
  resetClock();
  sources.clear();
});

const shuffle = <T>(r: Random, items: readonly T[]): T[] => {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = r.nextInt(i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
};

/** The library of `d` opened again on its store, as after a restart. */
async function reload(d: Device): Promise<Library> {
  const lib = open(d.store);
  await lib.load();
  return lib;
}

const puts = (c: InMemoryProvider) => c.requests.filter((r) => r.startsWith('put')).length;

describe('#37/AK7 InMemoryProvider', () => {
  it('conditional put: version and absence are checked', async () => {
    const c = new InMemoryProvider();
    const v1 = await c.put('state.json', bytes('1'), { ifAbsent: true });
    await expect(c.put('state.json', bytes('x'), { ifAbsent: true })).rejects.toBeInstanceOf(VersionConflict);
    const v2 = await c.put('state.json', bytes('2'), { ifVersion: v1 });
    expect(v2).not.toBe(v1);
    await expect(c.put('state.json', bytes('3'), { ifVersion: v1 })).rejects.toBeInstanceOf(VersionConflict);
    expect(text((await c.get('state.json'))?.bytes)).toBe('2');
    expect((await c.list('state')).map((e) => [e.name, e.version, e.size])).toEqual([['state.json', v2, 1]]);
    expect(c.versionOf('state.json')).toBe(v2);
    await c.delete('state.json');
    expect(await c.get('state.json')).toBeNull();
    expect(c.versionOf('state.json')).toBeNull();
    expect(await c.quota()).toEqual({ used: 0, total: null });
    expect(c.requests).toEqual([
      'put state.json',
      'put state.json',
      'put state.json',
      'put state.json',
      'get state.json',
      'list state',
      'delete state.json',
      'get state.json',
      'quota',
    ]);
  });

  it('offline: every request fails with CloudOffline', async () => {
    const c = new InMemoryProvider();
    c.offline = true;
    await expect(c.list('')).rejects.toBeInstanceOf(CloudOffline);
    await expect(c.get('a')).rejects.toBeInstanceOf(CloudOffline);
    await expect(c.put('a', bytes('1'))).rejects.toBeInstanceOf(CloudOffline);
    await expect(c.delete('a')).rejects.toBeInstanceOf(CloudOffline);
    await expect(c.quota()).rejects.toBeInstanceOf(CloudOffline);
    expect(c.files.size).toBe(0);
  });

  it('a stored file is a copy; the quota counts every byte; list filters by prefix', async () => {
    const c = new InMemoryProvider();
    const b = bytes('abc');
    await c.put('a/x', b);
    c.putDirect('b/y', bytes('de'));
    b[0] = 0;
    expect(text(c.files.get('a/x'))).toBe('abc');
    expect((await c.quota()).used).toBe(5);
    expect((await c.list('a/')).map((e) => e.name)).toEqual(['a/x']);
    expect(c.countOf('put a/x')).toBe(1);
    expect(c.countOf('put b/y')).toBe(0);
  });
});

describe('#37/AK1 merging is independent of order and idempotent', () => {
  it('first sync writes the own device file; a second sync writes nothing', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const t = await a.add('a.mp3');
    await a.sync.sync();
    expect([...cloudState(cloud).tracks.keys()]).toEqual([t.id]);
    expect([...cloud.files.keys()]).toContain(`audio/${t.id}.mp3`);
    const before = puts(cloud);
    await a.sync.sync();
    await a.sync.sync();
    expect(puts(cloud), 'idempotent: nothing changed, nothing written').toBe(before);
    expect(a.sync.status).toBe('idle');
  });

  it('two devices: changes of both arrive on both', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const b = await device(cloud, 2);
    const t = await a.add('a.mp3');
    await a.sync.sync();
    await b.sync.sync();
    expect(b.library.track(t.id)?.title).toBe('a');
    expect(b.library.hasFile(t.id), 'downloaded (desktop)').toBe(true);
    tick();
    a.library.editMetadata(t.id, { title: 'Titel A', artist: null });
    tick();
    b.library.editMetadata(t.id, { title: 'a', artist: 'Künstler B' });
    await b.sync.sync();
    await a.sync.sync();
    await b.sync.sync();
    for (const d of [a, b]) {
      expect(d.t(t.id).title).toBe('Titel A');
      expect(d.t(t.id).artist).toBe('Künstler B');
    }
    expect(sameJson(a.library.state.toJson(), b.library.state.toJson())).toBe(true);
  });

  // slow: 25 seeds with 30 random steps on three devices and their syncs (random inputs)
  it('random changes on three devices, synced in random order, converge (random inputs)', async () => {
    const stats: [number, number, number] = [0, 0, 0]; // tracks, tombstones, tracks with loops
    for (let seed = 0; seed < 25; seed++) {
      const r = new Random(seed);
      const cloud = new InMemoryProvider();
      const devices: Device[] = [];
      for (let i = 0; i < 3; i++) devices.push(await device(cloud, seed * 10 + i));
      const names = ['a.mp3', 'b.mp3', 'c.mp3', 'd.mp3'];
      for (let step = 0; step < 30; step++) {
        tick(r.nextInt(3) === 0 ? 0 : r.nextInt(2000)); // same millisecond now and then
        const d = devices[r.nextInt(devices.length)] as Device;
        const l = d.library;
        const tracks = l.tracks;
        const t = tracks.length === 0 ? null : (tracks[r.nextInt(tracks.length)] as Track);
        const op = r.nextInt(9);
        if (op === 0 || op === 1) {
          await d.add(names[r.nextInt(names.length)] as string);
        } else if (op === 2 && t !== null) {
          l.editMetadata(t.id, { title: `T${r.nextInt(5)}`, artist: r.nextBool() ? `A${r.nextInt(3)}` : null });
        } else if (op === 3 && t !== null) {
          const s = r.next();
          l.updateSettings(
            t.id,
            t.settings.copyWith({ loopEnabled: r.nextBool(), loopStart: s, loopEnd: r.nextInt(4) === 0 ? 0 : s + 1 }),
          );
        } else if (op === 4 && t !== null) {
          l.delete(new Set([t.id]));
        } else if (op === 5) {
          const f = l.createFolder(`F${r.nextInt(3)}`);
          if (t !== null) l.moveTracks(new Set([t.id]), f.id);
        } else if (op === 6 && l.folders.length > 0) {
          const f = l.folders[r.nextInt(l.folders.length)] as { id: string };
          if (r.nextBool()) l.setFolderSync(f.id, r.nextBool());
          else l.deleteFolder(f.id);
        } else if (op === 7 && t !== null) {
          l.setNoUpload(new Set([t.id]), r.nextBool());
        } else {
          await d.sync.sync();
        }
      }
      // Everyone syncs, twice, in a random order each round.
      for (let round = 0; round < 2; round++) {
        for (const d of shuffle(r, devices)) await d.sync.sync();
      }
      const state = cloudState(cloud);
      const ref = state.toJson();
      stats[0] += state.tracks.size;
      stats[1] += [...state.tracks.values()].filter((t) => !t.alive).length;
      stats[2] += [...state.tracks.values()].filter((t) =>
        [...t.values.keys()].some((k) => k.startsWith('loops.')),
      ).length;
      const first = new Set((devices[0] as Device).library.tracks.map((t) => t.id));
      for (const d of devices) {
        expect(sameJson(d.library.state.toJson(), ref), `seed ${seed}`).toBe(true);
        expect(new Set(d.library.tracks.map((t) => t.id)), `seed ${seed}`).toEqual(first);
      }
      // Idempotent: another round writes nothing.
      const writes = deviceWrites(cloud);
      for (const d of devices) await d.sync.sync();
      expect(deviceWrites(cloud), `seed ${seed}`).toBe(writes);
    }
    // the random inputs do reach the interesting cases
    expect(
      stats.every((n) => n > 5),
      `${stats}`,
    ).toBe(true);
  }, 120000);

  it('pure merge with loop fields: every order gives the same result, merging twice changes nothing', () => {
    const r = new Random(37);
    const stamp = () => new Hlc(r.nextInt(4), r.nextInt(2), 'abc'[r.nextInt(3)] as string);
    const random = (): SharedState => {
      const tracks = new Map<string, StampedRecord>();
      for (const id of ['t1', 't2']) {
        if (!r.nextBool()) continue;
        const values = new Map<string, Json>();
        const stamps = new Map<string, Hlc>();
        for (const k of ['title', 'activeLoop', 'loops.x', 'loops.y', 'noUpload']) {
          if (!r.nextBool()) continue;
          values.set(k, r.nextInt(3) === 0 ? null : { start: r.nextInt(3), end: 5 });
          stamps.set(k, stamp());
        }
        tracks.set(id, new StampedRecord(values, stamps, r.nextInt(4) === 0 ? stamp() : null));
      }
      return new SharedState({ tracks });
    };
    for (let i = 0; i < 200; i++) {
      const states = [random(), random(), random()];
      const ref = states.reduce((x, y) => x.merge(y)).toJson();
      for (let k = 0; k < 6; k++) {
        const order = shuffle(r, states);
        const m = order.reduce((x, y) => x.merge(y));
        expect(sameJson(m.toJson(), ref)).toBe(true);
        expect(sameJson(m.merge(m).toJson(), ref)).toBe(true);
        expect(sameJson(m.merge(order[0] as SharedState).toJson(), ref)).toBe(true);
      }
    }
  });

  it('a device file from a newer app is neither merged nor overwritten', async () => {
    const cloud = new InMemoryProvider();
    cloud.putDirect('devices/00000000000000aa.json', bytes(JSON.stringify({ formatVersion: 3 })));
    const a = await device(cloud, 1);
    await a.add('a.mp3');
    await a.sync.sync();
    expect(a.sync.status).toBe('tooNew');
    expect(deviceWrites(cloud)).toBe(0);
    expect(a.library.lastError).toEqual({ kind: 'cloudTooNew', version: 3 });
  });

  it('#10 regression (found bug 15): a speed of 1e400 in a device file is skipped; saving still works', async () => {
    // Found in the former state.json: 1e400 is valid JSON, read as infinity; once merged, every later save of the
    // library failed. Today the same holds for a device file.
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const t = await a.add('a.mp3');
    a.library.updateSettings(t.id, new PlaybackSettings({ speed: 0.75 }));
    await a.sync.sync();
    const names = [...cloud.files.keys()].filter((k) => k.startsWith('devices/'));
    expect(names).toHaveLength(1);
    const name = names[0] as string;
    const json = text(cloud.files.get(name));
    expect(json).toContain('"speed": 0.75');
    cloud.putDirect(name, bytes(json.replace('"speed": 0.75', '"speed": 1e400')));
    const b = await device(cloud, 2);
    const own = await b.add('b.mp3');
    tick();
    await b.sync.sync();
    expect(b.library.track(t.id), 'the file is skipped').toBeNull();
    b.library.editMetadata(own.id, { title: 'Later', artist: null });
    await b.library.save();
    expect(b.library.lastError).toBeNull();
    const again = await reload(b);
    expect(again.track(own.id)?.title).toBe('Later');
  });
});

describe('#37/AK3 offline changes wait in the queue and are retried after an abort', () => {
  it('offline: nothing sent, retry planned; online again: everything arrives', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const t = await a.add('a.mp3');
    cloud.offline = true;
    await a.sync.sync();
    expect(a.sync.status).toBe('offline');
    expect(a.sync.nextRetry).toBe(2000);
    tick();
    a.library.editMetadata(t.id, { title: 'Offline geändert', artist: null });
    await a.sync.sync();
    expect(a.sync.nextRetry, 'backoff grows').toBe(4000);
    expect(cloud.files.size).toBe(0);
    cloud.offline = false;
    await a.sync.sync();
    expect(a.sync.status).toBe('idle');
    expect(cloudState(cloud).tracks.get(t.id)?.values.get('title')).toBe('Offline geändert');
    expect([...cloud.files.keys()]).toContain(`audio/${t.id}.mp3`);
  });

  it('aborted upload is retried after the backoff and then stored once', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const t = await a.add('a.mp3');
    const audio = `audio/${t.id}.mp3`;
    let aborts = 1;
    cloud.abortPut = (name) => name === audio && aborts-- > 0;
    await a.sync.sync();
    expect(cloud.files.has(audio)).toBe(false);
    expect(a.sync.pending.map((x) => x.key)).toEqual([`up:${t.id}`]);
    expect(a.sync.pending[0]?.notBefore?.getTime()).toBe(clock.now.getTime() + 2000);
    expect(a.sync.nextRetry).toBe(2000);
    expect(a.sync.status).toBe('idle');
    await a.sync.sync(); // too early: the task waits for its backoff
    expect(cloud.countOf(`put ${audio}`)).toBe(1);
    tick(2000);
    await a.sync.sync();
    expect(cloud.files.get(audio)).toEqual(sources.get('a.mp3'));
    expect(a.sync.pending).toEqual([]);
    expect(a.sync.nextRetry).toBeNull();
    await a.sync.sync();
    expect(cloud.countOf(`put ${audio}`), 'already there: not uploaded again').toBe(2);
  });

  it('a file that keeps failing is given up after maxAttempts (no endless loop)', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const t = await a.add('a.mp3');
    const audio = `audio/${t.id}.mp3`;
    cloud.abortPut = (name) => name === audio;
    for (let i = 0; i < 20; i++) {
      await a.sync.sync();
      tick(10 * 60 * 1000);
    }
    expect(cloud.countOf(`put ${audio}`)).toBe(a.sync.maxAttempts);
    expect(a.sync.status).toBe('failed');
    expect(a.sync.failed.map((x) => x.key)).toEqual([`up:${t.id}`]);
    expect(a.sync.nextRetry, 'nothing left to retry on its own').toBeNull();
    expect([...cloudState(cloud).tracks.keys()], 'the state still syncs').toEqual([t.id]);
    cloud.abortPut = null;
    await a.sync.syncNow();
    expect(cloud.files.has(audio)).toBe(true);
    expect(a.sync.status).toBe('idle');
  });

  it('another device writes between reading and writing: nothing is lost', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const b = await device(cloud, 2);
    const t = await a.add('a.mp3');
    await a.sync.sync();
    await b.sync.sync();
    tick();
    b.library.editMetadata(t.id, { title: 'von B', artist: null });
    tick();
    a.library.editMetadata(t.id, { title: 'a', artist: 'von A' });
    let once = true;
    cloud.beforePut = async (name) => {
      if (name === ownName(a.library) && once) {
        once = false;
        await b.sync.sync(); // B writes its own file in between
      }
    };
    await a.sync.sync();
    await a.sync.sync();
    const s = cloudState(cloud).tracks.get(t.id)?.values;
    expect(s?.get('title')).toBe('von B');
    expect(s?.get('artist')).toBe('von A');
    expect(a.t(t.id).title).toBe('von B');
  });

  it('audio is stored as audio/<hash>.<ext>; the same file twice is uploaded once', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const b = await device(cloud, 2);
    sources.set('x.m4a', bytes('same contents'));
    sources.set('y.m4a', bytes('same contents'));
    const t = await a.add('x.m4a');
    await a.sync.sync();
    await b.add('y.m4a');
    await b.sync.sync();
    expect([...cloud.files.keys()].filter((k) => k.startsWith('audio/'))).toEqual([`audio/${t.id}.m4a`]);
    expect(cloud.countOf(`put audio/${t.id}.m4a`)).toBe(1);
  });
});

describe('#37/AK4 loops are merged element by element', () => {
  it('a loop set on each device: both remain', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const b = await device(cloud, 2);
    const t = await a.add('a.mp3');
    await a.sync.sync();
    await b.sync.sync();
    tick();
    a.library.updateSettings(t.id, a.t(t.id).settings.copyWith({ loopEnabled: true, loopStart: 0.25, loopEnd: 0.5 }));
    tick();
    b.library.updateSettings(t.id, b.t(t.id).settings.copyWith({ loopEnabled: true, loopStart: 0.75, loopEnd: 1 }));
    const idA = a.t(t.id).loopId as string;
    const idB = b.t(t.id).loopId as string;
    expect(idA).not.toBe(idB);
    await a.sync.sync();
    await b.sync.sync();
    await a.sync.sync();
    for (const d of [a, b]) {
      const tr = d.t(t.id);
      expect(tr.loops.get(idA)).toEqual(new LoopRange(0.25, 0.5));
      expect(tr.loops.get(idB)).toEqual(new LoopRange(0.75, 1));
      // the later change decides which loop is shown
      expect(tr.loopId).toBe(idB);
      expect(tr.settings.loopStart).toBe(0.75);
    }
  });

  it('changing one loop and deleting another on two devices: both changes remain', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const b = await device(cloud, 2);
    const t = await a.add('a.mp3');
    // Two loops: x (active on A) and y, known on both devices.
    tick();
    a.library.updateSettings(t.id, a.t(t.id).settings.copyWith({ loopStart: 0.25, loopEnd: 0.5 }));
    const x = a.t(t.id).loopId as string;
    a.library.updateSettings(t.id, a.t(t.id).settings.copyWith({ loopStart: 0, loopEnd: 0 }));
    tick();
    a.library.updateSettings(t.id, a.t(t.id).settings.copyWith({ loopStart: 1.25, loopEnd: 1.5 }));
    const y = a.t(t.id).loopId as string;
    expect(a.t(t.id).loops.get(x) ?? null, 'x was cleared').toBeNull();
    await a.sync.sync();
    await b.sync.sync();
    // A changes y; B clears y (deletes it) and sets a new loop z.
    tick();
    a.library.updateSettings(t.id, a.t(t.id).settings.copyWith({ loopStart: 1.25, loopEnd: 1.75 }));
    tick();
    b.library.updateSettings(t.id, b.t(t.id).settings.copyWith({ loopStart: 0, loopEnd: 0 }));
    tick();
    b.library.updateSettings(t.id, b.t(t.id).settings.copyWith({ loopStart: 2, loopEnd: 2.25 }));
    const z = b.t(t.id).loopId as string;
    await b.sync.sync();
    await a.sync.sync();
    await b.sync.sync();
    for (const d of [a, b]) {
      const rec = d.library.state.tracks.get(t.id)?.values;
      expect(rec?.get(`loops.${y}`) ?? null, 'deleted by B after A changed it').toBeNull();
      expect(rec?.get(`loops.${z}`)).toEqual({ start: 2.0, end: 2.25 });
      expect(d.t(t.id).loopId).toBe(z);
    }
  });

  it('loop from format 2 before #37 is taken over with the fixed ID «0»', () => {
    const t = Track.fromShared(
      'h',
      new Map<string, Json>([
        ['fileName', 'h.mp3'],
        ['loop', { enabled: true, start: 1.5, end: 3 }],
      ]),
    );
    expect(t.loopId).toBe('0');
    expect(t.settings.loopEnabled).toBe(true);
    expect(t.settings.loopEnd).toBe(3);
    expect(t.toShared().get('loops.0')).toEqual({ start: 1.5, end: 3.0 });
  });
});

describe("#37/AK5 «don't upload» per track and «sync» per folder", () => {
  it('excluded files stay here, their metadata travel along', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const b = await device(cloud, 2);
    const keep = await a.add('keep.mp3');
    const priv = await a.add('private.mp3');
    const f = a.library.createFolder('Nur hier');
    const inFolder = await a.add('folder.mp3', { folderId: f.id });
    a.library.setNoUpload(new Set([priv.id]), true);
    a.library.setFolderSync(f.id, false);
    await a.sync.sync();
    expect([...cloud.files.keys()].filter((k) => k.startsWith('audio/'))).toEqual([`audio/${keep.id}.mp3`]);
    const s = cloudState(cloud);
    expect(s.tracks.get(priv.id)?.values.get('noUpload')).toBe(true);
    expect(s.tracks.get(inFolder.id)?.values.get('folderId')).toBe(f.id);
    expect(s.folders.get(f.id)?.values.get('sync')).toBe(false);

    await b.sync.sync();
    expect(new Set(b.library.tracks.map((t) => t.id))).toEqual(new Set([keep.id, priv.id, inFolder.id]));
    expect(b.library.hasFile(keep.id)).toBe(true);
    for (const id of [priv.id, inFolder.id]) {
      expect(b.library.hasFile(id)).toBe(false);
      expect(b.sync.inCloud(id), '«File only on one device»').toBe(false);
    }
    // still visible after a restart of B
    const again = await reload(b);
    expect(again.track(priv.id)).not.toBeNull();
    expect(again.hasFile(priv.id)).toBe(false);
  });

  it('switching on uploads, switching off removes the file from the cloud', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const t = await a.add('a.mp3');
    const audio = `audio/${t.id}.mp3`;
    a.library.setNoUpload(new Set([t.id]), true);
    await a.sync.sync();
    expect(cloud.files.has(audio)).toBe(false);
    tick();
    a.library.setNoUpload(new Set([t.id]), false);
    await a.sync.sync();
    expect(cloud.files.has(audio)).toBe(true);
    const f = a.library.createFolder('F');
    a.library.moveTracks(new Set([t.id]), f.id);
    tick();
    a.library.setFolderSync(f.id, false);
    await a.sync.sync();
    expect(cloud.files.has(audio)).toBe(false);
  });

  it('deleted track: tombstone in the device files, file gone from the cloud and from other devices', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const b = await device(cloud, 2);
    const t = await a.add('a.mp3');
    await a.sync.sync();
    await b.sync.sync();
    expect([...b.store.files.keys()]).toContain(`Tracks/${t.id}.mp3`);
    tick();
    a.library.delete(new Set([t.id]));
    await a.sync.sync();
    expect(cloud.files.has(`audio/${t.id}.mp3`)).toBe(false);
    expect(cloudState(cloud).tracks.get(t.id)?.alive).toBe(false);
    await b.sync.sync();
    expect(b.library.track(t.id)).toBeNull();
    expect([...b.store.files.keys()]).not.toContain(`Tracks/${t.id}.mp3`);
  });

  it('on demand (phone, browser): the file is loaded when played', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const b = await device(cloud, 2, { eager: false });
    const t = await a.add('a.mp3');
    await a.sync.sync();
    await b.sync.sync();
    expect(b.library.hasFile(t.id)).toBe(false);
    expect(b.sync.inCloud(t.id)).toBe(true);
    expect(b.sync.pending).toEqual([]);
    expect(await b.sync.fetchAudio(b.t(t.id))).toBe(true);
    expect(b.library.hasFile(t.id)).toBe(true);
    expect(await b.library.readAudio(b.t(t.id))).toEqual(sources.get('a.mp3'));
  });
});

describe('#37/AK6, #53/AK7 the last 5 own states remain under backup/<device-id>/', () => {
  it('#53/AK7 before every write the previous own file goes to backup/<device-id>/state-<n>.json', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const b = await device(cloud, 2);
    const t = await a.add('a.mp3');
    const previous: Uint8Array[] = [];
    for (let i = 0; i < 8; i++) {
      tick();
      a.library.editMetadata(t.id, { title: `Stand ${i}`, artist: null });
      const before = cloud.files.get(ownName(a.library));
      if (before !== undefined) previous.push(before);
      await a.sync.sync();
      await b.sync.sync();
    }
    const id = a.library.device.deviceId;
    const backups = new Map([...cloud.files].filter(([k]) => k.startsWith(`backup/${id}/`)));
    expect(new Set(backups.keys())).toEqual(new Set([1, 2, 3, 4, 5].map((n) => CloudSync.backupName(id, n))));
    expect(CloudSync.backupName(id, 3)).toBe(`backup/${id}/state-3.json`);
    const kept = new Set([...backups.values()].map(text));
    expect(kept).toEqual(new Set(previous.reverse().slice(0, 5).map(text)));
    // only own states: b's backups are under its own ID
    for (const k of [...cloud.files.keys()].filter((k) => k.startsWith('backup/') && !k.startsWith(`backup/${id}/`))) {
      expect(k.startsWith(`backup/${b.library.device.deviceId}/`)).toBe(true);
    }
    // the backup is written before the own file each time
    const writes = cloud.requests.filter((r) => r.startsWith(`put backup/${id}/`) || r === `put ${ownName(a.library)}`);
    for (let i = 0; i < writes.length; i++) {
      if (writes[i]?.startsWith('put backup/') === true) expect(writes[i + 1]).toBe(`put ${ownName(a.library)}`);
    }
  });

  it('no backup when nothing changes', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    await a.add('a.mp3');
    await a.sync.sync();
    await a.sync.sync();
    expect([...cloud.files.keys()].filter((k) => k.startsWith('backup/'))).toEqual([]);
  });
});

describe('#37 triggers: start, change (delayed, combined), foreground', () => {
  it('#92/AK1 start and resume sync; several changes are sent together once', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const t = await a.add('a.mp3');
    a.library.onLocalChange = () => a.sync.localChanged();
    await a.sync.start();
    expect([...cloudState(cloud).tracks.keys()]).toEqual([t.id]);
    const writes = deviceWrites(cloud);
    for (let i = 0; i < 5; i++) {
      tick();
      a.library.editMetadata(t.id, { title: `T${i}`, artist: null });
    }
    expect(deviceWrites(cloud), 'delayed').toBe(writes);
    // #92/AK1: wait for the delayed sync to finish, not for a fixed time
    await eventually(
      () => deviceWrites(cloud) > writes && a.sync.status === 'idle',
      'delayed sync after the last change',
    );
    expect(deviceWrites(cloud), 'five changes are sent together once').toBe(writes + 1);
    expect(cloudState(cloud).tracks.get(t.id)?.values.get('title')).toBe('T4');
    // another device changed something; coming back to the foreground fetches it
    const other = 'ffffffffffffffff';
    const s = cloudState(cloud);
    cloud.putDirect(
      CloudSync.deviceName(other),
      CloudSync.encodeDevice(
        s.copyWith({
          settings: s.settings.update(
            new Map([['sortOrder', 'alphabetical']]),
            new Hlc(clock.now.getTime() + 5000, 0, other),
          ),
        }),
        other,
        1,
        clock.now,
      ),
    );
    a.sync.resumed();
    await eventually(
      () => a.library.sortOrder === 'alphabetical' && a.sync.status === 'idle',
      "resumed() fetches the other device's state",
    );
    expect(a.library.sortOrder).toBe('alphabetical');
  });

  it('a sync requested while one runs follows right after it', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    cloud.beforePut = () => gate;
    await a.add('a.mp3');
    const first = a.sync.sync();
    const second = a.sync.sync();
    expect(first).toBe(second);
    open();
    await first;
    expect(a.sync.status).toBe('idle');
  });

  it('#37 the app syncs on start and after a change (with the InMemoryProvider)', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    a.library.onLocalChange = () => a.sync.localChanged();
    await a.sync.start();
    expect([...cloud.files.keys()]).toContain(CloudSync.deviceName(a.library.device.deviceId));
    await a.add('a.mp3');
    // #95/AK1: wait for the upload (a state, not a time)
    await eventually(() => [...cloud.files.keys()].some((k) => k.startsWith('audio/')), 'audio file uploaded');
    expect([...cloud.files.keys()].filter((k) => k.startsWith('audio/'))).toHaveLength(1);
  });
});

describe('#104 the purge horizon applies only after the first sync', () => {
  // Example of the issue: A imports X and folder F, syncs, deletes both and purges them 91 days later (the device
  // files then have a horizon). B has its own library with Y and folder G, last changed before the horizon, and syncs
  // for the first time after it.
  async function purgedCloud(o: { bSyncsEarly?: boolean } = {}) {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const b = await device(cloud, 2);
    const x = await a.add('x.mp3');
    const f = a.library.createFolder('F');
    await a.sync.sync();
    if (o.bSyncsEarly === true) await b.sync.sync();
    tick();
    const g = b.library.createFolder('G');
    const y = await b.add('y.mp3', { folderId: g.id });
    tick();
    a.library.delete(new Set([x.id]));
    a.library.deleteFolder(f.id);
    await a.sync.sync();
    tick(91 * DAY);
    await a.sync.sync();
    expect(cloudState(cloud).purged).not.toBeNull();
    expect(cloudState(cloud).tracks.get(x.id)).toBeUndefined();
    // without #104 the horizon would kill Y and G on b's first sync
    const horizon = cloudState(cloud).purged as Hlc;
    expect(b.library.state.tracks.get(y.id)?.latest?.lt(horizon)).toBe(true);
    expect(b.library.state.folders.get(g.id)?.latest?.lt(horizon)).toBe(true);
    return { a, b, cloud, x, y };
  }

  it('#104/AK2 a track of a device syncing for the first time stays on both devices, with its audio', async () => {
    const { a, b, cloud, y } = await purgedCloud();
    expect(b.library.device.synced).toBe(false);
    await b.sync.sync();
    await a.sync.sync();
    expect(b.library.device.synced).toBe(true);
    for (const d of [a, b]) {
      expect(d.library.track(y.id)).not.toBeNull();
      expect(d.library.hasFile(y.id)).toBe(true);
    }
    expect(await b.library.readAudio(b.t(y.id))).toEqual(sources.get('y.mp3'));
    expect([...b.store.files.keys()]).toContain(`Tracks/${y.id}.mp3`);
    expect([...cloud.files.keys()]).toContain(`audio/${y.id}.mp3`);
    expect(cloudState(cloud).tracks.get(y.id)?.alive).toBe(true);
  });

  it('#104/AK3 a folder of a device syncing for the first time stays on both devices, with its tracks', async () => {
    const { a, b, y } = await purgedCloud();
    const g = b.t(y.id).folderId as string;
    await b.sync.sync();
    await a.sync.sync();
    for (const d of [a, b]) {
      expect(d.library.folders.map((f) => f.id)).toContain(g);
      expect(d.t(y.id).folderId).toBe(g);
    }
  });

  it('#104/AK4 a device that has synced before still loses what was deleted and purged', async () => {
    const { a, b, x } = await purgedCloud({ bSyncsEarly: true });
    expect(b.library.device.synced).toBe(true);
    // offline since before the deletion
    expect(b.library.track(x.id)).not.toBeNull();
    await b.sync.sync();
    await a.sync.sync();
    for (const d of [a, b]) {
      expect(d.library.track(x.id)).toBeNull();
      expect(d.library.folders.map((f) => f.name)).not.toContain('F');
    }
  });

  it('#104 the flag is kept in device.json and read again', async () => {
    const { b } = await purgedCloud();
    const deviceJson = () => JSON.parse(text(b.store.files.get(DeviceSettings.fileName))) as { [k: string]: Json };
    expect('synced' in deviceJson()).toBe(false);
    await b.sync.sync();
    expect(deviceJson()['synced']).toBe(true);
    expect((await DeviceSettings.load(b.store)).synced).toBe(true);
  });

  it('#104 the first device to sync (empty cloud) counts as synced after its upload', async () => {
    const a = await device(new InMemoryProvider(), 1);
    await a.add('a.mp3');
    await a.sync.sync();
    expect(a.library.device.synced).toBe(true);
  });

  it('#104 a device.json without the flag: a state with foreign stamps counts as synced', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const b = await device(cloud, 2);
    await a.add('a.mp3');
    await a.sync.sync();
    await b.sync.sync();
    b.store.files.set(DeviceSettings.fileName, bytes(JSON.stringify({ deviceId: b.library.device.deviceId })));
    const again = await reload(b);
    expect(again.device.synced).toBe(true);
    const fresh = await device(new InMemoryProvider(), 3);
    await fresh.add('b.mp3');
    expect(fresh.library.device.synced).toBe(false);
  });

  it('#108/AK1 a library with only its own stamps does not count as synced after a restart', async () => {
    const fresh = await device(new InMemoryProvider(), 3);
    const b = await fresh.add('b.mp3');
    const again = await reload(fresh);
    expect(again.track(b.id)).not.toBeNull();
    expect(again.device.synced).toBe(false);
  });

  it('#108/AK1 a horizon ahead of the own clock does not kill own tracks on the first merge', async () => {
    // the other device's clock runs a day ahead: its horizon lies after everything stamped here
    const b = await device(new InMemoryProvider(), 2);
    const y = await b.add('y.mp3');
    const horizon = new Hlc(clock.now.getTime() + DAY, 0, 'a');
    const remote = SharedState.empty.copyWith({ purged: horizon });
    expect(remote.latest).toBeNull(); // only the horizon tells the clock
    await b.library.mergeRemote(remote);
    expect(b.library.track(y.id)).not.toBeNull();
    expect(b.library.state.tracks.get(y.id)?.latest?.gt(horizon)).toBe(true);
    expect(b.library.device.synced).toBe(true);
  });
});

describe('#107 ask before own tracks and folders are lost to the purge horizon', () => {
  // Example of the issue: A and B have synced. B stays offline for 91 days and imports Y meanwhile (and creates
  // folder G); A deletes X in that time and purges the tombstone. Y and G were last changed before the horizon.
  async function offline91(o: { folder?: boolean } = {}) {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const b = await device(cloud, 2);
    const x = await a.add('x.mp3');
    const t = await a.add('t.mp3');
    await a.sync.sync();
    await b.sync.sync();
    expect(b.library.device.synced).toBe(true);
    tick();
    const y = await b.add('y.mp3');
    if (o.folder === true) {
      // G holds T, a track the other devices know: it stays in any case
      const g = b.library.createFolder('G');
      b.library.moveTracks(new Set([t.id]), g.id);
    }
    tick();
    a.library.delete(new Set([x.id]));
    await a.sync.sync();
    tick(91 * DAY);
    await a.sync.sync();
    const horizon = cloudState(cloud).purged as Hlc;
    expect(b.library.state.tracks.get(y.id)?.latest?.lt(horizon)).toBe(true);
    return { a, b, cloud, x, y };
  }

  function expectHeld(b: Device, cloud: InMemoryProvider, y: Track): void {
    expect(b.library.heldNames).toContain(y.title);
    expect(b.library.track(y.id)).not.toBeNull();
    expect(b.store.files.get(`Tracks/${y.id}.mp3`)).toEqual(sources.get('y.mp3'));
    // held back: neither the record nor the audio file goes to the cloud
    expect(cloudState(cloud).tracks.get(y.id)).toBeUndefined();
    expect([...cloud.files.keys()]).not.toContain(`audio/${y.id}.mp3`);
  }

  it('#107/AK1 the sync asks before Y is lost; until the answer Y and its file stay unchanged', async () => {
    const { a, b, cloud, x, y } = await offline91();
    const before = b.library.state.tracks.get(y.id)?.toJson();
    await b.sync.sync();
    expect(b.library.heldNames).toEqual([y.title]);
    expectHeld(b, cloud, y);
    expect(b.library.device.heldTracks).toEqual(new Set([y.id]));
    // the rest is synced: X's deletion has reached b
    expect(b.library.track(x.id)).toBeNull();
    expect(b.sync.status).toBe('idle');
    await b.sync.sync();
    expect((await reload(b)).state.tracks.get(y.id), 'held records are not part of the shared state').toBeUndefined();
    expect(b.library.heldNames).toEqual([y.title]);
    const again = await reload(b);
    expect(again.track(y.id)).not.toBeNull();
    expect(again.heldNames).toEqual([y.title]);
    // the record in library.json is unchanged
    const saved = JSON.parse(text(b.store.files.get('library.json'))) as { tracks: { [k: string]: Json } };
    expect(saved.tracks[y.id]).toEqual(before);
    await a.sync.sync();
    expect(a.library.track(y.id)).toBeNull();
  });

  it('#107/AK2 «Keep»: Y stays on B with its file and reaches A and the cloud; X does not come back', async () => {
    const { a, b, cloud, x, y } = await offline91();
    await b.sync.sync();
    await b.library.keepHeld();
    expect(b.library.heldNames).toEqual([]);
    expect(b.library.device.heldTracks.size).toBe(0);
    await b.sync.sync();
    await a.sync.sync();
    for (const d of [a, b]) {
      expect(d.library.track(y.id)).not.toBeNull();
      expect(d.library.hasFile(y.id)).toBe(true);
      expect(d.library.track(x.id), 'X came back').toBeNull();
      expect(d.library.heldNames).toEqual([]);
    }
    expect(await a.library.readAudio(a.t(y.id))).toEqual(sources.get('y.mp3'));
    expect(cloudState(cloud).tracks.get(y.id)?.alive).toBe(true);
    expect(cloudState(cloud).tracks.get(x.id)).toBeUndefined();
    expect([...cloud.files.keys()]).toContain(`audio/${y.id}.mp3`);
    // a further sync asks nothing
    await b.sync.sync();
    expect(b.library.heldNames).toEqual([]);
  });

  it('#107/AK3 «Remove»: Y is deleted on B with its audio file, as before', async () => {
    const { a, b, cloud, x, y } = await offline91();
    await b.sync.sync();
    await b.library.removeHeld();
    expect(b.library.track(y.id)).toBeNull();
    expect([...b.store.files.keys()]).not.toContain(`Tracks/${y.id}.mp3`);
    expect(b.library.state.tracks.get(y.id)).toBeUndefined();
    expect(b.library.heldNames).toEqual([]);
    await b.sync.sync();
    await a.sync.sync();
    for (const d of [a, b]) {
      expect(d.library.track(y.id)).toBeNull();
      expect(d.library.track(x.id)).toBeNull();
      expect(d.library.heldNames).toEqual([]);
    }
    expect([...cloud.files.keys()]).not.toContain(`audio/${y.id}.mp3`);
    expect((await reload(b)).track(y.id)).toBeNull();
  });

  it('#107/AK4 a folder: held, then kept with its tracks', async () => {
    const { a, b, y } = await offline91({ folder: true });
    const g = b.library.folders[0]?.id as string;
    expect(b.library.folders).toHaveLength(1);
    await b.sync.sync();
    expect(b.library.heldNames).toEqual(['G', y.title]);
    expect(b.library.device.heldFolders).toEqual(new Set([g]));
    expect(b.library.state.folders.get(g)).toBeUndefined();
    await b.library.keepHeld();
    await b.sync.sync();
    await a.sync.sync();
    for (const d of [a, b]) {
      expect(d.library.folders.map((f) => f.id)).toEqual([g]);
      expect(d.library.tracks.find((t) => t.title === 't')?.folderId).toBe(g);
    }
  });

  it('#107/AK4 a folder: removed, its tracks stay', async () => {
    const { a, b } = await offline91({ folder: true });
    const t = b.library.tracks.find((x) => x.title === 't') as Track;
    await b.sync.sync();
    await b.library.removeHeld();
    expect(b.library.folders).toEqual([]);
    await b.sync.sync();
    await a.sync.sync();
    for (const d of [a, b]) {
      expect(d.library.folders).toEqual([]);
      expect(d.library.track(t.id)).not.toBeNull();
      expect(d.t(t.id).folderId).toBeNull();
      expect(d.library.hasFile(t.id)).toBe(true);
    }
  });

  it('#107/AK5 unanswered: nothing lost, asked again on the next sync, also after a restart or offline', async () => {
    const { a, b, cloud, y } = await offline91();
    await b.sync.sync();
    expectHeld(b, cloud, y);
    // offline again
    cloud.offline = true;
    await b.sync.sync();
    cloud.offline = false;
    expectHeld(b, cloud, y);
    // restart: a new library and sync on the same store
    const lib = await reload(b);
    expect(lib.heldNames).toEqual([y.title]);
    expect(lib.track(y.id)).not.toBeNull();
    expect(lib.uploadable(lib.track(y.id) as Track)).toBe(false);
    const sync = new CloudSync(cloud, lib, { now: () => clock.now });
    onTestFinished(() => sync.dispose());
    tick();
    await sync.sync();
    expect(lib.heldNames).toEqual([y.title]);
    expect(lib.track(y.id)).not.toBeNull();
    expect(b.store.files.get(`Tracks/${y.id}.mp3`)).toEqual(sources.get('y.mp3'));
    expect(cloudState(cloud).tracks.get(y.id)).toBeUndefined();
    await a.sync.sync();
    expect(a.library.track(y.id)).toBeNull();
    // answered after the restart
    await lib.keepHeld();
    await sync.sync();
    await a.sync.sync();
    expect(a.library.track(y.id)).not.toBeNull();
  });

  it('#107/AK5 a held track changed here is no longer at risk and syncs without a question', async () => {
    const { a, b, y } = await offline91();
    await b.sync.sync();
    tick();
    b.library.editMetadata(y.id, { title: 'Y2' });
    await b.sync.sync();
    await a.sync.sync();
    expect(b.library.heldNames).toEqual([]);
    expect(a.t(y.id).title).toBe('Y2');
  });

  it('#107/AK5 a held track deleted here before the answer stays deleted with «Keep» and keeps its tombstone with «Remove»', async () => {
    for (const keep of [true, false]) {
      const { a, b, y } = await offline91();
      await b.sync.sync();
      tick();
      b.library.delete(new Set([y.id]));
      expect(b.library.state.tracks.get(y.id), 'held until the next sync').toBeUndefined();
      if (keep) await b.library.keepHeld();
      else await b.library.removeHeld();
      expect(b.library.track(y.id)).toBeNull();
      await b.sync.sync();
      await a.sync.sync();
      expect(b.library.state.tracks.get(y.id)?.alive, `${keep}`).toBe(false);
      expect(a.library.track(y.id)).toBeNull();
      expect(b.library.heldNames).toEqual([]);
    }
  });

  it('#107/AK6 an ordinary sync and a first sync (#104) ask nothing', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const b = await device(cloud, 2);
    await a.add('a.mp3');
    await a.sync.sync();
    await b.add('b.mp3');
    await b.sync.sync();
    await a.sync.sync();
    for (const d of [a, b]) expect(d.library.heldNames).toEqual([]);
    // a horizon in the cloud; c syncs for the first time with an own track from before it
    const c = await device(cloud, 3);
    const z = await c.add('z.mp3');
    tick();
    a.library.delete(new Set([(a.library.tracks[0] as Track).id]));
    await a.sync.sync();
    tick(91 * DAY);
    await a.sync.sync();
    expect((cloudState(cloud).purged as Hlc).gt(c.library.state.tracks.get(z.id)?.latest as Hlc)).toBe(true);
    await c.sync.sync();
    expect(c.library.heldNames).toEqual([]);
    expect(c.library.device.heldTracks.size).toBe(0);
    expect(c.library.track(z.id)).not.toBeNull();
    await b.sync.sync();
    expect(b.library.heldNames).toEqual([]);
  });
});
