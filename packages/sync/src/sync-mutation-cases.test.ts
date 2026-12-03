// #177: rules of the sync engine and the in-memory storage found by mutation testing of the TypeScript port (Stryker),
// one per test, in addition to the tests ported from the Flutter app. Libraries and storages in memory, never a real
// account or the real library.
import { Hlc, Library, SharedState } from '@woodshed/storage';
import { beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import { CloudError, CloudOffline } from './cloud-provider.ts';
import { InMemoryProvider, UnsupportedError } from './in-memory-provider.ts';
import { CloudSync, SyncTooNew } from './sync-engine.ts';
import { DAY, Device, bytes, clock, device, ownName, resetClock, sources, text, tick } from './testing/harness.ts';

beforeEach(() => {
  resetClock();
  sources.clear();
});

/** A storage whose audio listing or deletes can fail, and whose reads can miss a file. */
class Flaky extends InMemoryProvider {
  /** Goes offline when `audio/` is listed. */
  dropAtAudio = false;
  /** Deletes of these names fail with CloudError. */
  failDelete: ((name: string) => boolean) | null = null;
  /** Reads of these names find nothing. */
  missing: ((name: string) => boolean) | null = null;

  override async list(prefix: string) {
    if (prefix === 'audio/' && this.dropAtAudio) this.offline = true;
    return super.list(prefix);
  }
  override async delete(name: string) {
    if (this.failDelete?.(name) === true) {
      this.requests.push(`delete ${name}`);
      throw new CloudError('delete refused');
    }
    return super.delete(name);
  }
  override async get(name: string) {
    if (this.missing?.(name) === true) {
      this.requests.push(`get ${name}`);
      return null;
    }
    return super.get(name);
  }
}

/** Calls `sync()` once more while the first sync runs (as soon as it says «syncing»). */
function syncAgainWhileRunning(s: CloudSync): void {
  let once = true;
  s.listen(() => {
    if (once && s.status === 'syncing') {
      once = false;
      // After the running sync is registered, so this one only asks for another round.
      queueMicrotask(() => void s.sync());
    }
  });
}

describe('#37/AK7 InMemoryProvider details', () => {
  it('versions count up; errors name the reason', async () => {
    const c = new InMemoryProvider();
    expect(await c.put('a', bytes('1'))).toBe('v1');
    c.putDirect('b', bytes('2'));
    expect(c.versionOf('b')).toBe('v2');
    c.abortPut = (n) => n === 'a';
    await expect(c.put('a', bytes('3'))).rejects.toThrow('upload of a aborted');
    c.offline = true;
    await expect(c.get('a')).rejects.toThrow('in-memory provider offline');
    const e = new UnsupportedError('x');
    expect([e.name, e.message]).toEqual(['UnsupportedError', 'x']);
  });

  it('a conditional put on a missing file is a version conflict', async () => {
    const c = new InMemoryProvider();
    await expect(c.put('new', bytes('1'), { ifVersion: 'v9' })).rejects.toThrow('VersionConflict(new)');
  });

  it('putDirect stores a copy', () => {
    const c = new InMemoryProvider();
    const b = bytes('abc');
    c.putDirect('x', b);
    b[0] = 0;
    expect(text(c.files.get('x'))).toBe('abc');
  });

  it('SyncTooNew names the version', () => {
    const e = new SyncTooNew(3);
    expect([e.name, e.message, e.version]).toEqual(['SyncTooNew', 'SyncTooNew(3)', 3]);
  });
});

describe('#53/AK9 format.json in detail', () => {
  it('a format.json of «null» or with a library ID that is no UTF-8 is written again', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    await a.sync.sync();
    const id = a.library.device.libraryId as string;
    for (const f of [
      bytes('null'),
      new Uint8Array([...bytes('{"formatVersion": 2, "libraryId": "'), 0xff, ...bytes('"}')]),
    ]) {
      cloud.putDirect(CloudSync.formatName, f);
      await a.sync.sync();
      expect(a.sync.status).toBe('idle');
      expect(JSON.parse(text(cloud.files.get(CloudSync.formatName)))).toEqual({ formatVersion: 2, libraryId: id });
    }
    // a device file that is no UTF-8 is unreadable as well
    expect(() =>
      CloudSync.decodeDevice('devices/00000000000000aa.json', new Uint8Array([...bytes('{"x": "'), 0xff, 0x22, 0x7d])),
    ).toThrow('unreadable');
  });

  it('without a given random source the library ID is 32 hex digits', async () => {
    const cloud = new InMemoryProvider();
    const d = new Device(cloud, 1);
    await d.library.load();
    const s = new CloudSync(cloud, d.library);
    onTestFinished(() => s.dispose());
    await s.sync();
    expect(d.library.device.libraryId).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe('#37 one sync after another', () => {
  it('a sync requested while one runs follows it; not after offline, too new or another library', async () => {
    let seed = 0;
    // Requests of one sync, with or without a second sync requested while it runs.
    async function requests(
      make: () => InMemoryProvider,
      again: boolean,
      prepare?: (d: Device) => Promise<void>,
    ): Promise<number> {
      const cloud = make();
      const d = await device(cloud, ++seed);
      if (prepare) await prepare(d);
      if (again) syncAgainWhileRunning(d.sync);
      await d.sync.sync();
      return cloud.requests.length;
    }
    const idle = (): InMemoryProvider => new InMemoryProvider();
    expect(await requests(idle, true)).toBeGreaterThan(await requests(idle, false));
    const offline = (): InMemoryProvider => {
      const c = new InMemoryProvider();
      c.offline = true;
      return c;
    };
    expect(await requests(offline, true)).toBe(await requests(offline, false));
    const newer = (): InMemoryProvider => {
      const c = new InMemoryProvider();
      c.putDirect(CloudSync.formatName, bytes('{"formatVersion": 3}'));
      return c;
    };
    expect(await requests(newer, true)).toBe(await requests(newer, false));
    const foreign = (): InMemoryProvider => {
      const c = new InMemoryProvider();
      c.putDirect(CloudSync.formatName, CloudSync.encodeFormat('e'.repeat(32)));
      return c;
    };
    const other = async (d: Device): Promise<void> => {
      await d.library.setLibraryId('d'.repeat(32));
    };
    expect(await requests(foreign, true, other)).toBe(await requests(foreign, false, other));
  });

  it('a change keeps the backoff of a state that waits (only one given up gets another chance)', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    let aborts = 1;
    cloud.abortPut = (name) => name === ownName(a.library) && aborts-- > 0;
    await a.sync.sync();
    expect(a.sync.pending.map((x) => [x.key, x.parked])).toEqual([['state', false]]);
    const reads = cloud.countOf('list devices/');
    a.sync.localChanged();
    await a.sync.sync();
    expect(cloud.countOf('list devices/'), 'still waiting for its backoff').toBe(reads);
  });

  it('the next retry is due when the earliest waiting task is', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    cloud.abortPut = (name) => name.startsWith('audio/');
    await a.add('a.mp3');
    await a.sync.sync(); // the upload waits 2 s
    tick(1000);
    await a.add('b.mp3');
    await a.sync.sync(); // the first waits 1 s more, the second 2 s
    expect(a.sync.pending.map((x) => x.attempts)).toEqual([1, 1]);
    expect(a.sync.nextRetry).toBe(1000);
  });
});

describe('#53/AK4 audio with a source going offline', () => {
  it('a source lost while listing audio: the other one still syncs, nothing is uploaded there', async () => {
    const x = new InMemoryProvider();
    const y = new Flaky();
    const d = new Device(x, 1, { more: [y] });
    await d.library.load();
    onTestFinished(() => d.sync.dispose());
    await d.add('a.mp3');
    y.dropAtAudio = true;
    await d.sync.sync();
    expect(d.sync.status).toBe('idle');
    expect(d.sync.nextRetry).toBe(2000);
    expect(y.requests.filter((r) => r.startsWith('put audio/'))).toEqual([]);
    expect([...x.files.keys()].some((k) => k.startsWith('audio/'))).toBe(true);
  });

  it('audio/ is listed once per sync', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    await a.add('a.mp3');
    await a.sync.sync();
    expect(cloud.countOf('list audio/')).toBe(1);
  });
});

describe('#53 device files in detail', () => {
  it('other files under devices/ are not read', async () => {
    const cloud = new InMemoryProvider();
    cloud.putDirect('devices/readme.txt', bytes('x'));
    const a = await device(cloud, 1);
    await a.sync.sync();
    expect(cloud.countOf('get devices/readme.txt')).toBe(0);
    expect([...cloud.files.keys()]).toContain('devices/readme.txt');
  });

  it('the own file listed but gone when it is read is written anew', async () => {
    const cloud = new Flaky();
    const a = await device(cloud, 1);
    await a.sync.sync();
    tick();
    await a.add('a.mp3');
    cloud.missing = (name) => name === ownName(a.library);
    await a.sync.sync();
    expect(a.sync.status).toBe('idle');
    expect(a.sync.pending).toEqual([]);
    expect(
      [...cloud.files.keys()].some((k) => k.startsWith('backup/')),
      'nothing read, nothing kept',
    ).toBe(false);
  });

  it('a copy tells nothing about when its device wrote, even an old one', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const other = '00000000000000aa';
    cloud.putDirect(CloudSync.deviceName(other), CloudSync.encodeDevice(SharedState.empty, other, 1, clock.now));
    const later = new Date(clock.now.getTime() + DAY);
    cloud.putDirect(`devices/${other} (1).json`, CloudSync.encodeDevice(SharedState.empty, other, 1, later));
    const old = new Date(clock.now.getTime() - 200 * DAY);
    cloud.putDirect(`devices/${other} (2).json`, CloudSync.encodeDevice(SharedState.empty, other, 1, old));
    await a.sync.sync();
    expect(a.sync.devices.get(other)).toEqual(clock.now);
    expect([...cloud.files.keys()]).toContain(CloudSync.deviceName(other));
    expect([...cloud.files.keys()].filter((k) => k.includes('('))).toEqual([]);
  });

  it('a file without a time of writing is neither stale nor an error', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const j = JSON.parse(text(CloudSync.encodeDevice(SharedState.empty, '00000000000000bb', 1, clock.now))) as {
      written?: number;
    };
    delete j.written;
    cloud.putDirect('devices/00000000000000bb.json', bytes(JSON.stringify(j)));
    tick(400 * DAY);
    await a.sync.sync();
    expect(a.sync.status).toBe('idle');
    expect(a.sync.pending).toEqual([]);
  });

  it('a copy gone before it would be removed leaves no failed task', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const copy = `devices/${a.library.device.deviceId} (1).json`;
    cloud.putDirect(copy, CloudSync.encodeDevice(SharedState.empty, a.library.device.deviceId, 1, clock.now));
    cloud.beforePut = async (name) => {
      if (name === ownName(a.library)) await cloud.delete(copy);
    };
    await a.sync.sync();
    expect(a.sync.pending).toEqual([]);
  });

  it('a copy grown since it was read stays', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const copy = `devices/${a.library.device.deviceId} (1).json`;
    const first = CloudSync.encodeDevice(SharedState.empty, a.library.device.deviceId, 1, clock.now);
    cloud.putDirect(copy, first);
    cloud.beforePut = async (name) => {
      if (name === ownName(a.library)) cloud.putDirect(copy, new Uint8Array([...first, 0x20]));
    };
    await a.sync.sync();
    expect([...cloud.files.keys()]).toContain(copy);
  });

  it('the devices take a newer time of writing from a later source', async () => {
    const x = new InMemoryProvider();
    const y = new InMemoryProvider();
    const d = new Device(x, 1, { more: [y] });
    await d.library.load();
    onTestFinished(() => d.sync.dispose());
    const other = '00000000000000aa';
    const older = new Date(clock.now.getTime() - DAY);
    x.putDirect(CloudSync.deviceName(other), CloudSync.encodeDevice(SharedState.empty, other, 1, older));
    y.putDirect(CloudSync.deviceName(other), CloudSync.encodeDevice(SharedState.empty, other, 2, clock.now));
    await d.sync.sync();
    expect(d.sync.devices.get(other)).toEqual(clock.now);
  });
});

describe('#37/AK5 audio tasks left from an earlier sync', () => {
  it('an upload whose track was deleted meanwhile is dropped', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const t = await a.add('a.mp3');
    let aborts = 1;
    cloud.abortPut = (name) => name.startsWith('audio/') && aborts-- > 0;
    await a.sync.sync();
    expect(a.sync.pending.map((x) => x.key)).toEqual([`up:${t.id}`]);
    tick();
    a.library.delete(new Set([t.id]));
    tick(10000);
    await a.sync.sync();
    expect(a.sync.pending).toEqual([]);
    expect([...cloud.files.keys()].some((k) => k.startsWith('audio/'))).toBe(false);
  });

  it('an upload whose file went missing here is dropped', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    await a.add('a.mp3');
    for (const k of [...a.store.files.keys()]) if (k.startsWith('Tracks/')) a.store.files.delete(k);
    await a.sync.sync();
    expect(a.sync.pending).toEqual([]);
    expect(cloud.requests.filter((r) => r.startsWith('put audio/'))).toEqual([]);
  });

  it('a download whose file arrived meanwhile is not loaded again; one whose track went is dropped', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const t = await a.add('a.mp3');
    const u = await a.add('b.mp3');
    await a.sync.sync();
    const good = new Map([t, u].map((x) => [x.id, cloud.files.get(Library.cloudAudioName(x)) as Uint8Array]));
    for (const x of [t, u]) cloud.putDirect(Library.cloudAudioName(x), bytes('damaged'));
    const b = await device(cloud, 2);
    await b.sync.sync();
    expect(new Set(b.sync.pending.map((x) => x.key))).toEqual(new Set([`down:${t.id}`, `down:${u.id}`]));
    for (const x of [t, u]) cloud.putDirect(Library.cloudAudioName(x), good.get(x.id) as Uint8Array);
    expect(await b.sync.fetchAudio(b.t(t.id))).toBe(true);
    tick();
    b.library.delete(new Set([u.id]));
    tick(10000);
    const gets = cloud.countOf(`get ${Library.cloudAudioName(t)}`);
    await b.sync.sync();
    expect(cloud.countOf(`get ${Library.cloudAudioName(t)}`)).toBe(gets);
    expect(b.sync.pending).toEqual([]);
    expect(b.sync.status).toBe('idle');
  });

  it('a delete whose record was purged meanwhile is dropped; the file stays', async () => {
    const cloud = new Flaky();
    const a = await device(cloud, 1);
    const t = await a.add('a.mp3');
    await a.sync.sync();
    tick();
    a.library.delete(new Set([t.id]));
    let refusals = 1;
    cloud.failDelete = (name) => name.startsWith('audio/') && refusals-- > 0;
    await a.sync.sync();
    expect(a.sync.pending.map((x) => x.key)).toEqual([`rm:${t.id}`]);
    tick(91 * DAY);
    await a.sync.sync();
    expect(a.library.state.tracks.has(t.id)).toBe(false);
    expect(a.sync.pending).toEqual([]);
    expect([...cloud.files.keys()]).toContain(`audio/${t.id}.mp3`);
  });

  it('a delete of a file that may be uploaded again is dropped; the file stays', async () => {
    const cloud = new Flaky();
    const a = await device(cloud, 1);
    const t = await a.add('a.mp3');
    await a.sync.sync();
    tick();
    a.library.setNoUpload(new Set([t.id]), true);
    let refusals = 1;
    cloud.failDelete = (name) => name.startsWith('audio/') && refusals-- > 0;
    await a.sync.sync();
    expect(a.sync.pending.map((x) => x.key)).toEqual([`rm:${t.id}`]);
    tick();
    a.library.setNoUpload(new Set([t.id]), false);
    tick(10000);
    await a.sync.sync();
    expect(a.sync.pending).toEqual([]);
    expect([...cloud.files.keys()]).toContain(`audio/${t.id}.mp3`);
  });
});

describe('#37/AK3 offline', () => {
  it('CloudOffline from a source is no failure of a task', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    cloud.offline = true;
    await a.sync.sync();
    expect(a.sync.pending.map((x) => [x.key, x.attempts, x.lastError])).toEqual([['state', 0, null]]);
    expect(new CloudOffline() instanceof Error).toBe(true);
  });
});

describe('#116 a track replaced elsewhere (trimmed)', () => {
  /** Writes the state of `a` as another device whose record of `id` names a successor, stamped later. */
  function replaceElsewhere(cloud: InMemoryProvider, own: string, id: string): void {
    const file = CloudSync.decodeDevice(own, cloud.files.get(own) as Uint8Array);
    const rec = file.state.tracks.get(id);
    if (rec === undefined) throw new Error('no record');
    const later = new Hlc(clock.now.getTime() + 1000, 0, 'e'.repeat(16));
    const replaced = rec.update(new Map([...rec.values, [Library.replacedByField, 'f'.repeat(64)]]), later);
    const tracks = new Map(file.state.tracks).set(id, replaced);
    const other = 'e'.repeat(16);
    cloud.putDirect(
      CloudSync.deviceName(other),
      CloudSync.encodeDevice(file.state.copyWith({ tracks }), other, 1, clock.now),
    );
  }

  it('a delete that waits when the track is replaced still removes its file', async () => {
    const cloud = new Flaky();
    const a = await device(cloud, 1);
    const t = await a.add('a.mp3');
    await a.sync.sync();
    tick();
    a.library.setNoUpload(new Set([t.id]), true);
    cloud.failDelete = (name) => name === Library.cloudAudioName(t);
    await a.sync.sync();
    expect(a.sync.pending.map((x) => x.key)).toEqual([`rm:${t.id}`]);
    cloud.failDelete = null;
    replaceElsewhere(cloud, ownName(a.library), t.id);
    tick(10000);
    await a.sync.sync();
    expect(a.library.track(t.id)).toBeNull();
    expect(a.sync.pending).toEqual([]);
    expect(cloud.files.has(Library.cloudAudioName(t))).toBe(false);
  });
});

describe('#37/AK5 audio plan in detail', () => {
  it('no delete is planned for a track that stays in the cloud', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const b = await device(cloud, 2);
    await a.add('a.mp3');
    const seen = new Set<string>();
    for (const d of [a, b]) d.sync.listen(() => d.sync.pending.forEach((x) => seen.add(x.key)));
    await a.sync.sync();
    await b.sync.sync();
    tick();
    await a.sync.sync();
    await b.sync.sync();
    expect([...seen].filter((k) => k.startsWith('rm:'))).toEqual([]);
  });

  it('a file of a deleted track without an extension is removed as well', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const t = await a.add('a.mp3');
    await a.sync.sync();
    await cloud.delete(Library.cloudAudioName(t));
    cloud.putDirect(`audio/${t.id}`, bytes('audio'));
    tick();
    a.library.delete(new Set([t.id]));
    await a.sync.sync();
    expect([...cloud.files.keys()].filter((k) => k.startsWith('audio/'))).toEqual([]);
  });

  it('the next retry follows the earliest waiting task, not the first one', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const t = await a.add('a.mp3');
    cloud.abortPut = (name) => name.startsWith('audio/');
    await a.sync.sync();
    tick(10000);
    const u = await a.add('b.mp3');
    await a.sync.sync();
    expect(a.sync.pending.map((x) => [x.key, x.attempts])).toEqual([
      [`up:${t.id}`, 2],
      [`up:${u.id}`, 1],
    ]);
    expect(a.sync.nextRetry).toBe(2000);
  });
});

describe('#53/AK6 a conflict copy that changed after it was read', () => {
  it('stays when it shrank meanwhile', async () => {
    class Grows extends InMemoryProvider {
      reads = 0;
      override async get(name: string) {
        const f = await super.get(name);
        if (f === null || !name.endsWith(' (1).json') || this.reads++ === 0) return f;
        return { ...f, bytes: f.bytes.slice(0, -1) };
      }
    }
    const cloud = new Grows();
    const a = await device(cloud, 1);
    await a.add('a.mp3');
    await a.sync.sync();
    const copy = ownName(a.library).replace('.json', ' (1).json');
    cloud.putDirect(copy, cloud.files.get(ownName(a.library)) as Uint8Array);
    tick();
    await a.sync.sync();
    expect(cloud.reads).toBe(2);
    expect(cloud.files.has(copy)).toBe(true);
  });
});
