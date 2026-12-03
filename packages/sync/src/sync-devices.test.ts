// #53: sync with one file per device and several sources (docs/KONZEPT-SYNC.md, M1), ported test by test from
// app/test/sync_devices_test.dart. Every test runs against InMemoryProviders and libraries in memory, never a real
// account or the real library. Random tests use fixed seeds and can be repeated. The texts of the message «too new» in
// every language are checked with the UI texts (packages/i18n), not here; NoSync (#53/AK10) is tested in
// cloud-account.test.ts.
import { DeviceSettings, Library, SharedState, Track, sameJson, type Json } from '@woodshed/storage';
import { Random } from '@woodshed/test-kit/random';
import { beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import {
  CloudError,
  type CloudEntry,
  type CloudFile,
  type CloudProvider,
  type CloudQuota,
  type PutOptions,
} from './cloud-provider.ts';
import { InMemoryProvider, UnsupportedError } from './in-memory-provider.ts';
import { CloudSync } from './sync-engine.ts';
import { DAY, MemoryFileStore, bytes, clock, open, resetClock, sources, text, tick } from './testing/harness.ts';

beforeEach(() => {
  resetClock();
  sources.clear();
});

/** One storage as one device sees it: records the requests of this device only. */
class Tap implements CloudProvider {
  readonly requests: string[] = [];
  constructor(readonly inner: CloudProvider) {}

  list(prefix: string): Promise<CloudEntry[]> {
    this.requests.push(`list ${prefix}`);
    return this.inner.list(prefix);
  }
  get(name: string): Promise<CloudFile | null> {
    this.requests.push(`get ${name}`);
    return this.inner.get(name);
  }
  put(name: string, b: Uint8Array, o?: PutOptions): Promise<string> {
    this.requests.push(`put ${name}`);
    return this.inner.put(name, b, o);
  }
  delete(name: string): Promise<void> {
    this.requests.push(`delete ${name}`);
    return this.inner.delete(name);
  }
  quota(): Promise<CloudQuota> {
    return this.inner.quota();
  }
}

/** Another device writes `format.json` right after every write of it through this view. */
class Racing extends Tap {
  constructor(
    readonly store: InMemoryProvider,
    readonly winner: string,
  ) {
    super(store);
  }
  override async put(name: string, b: Uint8Array): Promise<string> {
    const v = await super.put(name, b);
    if (name === CloudSync.formatName) this.store.putDirect(name, CloudSync.encodeFormat(this.winner));
    return v;
  }
}

/** A device with its own library and one or more sources. */
class Node {
  readonly store = new MemoryFileStore();
  readonly library: Library;
  readonly taps: Tap[];
  readonly sync: CloudSync;

  constructor(storages: CloudProvider[], seed: number, o: { eager?: boolean } = {}) {
    this.library = open(this.store, { random: new Random(seed) });
    this.taps = storages.map((s) => new Tap(s));
    this.sync = new CloudSync(this.taps[0] as Tap, this.library, {
      more: this.taps.slice(1),
      eagerDownload: o.eager ?? true,
      now: () => clock.now,
      changeDelay: DAY,
      random: new Random(seed + 1000),
    });
  }

  get id(): string {
    return this.library.device.deviceId;
  }
  get file(): string {
    return CloudSync.deviceName(this.id);
  }

  async add(name: string): Promise<Track> {
    if (!sources.has(name)) sources.set(name, bytes(`audio ${name}`));
    const r = await this.library.importFiles([name]);
    return [...r.imported, ...r.duplicates][0] as Track;
  }

  t(id: string): Track {
    return this.library.track(id) as Track;
  }
}

async function node(storages: CloudProvider[], seed: number, o: { eager?: boolean } = {}): Promise<Node> {
  const n = new Node(storages, seed, o);
  await n.library.load();
  onTestFinished(() => n.sync.dispose());
  return n;
}

/** A storage without conditional writes (#53/AK3), as the engine must expect. */
const plain = () => new InMemoryProvider({ conditional: false });

const pick = <T>(r: Random, items: readonly T[]): T => items[r.nextInt(items.length)] as T;

const shuffle = <T>(r: Random, items: readonly T[]): T[] => {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = r.nextInt(i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
};

/** One random change on `n` (tracks, metadata, loops, folders, deletions, exclusions). */
async function randomChange(r: Random, n: Node): Promise<void> {
  const l = n.library;
  const tracks = l.tracks;
  const t = tracks.length === 0 ? null : pick(r, tracks);
  const op = r.nextInt(8);
  if (op === 0 || op === 1) {
    await n.add(pick(r, ['a.mp3', 'b.mp3', 'c.mp3', 'd.mp3']));
  } else if (op === 2 && t !== null) {
    l.editMetadata(t.id, { title: `T${r.nextInt(5)}`, artist: r.nextBool() ? `A${r.nextInt(3)}` : null });
  } else if (op === 3 && t !== null) {
    const s = r.next();
    l.updateSettings(t.id, t.settings.copyWith({ loopEnabled: r.nextBool(), loopStart: s, loopEnd: s + 1 }));
  } else if (op === 4 && t !== null) {
    l.delete(new Set([t.id]));
  } else if (op === 5) {
    const f = l.createFolder(`F${r.nextInt(3)}`);
    if (t !== null) l.moveTracks(new Set([t.id]), f.id);
  } else if (op === 6 && l.folders.length > 0) {
    l.deleteFolder(pick(r, l.folders).id);
  } else if (t !== null) {
    l.setNoUpload(new Set([t.id]), r.nextBool());
  }
}

/** Every device has the same state and the same tracks. */
function expectConverged(nodes: Node[], reason: string): void {
  const first = nodes[0] as Node;
  const ref = first.library.state.toJson();
  for (const n of nodes) {
    expect(sameJson(n.library.state.toJson(), ref), reason).toBe(true);
    expect(new Set(n.library.tracks.map((t) => t.id)), reason).toEqual(new Set(first.library.tracks.map((t) => t.id)));
  }
}

const devicePuts = (c: InMemoryProvider) => c.requests.filter((r) => r.startsWith('put devices/')).length;
const json = (b: Uint8Array | undefined) => JSON.parse(text(b)) as { [k: string]: Json };

describe('#53/AK1 a device writes only its own file', () => {
  it('random changes on three devices: every write under devices/ is the own file', async () => {
    const r = new Random(5301);
    const cloud = plain();
    const nodes: Node[] = [];
    for (let i = 0; i < 3; i++) nodes.push(await node([cloud], 10 + i));
    for (let step = 0; step < 60; step++) {
      tick(r.nextInt(2000));
      const n = pick(r, nodes);
      if (r.nextInt(3) === 0) await n.sync.sync();
      else await randomChange(r, n);
    }
    for (const n of nodes) await n.sync.sync();
    for (const n of nodes) {
      const tap = n.taps[0] as Tap;
      const writes = tap.requests.filter((q) => q.startsWith('put devices/') || q.startsWith('delete devices/'));
      expect(writes.length).toBeGreaterThan(0);
      for (const w of writes) expect(w).toBe(`put ${n.file}`);
      for (const w of tap.requests.filter((q) => q.startsWith('put backup/'))) {
        expect(w.startsWith(`put backup/${n.id}/`)).toBe(true);
      }
    }
    expect(new Set([...cloud.files.keys()].filter((k) => k.startsWith('devices/')))).toEqual(
      new Set(nodes.map((n) => n.file)),
    );
  });

  it('the device file holds the state, the device, a generation and the time of writing', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    const t = await a.add('a.mp3');
    await a.sync.sync();
    const j = json(cloud.files.get(a.file));
    expect(j['deviceId']).toBe(a.id);
    expect(j['generation']).toBe(1);
    expect(j['written']).toBe(clock.now.getTime());
    expect(j['formatVersion']).toBe(SharedState.formatVersion);
    expect(Object.keys(j['tracks'] as object)).toEqual([t.id]);
    expect(a.file).toBe(`devices/${a.id}.json`);
  });

  it('the device file is the state of the library with three fields more, written as the Flutter app does', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    await a.add('a.mp3');
    await a.sync.sync();
    const written = text(cloud.files.get(a.file));
    const state = JSON.stringify(a.library.state.toJson(), null, 2);
    expect(written).toBe(
      `${state.slice(0, -2)},\n  "deviceId": "${a.id}",\n  "generation": 1,\n  "written": ${clock.now.getTime()}\n}`,
    );
    expect(text(cloud.files.get(CloudSync.formatName))).toBe(
      `{\n  "formatVersion": 2,\n  "libraryId": "${a.library.device.libraryId}"\n}`,
    );
  });
});

describe('#53/AK2 devices changing at the same time converge in any order (random, fixed seeds)', () => {
  for (const count of [2, 3]) {
    // slow: 20 seeds of interleaved writes on 2 or 3 devices, synced in random order
    it(`${count} devices, writes interleaved, synced in random order`, async () => {
      const stats: [number, number] = [0, 0]; // tracks, interleaved writes
      for (let seed = 0; seed < 20; seed++) {
        const r = new Random(5302 + seed * 7 + count);
        const cloud = plain();
        const nodes: Node[] = [];
        for (let i = 0; i < count; i++) nodes.push(await node([cloud], seed * 10 + i));
        // while one device writes its file, another one syncs (at the same time)
        let inside = false;
        cloud.beforePut = async (name) => {
          if (inside || !name.startsWith('devices/') || r.nextInt(3) > 0) return;
          inside = true;
          stats[1]++;
          // another device than the one writing (its own sync would wait for itself)
          const other = pick(
            r,
            nodes.filter((n) => n.file !== name),
          );
          await randomChange(r, other);
          await other.sync.sync();
          inside = false;
        };
        for (let step = 0; step < 25; step++) {
          tick(r.nextInt(3) === 0 ? 0 : r.nextInt(2000));
          const n = pick(r, nodes);
          if (r.nextInt(3) === 0) await n.sync.sync();
          else await randomChange(r, n);
        }
        cloud.beforePut = null;
        for (let round = 0; round < 2; round++) {
          for (const n of shuffle(r, nodes)) await n.sync.sync();
        }
        expectConverged(nodes, `seed ${seed}`);
        stats[0] += (nodes[0] as Node).library.tracks.length;
        for (const n of nodes) expect(n.sync.status, `seed ${seed}`).toBe('idle');
        // idempotent: another round writes nothing
        const writes = devicePuts(cloud);
        for (const n of nodes) await n.sync.sync();
        expect(devicePuts(cloud), `seed ${seed}`).toBe(writes);
      }
      expect(
        stats.every((s) => s > 5),
        `${stats}`,
      ).toBe(true);
    }, 120000);
  }

  it('the order of the files does not matter: merging them in every order gives one state', async () => {
    const cloud = plain();
    const nodes: Node[] = [];
    for (let i = 0; i < 3; i++) nodes.push(await node([cloud], 20 + i));
    const r = new Random(5322);
    for (let step = 0; step < 30; step++) {
      tick(r.nextInt(1500));
      const n = pick(r, nodes);
      if (r.nextInt(4) === 0) await n.sync.sync();
      else await randomChange(r, n);
    }
    for (const n of nodes) await n.sync.sync();
    const files = [...cloud.files]
      .filter(([k]) => k.startsWith('devices/'))
      .map(([k, v]) => CloudSync.decodeDevice(k, v).state);
    expect(files).toHaveLength(3);
    const ref = files.reduce((a, b) => a.merge(b)).toJson();
    for (let k = 0; k < 6; k++) {
      expect(
        sameJson(
          shuffle(r, files)
            .reduce((a, b) => a.merge(b))
            .toJson(),
          ref,
        ),
      ).toBe(true);
    }
  });
});

describe('#53/AK3 a storage without conditional writes', () => {
  it('the in-memory storage without versions refuses conditional writes', async () => {
    const c = plain();
    expect(await c.put('x', bytes('1'))).toBe('');
    expect((await c.get('x'))?.version).toBe('');
    expect((await c.list('x'))[0]?.version).toBe('');
    await expect(c.put('x', bytes('2'), { ifAbsent: true })).rejects.toBeInstanceOf(UnsupportedError);
    await expect(c.put('x', bytes('2'), { ifVersion: '' })).rejects.toThrow('no conditional writes');
    expect(text(c.files.get('x'))).toBe('1');
    c.putDirect('y', bytes('3'));
    expect(c.versionOf('y')).toBe('');
    await c.put('x', bytes('2'), { ifVersion: null, ifAbsent: false });
    expect(text(c.files.get('x'))).toBe('2');
  });

  it('two devices sync everything, audio included, without a single conditional write', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    const b = await node([cloud], 2);
    const t = await a.add('a.mp3');
    const u = await b.add('b.mp3');
    for (const n of [a, b, a]) await n.sync.sync();
    for (const n of [a, b]) {
      expect(n.sync.status).toBe('idle');
      expect(n.sync.pending).toEqual([]);
      expect(n.library.hasFile(t.id) && n.library.hasFile(u.id)).toBe(true);
    }
    expectConverged([a, b], 'two devices');
    tick();
    b.library.editMetadata(t.id, { title: 'von B', artist: null });
    await b.sync.sync();
    await a.sync.sync();
    expect(a.t(t.id).title).toBe('von B');
  });
});

describe('#53/AK4 several sources and a bridge', () => {
  it('A only with X, C only with B, B with both: a change on C arrives at A and back', async () => {
    const x = plain(); // the cloud
    const y = plain(); // what B answers to its paired device C (#56)
    const a = await node([x], 1);
    const b = await node([x, y], 2);
    const c = await node([y], 3);
    expect(b.sync.sources).toHaveLength(2);
    await b.sync.sync(); // B sets up both storages with one library ID
    const t = await c.add('c.mp3');
    for (const n of [c, b, a]) await n.sync.sync();
    expect(a.library.track(t.id)).not.toBeNull();
    expect(a.library.hasFile(t.id), 'the audio file travels along').toBe(true);
    expect([...x.files.keys()], 'C never wrote to X').not.toContain(c.file);
    tick();
    a.library.editMetadata(t.id, { title: 'von A', artist: null });
    for (const n of [a, b, c]) await n.sync.sync();
    expect(c.t(t.id).title).toBe('von A');
    expect(a.library.device.libraryId).toBe(c.library.device.libraryId);
    expectConverged([a, b, c], 'bridge');
  });

  it('one source offline: the others still sync, a retry is planned', async () => {
    const x = plain();
    const y = plain();
    const a = await node([x], 1);
    const b = await node([x, y], 2);
    const t = await a.add('a.mp3');
    await a.sync.sync();
    y.offline = true;
    await b.sync.sync();
    expect(b.library.track(t.id)).not.toBeNull();
    expect(b.sync.status).toBe('idle');
    expect(b.sync.nextRetry).toBe(2000);
    y.offline = false;
    await b.sync.sync();
    expect([...y.files.keys()]).toContain(b.file);
    expect([...y.files.keys()]).toContain(`audio/${t.id}.mp3`);
    expect(b.sync.nextRetry).toBeNull();
    x.offline = true;
    y.offline = true;
    await b.sync.sync();
    expect(b.sync.status).toBe('offline');
    expect(b.sync.nextRetry).toBe(2000);
  });

  it('sources come and go (a paired device connects and leaves)', async () => {
    const x = plain();
    const y = plain();
    const b = await node([x], 2);
    const t = await b.add('b.mp3');
    const peer = new Tap(y);
    b.sync.addSource(peer);
    b.sync.addSource(peer); // once only
    expect(b.sync.sources).toHaveLength(2);
    expect(b.sync.provider).toBe(b.taps[0]);
    await b.sync.sync();
    expect([...y.files.keys()]).toEqual(expect.arrayContaining([b.file, `audio/${t.id}.mp3`]));
    expect(b.sync.inCloud(t.id)).toBe(true);
    b.sync.removeSource(peer);
    b.sync.removeSource(new Tap(y)); // not a source: nothing happens
    expect(b.sync.sources).toEqual([b.taps[0]]);
    tick();
    b.library.editMetadata(t.id, { title: 'neu', artist: null });
    await b.sync.sync();
    expect(peer.requests.filter((q) => q.startsWith('put'))).toHaveLength(3);
  });

  it('fetchAudio tries the next source when the first one fails', async () => {
    const x = plain();
    const y = plain();
    const a = await node([y], 1);
    const t = await a.add('a.mp3');
    await a.sync.sync();
    const b = await node([x, y], 2, { eager: false });
    await b.sync.sync();
    expect(b.library.hasFile(t.id)).toBe(false);
    expect(b.sync.inCloud(t.id)).toBe(true);
    x.offline = true;
    expect(await b.sync.fetchAudio(t)).toBe(true);
    expect(b.library.hasFile(t.id)).toBe(true);
  });

  it('a sync without any source does nothing and stays idle', async () => {
    const x = plain();
    const n = await node([x], 1);
    n.sync.removeSource(n.taps[0] as Tap);
    await n.sync.sync();
    expect(n.sync.status).toBe('idle');
    expect(x.requests).toEqual([]);
  });
});

describe('#53/AK5 an unreadable device file or a damaged audio file', () => {
  it('an unreadable device file: no error, the rest is merged, read again later', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    const b = await node([cloud], 2);
    const c = await node([cloud], 3);
    const ta = await a.add('a.mp3');
    const tb = await b.add('b.mp3');
    await a.sync.sync();
    await b.sync.sync();
    const good = cloud.files.get(a.file) as Uint8Array;
    cloud.putDirect(a.file, good.slice(0, Math.floor(good.length / 2)));
    await c.sync.sync();
    expect(c.sync.status).toBe('idle');
    expect(c.sync.failed).toEqual([]);
    expect(c.library.lastError).toBeNull();
    expect(c.library.track(tb.id), "B's file is merged").not.toBeNull();
    // A's track still reaches C: B merged it before the damage
    expect(c.library.track(ta.id)).not.toBeNull();
    expect(cloud.files.get(a.file), 'left as it is').toHaveLength(Math.floor(good.length / 2));
    // later: the file is readable again and is read again
    tick();
    a.library.editMetadata(ta.id, { title: 'nur in A', artist: null });
    await a.sync.sync(); // A writes its file anew
    await c.sync.sync();
    expect(c.t(ta.id).title).toBe('nur in A');
  });

  it('an audio file with the wrong hash: no error status, tried again, stored once it is right', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    const t = await a.add('a.mp3');
    await a.sync.sync();
    const good = cloud.files.get(`audio/${t.id}.mp3`) as Uint8Array;
    cloud.putDirect(`audio/${t.id}.mp3`, bytes('wrong contents'));
    const b = await node([cloud], 2);
    await b.sync.sync();
    expect(b.library.track(t.id), 'the state is merged anyway').not.toBeNull();
    expect(b.library.hasFile(t.id)).toBe(false);
    expect(b.sync.status).toBe('idle');
    expect(b.sync.pending.map((x) => x.key)).toEqual([`down:${t.id}`]);
    expect(b.sync.nextRetry).toBe(2000);
    cloud.putDirect(`audio/${t.id}.mp3`, good);
    tick(10 * 1000);
    await b.sync.sync();
    expect(b.library.hasFile(t.id)).toBe(true);
    expect(b.sync.pending).toEqual([]);
  });

  it('an audio file missing at the source when it is downloaded is tried again', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    const t = await a.add('a.mp3');
    await a.sync.sync();
    const b = await node([cloud], 2);
    // listed, but gone when it is fetched
    const inner = b.taps[0] as Tap;
    const get = inner.get.bind(inner);
    inner.get = (name) => (name.startsWith('audio/') ? Promise.resolve(null) : get(name));
    await b.sync.sync();
    expect(b.sync.pending.map((x) => [x.key, x.attempts])).toEqual([[`down:${t.id}`, 1]]);
    expect(b.sync.pending[0]?.lastError).toBeInstanceOf(CloudError);
  });
});

describe('#53/AK6 conflict copies of device files', () => {
  // name patterns of the storages (sync-engine.ts, parseDeviceName)
  const id = '0123456789abcdef';
  const copies: [string, string][] = [
    ['Google Drive for desktop', `devices/${id} (1).json`],
    ['OneDrive API (rename)', `devices/${id} 1.json`],
    ['OneDrive client (device name)', `devices/${id}-Laptop.json`],
    ['iCloud', `devices/${id} 2.json`],
    ['conflicted copy', `devices/${id} (Laptop's conflicted copy 2026-11-22).json`],
    ['Syncthing', `devices/${id}.sync-conflict-20261122-101010-ABCDEFG.json`],
  ];

  it('every name pattern is recognised as a copy of the device; other names are not', () => {
    for (const [what, name] of copies) {
      expect(CloudSync.parseDeviceName(name), what).toEqual({ deviceId: id, copy: true });
    }
    expect(CloudSync.parseDeviceName(`devices/${id}.json`)).toEqual({ deviceId: id, copy: false });
    for (const other of [
      `devices/${id}0.json`, // 17 hex digits: not a device
      'devices/0123.json',
      `devices/${id}.json.tmp`,
      `devices/sub/${id}.json`,
      `devices/${id} sub/x.json`,
      'format.json',
      `x/devices/${id}.json`,
      `backup/${id}/state-1.json`,
      `devices/${id.toUpperCase()}.json`,
    ]) {
      expect(CloudSync.parseDeviceName(other), other).toBeNull();
    }
  });

  for (const [what, pattern] of copies) {
    it(`${what}: the copy is read, merged and removed`, async () => {
      const cloud = plain();
      const a = await node([cloud], 1);
      const other = await node([plain()], 9);
      const t = await other.add('x.mp3');
      // the storage kept the other version of a device file under a new name
      const name = pattern.replace(id, a.id);
      cloud.putDirect(name, CloudSync.encodeDevice(other.library.state, a.id, 3, clock.now));
      await a.sync.sync();
      expect(a.library.track(t.id), what).not.toBeNull();
      expect([...cloud.files.keys()], what).not.toContain(name);
      expect([...cloud.files.keys()]).toContain(a.file);
      const own = CloudSync.decodeDevice(a.file, cloud.files.get(a.file) as Uint8Array);
      expect([...own.state.tracks.keys()], 'kept in the own file').toContain(t.id);
      // a copy is no device of its own
      expect([...a.sync.devices.keys()]).toEqual([a.id]);
    });
  }

  it("a copy of another device's file is merged and removed too; that file stays", async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    const b = await node([cloud], 2);
    const tb = await b.add('b.mp3');
    await b.sync.sync();
    const other = await node([plain()], 9);
    const tc = await other.add('c.mp3');
    const copy = `devices/${b.id} (1).json`;
    cloud.putDirect(copy, CloudSync.encodeDevice(other.library.state, b.id, 1, clock.now));
    await a.sync.sync();
    expect(a.library.track(tb.id)).not.toBeNull();
    expect(a.library.track(tc.id)).not.toBeNull();
    expect([...cloud.files.keys()]).not.toContain(copy);
    expect([...cloud.files.keys()]).toContain(b.file);
  });

  it('an unreadable copy or one that changed since reading stays', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    const damaged = `devices/${a.id} (1).json`;
    cloud.putDirect(damaged, bytes('{"formatVersion": 2'));
    const other = await node([plain()], 9);
    await other.add('x.mp3');
    const changing = `devices/${a.id} 2.json`;
    cloud.putDirect(changing, CloudSync.encodeDevice(other.library.state, a.id, 1, clock.now));
    cloud.beforePut = async (name) => {
      if (name === a.file) {
        // the storage writes the copy anew before it would be removed (same length, other content: compared byte by
        // byte)
        cloud.putDirect(changing, CloudSync.encodeDevice(other.library.state, a.id, 2, clock.now));
      }
    };
    await a.sync.sync();
    expect([...cloud.files.keys()]).toEqual(expect.arrayContaining([damaged, changing]));
    cloud.beforePut = null;
    await a.sync.sync();
    expect([...cloud.files.keys()]).not.toContain(changing);
    expect([...cloud.files.keys()]).toContain(damaged);
    expect(a.sync.status).toBe('idle');
  });

  it('a copy gone before it would be removed is left alone', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    const copy = `devices/${a.id} (1).json`;
    cloud.putDirect(copy, CloudSync.encodeDevice(SharedState.empty, a.id, 1, clock.now));
    cloud.beforePut = async (name) => {
      if (name === a.file) await cloud.delete(copy);
    };
    await a.sync.sync();
    expect(cloud.countOf(`delete ${copy}`)).toBe(1); // only the one of the test
    expect(a.sync.status).toBe('idle');
  });

  it('a device file listed but gone when it is read is skipped', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    cloud.putDirect(
      'devices/00000000000000aa.json',
      CloudSync.encodeDevice(SharedState.empty, '00000000000000aa', 1, clock.now),
    );
    const tap = a.taps[0] as Tap;
    const get = tap.get.bind(tap);
    tap.get = (name) => (name === 'devices/00000000000000aa.json' ? Promise.resolve(null) : get(name));
    await a.sync.sync();
    expect(a.sync.status).toBe('idle');
    expect([...a.sync.devices.keys()]).toEqual([a.id]);
  });
});

describe('#53/AK8 a device file not written for 180 days is removed without data loss', () => {
  it('after 180 days: merged, removed, its tracks stay (with audio)', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    const gone = await node([cloud], 2);
    const t = await gone.add('g.mp3');
    await gone.sync.sync(); // the device is never seen again
    tick(179 * DAY);
    await a.sync.sync();
    expect([...cloud.files.keys()], 'not yet').toContain(gone.file);
    expect(a.sync.devices.has(gone.id)).toBe(true);
    expect(a.library.track(t.id)).not.toBeNull();
    tick(DAY);
    await a.sync.sync();
    expect([...cloud.files.keys()]).not.toContain(gone.file);
    expect(a.sync.devices.has(gone.id), 'gone from the list of devices').toBe(false);
    expect(a.library.track(t.id)).not.toBeNull();
    expect(a.library.hasFile(t.id)).toBe(true);
    expect(CloudSync.decodeDevice(a.file, cloud.files.get(a.file) as Uint8Array).state.tracks.get(t.id)?.alive).toBe(
      true,
    );
    // a new device still gets everything
    const c = await node([cloud], 3);
    await c.sync.sync();
    expect(c.library.track(t.id)).not.toBeNull();
    expect(c.library.hasFile(t.id)).toBe(true);
  });

  it('a device that only had nothing to say writes its file again before it looks gone', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    const b = await node([cloud], 2);
    const t = await b.add('b.mp3');
    await b.sync.sync();
    await a.sync.sync();
    for (let day = 0; day < 200; day += 20) {
      tick(20 * DAY);
      await b.sync.sync(); // nothing changes on b
      await a.sync.sync();
      expect([...cloud.files.keys()], `day ${day}`).toContain(b.file);
    }
    expect(a.library.track(t.id)).not.toBeNull();
    const writes = (b.taps[0] as Tap).requests.filter((q) => q === `put ${b.file}`);
    expect(writes.length, 'not on every sync').toBeLessThan(10);
  });

  it('an unreadable old file is not removed; a file without time of writing neither', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    const damaged = 'devices/00000000000000aa.json';
    const timeless = 'devices/00000000000000bb.json';
    cloud.putDirect(damaged, bytes('{'));
    const j = json(CloudSync.encodeDevice(SharedState.empty, '00000000000000bb', 1, clock.now));
    delete j['written'];
    cloud.putDirect(timeless, bytes(JSON.stringify(j)));
    tick(400 * DAY);
    await a.sync.sync();
    expect([...cloud.files.keys()]).toEqual(expect.arrayContaining([damaged, timeless]));
    expect(a.sync.devices.get('00000000000000bb')).toBeNull();
  });

  it('the devices keep the newest time of writing seen', async () => {
    const x = plain();
    const y = plain();
    const a = await node([x, y], 1);
    const other = '00000000000000aa';
    const older = new Date(clock.now.getTime() - DAY);
    x.putDirect(CloudSync.deviceName(other), CloudSync.encodeDevice(SharedState.empty, other, 2, clock.now));
    y.putDirect(CloudSync.deviceName(other), CloudSync.encodeDevice(SharedState.empty, other, 1, older));
    await a.sync.sync();
    expect(a.sync.devices.get(other)).toEqual(clock.now);
    const j = json(CloudSync.encodeDevice(SharedState.empty, other, 3, clock.now));
    delete j['written'];
    x.putDirect(CloudSync.deviceName(other), bytes(JSON.stringify(j)));
    await a.sync.sync();
    expect(a.sync.devices.get(other), 'an unknown time does not replace a known one').toEqual(clock.now);
  });
});

describe('#53/AK9 format.json', () => {
  it('the first device creates it with a library ID; the others take it over', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    expect(a.library.device.libraryId).toBeNull();
    await a.sync.sync();
    const f = json(cloud.files.get(CloudSync.formatName));
    expect(f['formatVersion']).toBe(SharedState.formatVersion);
    expect(f['libraryId']).toMatch(/^[0-9a-f]{32}$/);
    expect(a.library.device.libraryId).toBe(f['libraryId']);
    const b = await node([cloud], 2);
    await b.sync.sync();
    expect(b.library.device.libraryId).toBe(f['libraryId']);
    // kept in device.json
    expect((await DeviceSettings.load(b.store)).libraryId).toBe(f['libraryId']);
    const puts = cloud.countOf(`put ${CloudSync.formatName}`);
    await a.sync.sync();
    await b.sync.sync();
    expect(cloud.countOf(`put ${CloudSync.formatName}`)).toBe(puts);
  });

  it('the library ID is 16 random bytes as hex digits', async () => {
    const draws: number[] = [];
    const values = [0, 255, 10, 171];
    const a = new Node([plain()], 1);
    await a.library.load();
    const s = new CloudSync(a.taps[0] as Tap, a.library, {
      random: {
        nextInt: (max) => {
          draws.push(max);
          return values[draws.length % 4] as number;
        },
      },
    });
    onTestFinished(() => s.dispose());
    await s.sync();
    expect(draws).toEqual(Array<number>(16).fill(256));
    expect(a.library.device.libraryId).toBe('ff0aab00'.repeat(4));
  });

  it('a library ID found at another source is taken over before a new one is made', async () => {
    const x = plain();
    const y = plain();
    y.putDirect(CloudSync.formatName, CloudSync.encodeFormat('c'.repeat(32)));
    const a = await node([x, y], 1);
    await a.sync.sync();
    expect(a.library.device.libraryId).toBe('c'.repeat(32));
    expect(json(x.files.get(CloudSync.formatName))['libraryId']).toBe('c'.repeat(32));
    expect(a.sync.status).toBe('idle');
  });

  it('a higher version: nothing is written, the message asks to update the app', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    await a.add('a.mp3');
    cloud.putDirect(
      CloudSync.formatName,
      bytes(JSON.stringify({ formatVersion: SharedState.formatVersion + 1, libraryId: 'x' })),
    );
    await a.sync.sync();
    expect(a.sync.status).toBe('tooNew');
    expect(cloud.requests.filter((q) => q.startsWith('put') || q.startsWith('delete'))).toEqual([]);
    expect(a.library.lastError).toEqual({ kind: 'cloudTooNew', version: SharedState.formatVersion + 1 });
    // the same version: no second message
    a.library.lastError = null;
    await a.sync.syncNow();
    expect(a.library.lastError).toBeNull();
    expect(a.sync.status).toBe('tooNew');
  });

  it('another library ID: nothing is merged or written', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    await a.add('a.mp3');
    await a.sync.sync();
    // another library took the storage over
    const other = plain();
    const b = await node([other], 2);
    const tb = await b.add('b.mp3');
    await b.sync.sync();
    for (const [k, v] of other.files) cloud.putDirect(k, v);
    tick();
    await a.add('neu.mp3'); // not uploaded to a storage of another library
    const before = a.library.state.toJson();
    const requests = cloud.requests.length;
    await a.sync.sync();
    expect(a.sync.status).toBe('foreignLibrary');
    expect(a.library.track(tb.id)).toBeNull();
    expect(sameJson(a.library.state.toJson(), before)).toBe(true);
    expect(cloud.requests.slice(requests).filter((q) => q.startsWith('put') || q.startsWith('delete'))).toEqual([]);
    // with a second source of its own library the rest still syncs
    const mine = plain();
    a.sync.addSource(mine);
    await a.sync.sync();
    expect([...mine.files.keys()]).toContain(a.file);
    expect(a.sync.status).toBe('foreignLibrary');
  });

  it('a damaged or older format.json is written again with the own library ID', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    await a.sync.sync();
    const id = a.library.device.libraryId;
    for (const f of [
      bytes('{damaged'),
      bytes('[]'),
      bytes(JSON.stringify({ formatVersion: 1, libraryId: id })),
      bytes(JSON.stringify({ formatVersion: SharedState.formatVersion })),
      bytes(JSON.stringify({ formatVersion: SharedState.formatVersion, libraryId: '' })),
      bytes(JSON.stringify({ formatVersion: SharedState.formatVersion, libraryId: 7 })),
      bytes(JSON.stringify({ formatVersion: 2.5, libraryId: id })),
      new Uint8Array([0xff, 0xfe]),
    ]) {
      cloud.putDirect(CloudSync.formatName, f);
      await a.sync.sync();
      expect(a.sync.status, text(f)).toBe('idle');
      const j = json(cloud.files.get(CloudSync.formatName));
      expect(j['libraryId'], text(f)).toBe(id);
      expect(j['formatVersion']).toBe(SharedState.formatVersion);
    }
  });

  it('two devices create it at once: the one stored wins before anything is merged', async () => {
    const cloud = plain();
    const a = await node([new Racing(cloud, 'b'.repeat(32))], 1);
    await a.sync.sync();
    expect(a.library.device.libraryId, 'read back after writing').toBe('b'.repeat(32));
    expect(a.sync.status).toBe('idle');
    // a device that already belongs to a library does not take another one over
    const c = await node([plain()], 3);
    await c.library.setLibraryId('d'.repeat(32));
    const fresh = plain();
    c.sync.addSource(new Racing(fresh, 'e'.repeat(32)));
    await c.sync.sync();
    expect(c.sync.status).toBe('foreignLibrary');
    expect(c.library.device.libraryId).toBe('d'.repeat(32));
    expect([...fresh.files.keys()]).not.toContain(c.file);
  });

  it('format.json gone right after writing it: the own library ID stays', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    const tap = a.taps[0] as Tap;
    const put = tap.put.bind(tap);
    tap.put = async (name, b, o) => {
      const v = await put(name, b, o);
      if (name === CloudSync.formatName) await cloud.delete(name);
      return v;
    };
    await a.sync.sync();
    expect(a.library.device.libraryId).toMatch(/^[0-9a-f]{32}$/);
    expect(a.sync.status).toBe('idle');
  });
});

describe('#53 rules of the engine (found by mutation testing)', () => {
  it('audio waits until the state of that source got through', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    const t = await a.add('a.mp3');
    cloud.abortPut = (name) => name === a.file;
    await a.sync.sync();
    expect([...cloud.files.keys()]).not.toContain(`audio/${t.id}.mp3`);
    expect(a.sync.pending.map((x) => x.key)).toEqual(['state']);
    expect(a.sync.pending[0]?.attempts).toBe(1);
    expect(a.sync.pending[0]?.lastError).toBeInstanceOf(CloudError);
    expect(a.sync.nextRetry).toBe(2000);
  });

  it('a state that keeps failing is given up after maxAttempts', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    await a.add('a.mp3');
    cloud.abortPut = (name) => name === a.file;
    for (let i = 0; i < 12; i++) {
      await a.sync.sync();
      tick(10 * 60 * 1000);
    }
    expect(cloud.countOf(`put ${a.file}`)).toBe(a.sync.maxAttempts);
    expect(a.sync.status).toBe('failed');
    expect(a.sync.failed.map((x) => x.key)).toEqual(['state']);
  });

  it('connection lost after the state: offline, retry planned', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    await a.add('a.mp3');
    cloud.beforePut = async (name) => {
      if (name === a.file) cloud.offline = true; // the put still lands
    };
    await a.sync.sync();
    expect([...cloud.files.keys()]).toContain(a.file);
    expect(a.sync.status).toBe('offline');
    expect(a.sync.nextRetry).toBe(2000);
  });

  it('connection lost while the audio files are listed: offline, retry planned', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    await a.add('a.mp3');
    const tap = a.taps[0] as Tap;
    const list = tap.list.bind(tap);
    tap.list = (prefix) => {
      if (prefix === 'audio/') cloud.offline = true;
      return list(prefix);
    };
    await a.sync.sync();
    expect(a.sync.status).toBe('offline');
    expect(a.sync.nextRetry).toBe(2000);
  });

  it('connection lost while uploading: the other tasks wait for the next sync', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    const t = await a.add('a.mp3');
    tick();
    const u = await a.add('b.mp3');
    cloud.beforePut = async (name) => {
      if (name.startsWith('audio/')) cloud.offline = true;
    };
    await a.sync.sync();
    expect(a.sync.status).toBe('offline');
    // the first upload still landed; the second one waits, without counting as a failure
    const up = [...cloud.files.keys()].filter((k) => k.startsWith('audio/'));
    expect(up).toHaveLength(1);
    const waiting = up[0]?.includes(t.id) === true ? u : t;
    expect(a.sync.pending.map((x) => [x.key, x.attempts])).toEqual([[`up:${waiting.id}`, 0]]);
  });

  it('another failure while the audio files are listed stops the sync with it', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    const tap = a.taps[0] as Tap;
    const list = tap.list.bind(tap);
    tap.list = (prefix) => (prefix === 'audio/' ? Promise.reject(new CloudError('list')) : list(prefix));
    await expect(a.sync.sync()).rejects.toBeInstanceOf(CloudError);
    // the next sync runs anew
    tap.list = list;
    await a.sync.sync();
    expect(a.sync.status).toBe('idle');
  });

  it('a source offline again and again: retries with growing delay, then stop', async () => {
    const x = plain();
    const y = plain();
    y.offline = true;
    const n = new Node([x, y], 2);
    await n.library.load();
    const s = new CloudSync(n.taps[0] as Tap, n.library, {
      more: [n.taps[1] as Tap],
      maxOfflineRetries: 2,
      now: () => clock.now,
    });
    onTestFinished(() => {
      s.dispose();
      n.sync.dispose();
    });
    await s.sync();
    expect(s.nextRetry).toBe(s.backoffBase);
    await s.sync();
    expect(s.nextRetry, 'the second retry is the last').toBe(s.backoffBase * 2);
    await s.sync();
    expect(s.nextRetry).toBeNull();
    expect(s.status, 'x got through').toBe('idle');
    y.offline = false;
    await s.sync();
    expect(s.nextRetry, 'everything reached: the count starts anew').toBeNull();
    y.offline = true;
    await s.sync();
    expect(s.nextRetry).toBe(s.backoffBase);
  });

  it('an unreadable own file is kept as backup and written anew; others are not', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    await a.add('a.mp3');
    const damaged = bytes('{"formatVersion": 2, "tracks": 7');
    cloud.putDirect(a.file, damaged);
    cloud.putDirect('devices/00000000000000aa.json', bytes('{"other": 1'));
    await a.sync.sync();
    expect(cloud.files.get(CloudSync.backupName(a.id, 1))).toEqual(damaged);
    expect([...cloud.files.keys()].filter((k) => k.startsWith('backup/'))).toHaveLength(1);
    expect(CloudSync.decodeDevice(a.file, cloud.files.get(a.file) as Uint8Array).generation).toBe(1);
  });

  it('the backup slot follows the generation of the own file', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    const t = await a.add('a.mp3');
    await a.sync.sync();
    cloud.putDirect(a.file, CloudSync.encodeDevice(a.library.state, a.id, 7, clock.now));
    tick();
    a.library.editMetadata(t.id, { title: 'x', artist: null });
    await a.sync.sync();
    expect([...cloud.files.keys()].filter((k) => k.startsWith('backup/'))).toEqual([CloudSync.backupName(a.id, 3)]);
    expect(CloudSync.decodeDevice(a.file, cloud.files.get(a.file) as Uint8Array).generation).toBe(8);
  });

  it('the own file is written again exactly after refreshAfter', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    await a.sync.sync();
    const writes = cloud.countOf(`put ${a.file}`);
    tick(CloudSync.refreshAfter - 1);
    await a.sync.sync();
    expect(cloud.countOf(`put ${a.file}`)).toBe(writes);
    tick(1);
    await a.sync.sync();
    expect(cloud.countOf(`put ${a.file}`)).toBe(writes + 1);
  });

  it('an own file without a time of writing is written anew', async () => {
    const cloud = plain();
    const a = await node([cloud], 1);
    await a.sync.sync();
    const j = json(cloud.files.get(a.file));
    delete j['written'];
    cloud.putDirect(a.file, bytes(JSON.stringify(j)));
    await a.sync.sync();
    expect(json(cloud.files.get(a.file))['written']).toBe(clock.now.getTime());
  });

  it('a time of writing of 0 is the epoch', () => {
    const j = json(CloudSync.encodeDevice(SharedState.empty, '00000000000000aa', 1, clock.now));
    j['written'] = 0;
    const f = CloudSync.decodeDevice('devices/00000000000000aa.json', bytes(JSON.stringify(j)));
    expect(f.written).toEqual(new Date(0));
  });

  it('the format version of a device file must be the own one', () => {
    for (const [v, ok] of [
      [2, true],
      [1, false],
      ['2', false],
      [null, false],
      [2.5, false],
    ] as [Json, boolean][]) {
      const j = json(CloudSync.encodeDevice(SharedState.empty, '00000000000000aa', 1, clock.now));
      j['formatVersion'] = v;
      const decode = () => CloudSync.decodeDevice('devices/00000000000000aa.json', bytes(JSON.stringify(j)));
      if (ok) expect(decode().deviceId).toBe('00000000000000aa');
      else expect(decode, `${v}`).toThrow('format version or numbers');
    }
    expect(() => CloudSync.decodeDevice('devices/00000000000000aa.json', bytes('[2]'))).toThrow('not an object');
    expect(() => CloudSync.decodeDevice('devices/00000000000000aa.json', bytes('{x'))).toThrow(
      'devices/00000000000000aa.json unreadable',
    );
    expect(() =>
      CloudSync.decodeDevice(
        'devices/00000000000000aa.json',
        bytes(
          JSON.stringify({
            formatVersion: 2,
            settings: { values: { sortOrder: 7 }, stamps: { sortOrder: '1-0-a' } },
          }),
        ),
      ),
    ).toThrow('unreadable');
    const ok = CloudSync.decodeDevice(
      'devices/00000000000000aa.json',
      bytes(
        JSON.stringify({
          formatVersion: 2,
          settings: { values: { sortOrder: 'custom' }, stamps: { sortOrder: '1-0-a' } },
          playlists: { p: { values: { name: 'P', entries: [] }, stamps: { name: '1-0-a', entries: '1-0-a' } } },
        }),
      ),
    );
    expect(ok.state.settings.values.get('sortOrder')).toBe('custom');
  });

  it('a playlist the app cannot show makes the device file unreadable', () => {
    expect(() =>
      CloudSync.decodeDevice(
        'devices/00000000000000aa.json',
        bytes(
          JSON.stringify({
            formatVersion: 2,
            playlists: { p: { values: { name: 7 }, stamps: { name: '1-0-a' } } },
          }),
        ),
      ),
    ).toThrow('unreadable');
  });
});
