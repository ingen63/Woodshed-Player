// #61: rules of the sync engine (#37, #53 and #65), one per test, ported from app/test/sync_rules_test.dart. Every
// test runs against the InMemoryProvider and libraries in memory, never a real account or the real library. Tests
// about timers run on fake timers (as the fake clock of testWidgets): a timer fires exactly when the test moves the
// clock, never because the machine is slow.
import { Library, SharedState, type Json } from '@woodshed/storage';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { InMemoryProvider } from './in-memory-provider.ts';
import { CloudSync } from './sync-engine.ts';
import type { SyncStatus } from './sync-service.ts';
import {
  Device,
  MemoryFileStore,
  bytes,
  cloudGeneration,
  device,
  eventually,
  ownJson,
  ownName,
  resetClock,
  settle,
  sources,
  text,
  tick,
} from './testing/harness.ts';

beforeEach(() => {
  resetClock();
  sources.clear();
});

/** How often the device files were listed (once per sync that reads the state). */
const stateReads = (c: InMemoryProvider) => c.countOf(`list ${CloudSync.devicesPrefix}`);

/** The device file of `d` with this generation counter. */
function withGeneration(d: Device, generation: Json): Uint8Array {
  const j = JSON.parse(
    text(CloudSync.encodeDevice(d.library.state, d.library.device.deviceId, 1, new Date(Date.UTC(2026, 0)))),
  ) as { [k: string]: Json };
  j['generation'] = generation;
  return bytes(JSON.stringify(j));
}

/** The device file of a library outside a Device. */
const fileOf = (c: InMemoryProvider, l: Library) =>
  JSON.parse(text(c.files.get(CloudSync.deviceName(l.device.deviceId)))) as {
    settings: { values: { [k: string]: Json } };
  };

/** A device whose engine the test disposes itself. */
async function ownDevice(cloud: InMemoryProvider, seed: number): Promise<Device> {
  const d = new Device(cloud, seed);
  await d.library.load();
  return d;
}

/** A library from a newer app (read-only). */
async function tooNewLibrary(): Promise<Library> {
  const store = new MemoryFileStore();
  store.files.set(Library.indexName, bytes('{"formatVersion": 99}'));
  const library = new Library(store, { probe: () => 2.5, readSource: async () => null, saveDelay: 0 });
  await library.load();
  return library;
}

/** Moves the fake clock and lets the sync it started run to its end. */
async function pump(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await settle();
}

describe('#37/AK3 timers: changes, retries and dispose (fake timers)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('several changes within the delay give one sync', async () => {
    const cloud = new InMemoryProvider();
    const a = await ownDevice(cloud, 1);
    await a.sync.sync();
    const reads = stateReads(cloud);
    // changes at 0, 10 and 15 ms, delay 20 ms: one sync, 20 ms after the last one
    a.sync.localChanged();
    await pump(10);
    a.sync.localChanged();
    await pump(5);
    a.sync.localChanged();
    await pump(19);
    expect(stateReads(cloud)).toBe(reads);
    await pump(1);
    expect(stateReads(cloud)).toBe(reads + 1);
    await pump(100);
    expect(stateReads(cloud)).toBe(reads + 1);
    a.sync.dispose();
  });

  it('a direct sync takes the place of a waiting change', async () => {
    const cloud = new InMemoryProvider();
    const a = await ownDevice(cloud, 1);
    a.sync.localChanged();
    await a.sync.sync();
    const reads = stateReads(cloud);
    await pump(100);
    expect(stateReads(cloud)).toBe(reads);
    a.sync.dispose();
  });

  it('a sync cancels the retry planned before', async () => {
    const cloud = new InMemoryProvider();
    cloud.offline = true;
    const a = await ownDevice(cloud, 1);
    await a.sync.sync();
    expect(a.sync.nextRetry).not.toBeNull();
    cloud.offline = false;
    await a.sync.sync();
    const reads = stateReads(cloud);
    await pump(10 * 60 * 1000);
    expect(stateReads(cloud)).toBe(reads);
    expect(vi.getTimerCount()).toBe(0);
    a.sync.dispose();
  });

  it('a new retry replaces the planned one', async () => {
    const cloud = new InMemoryProvider();
    cloud.offline = true;
    const a = await ownDevice(cloud, 1);
    await a.sync.sync(); // retry in 2 s
    await a.sync.sync(); // retry in 4 s instead
    const requests = cloud.requests.length;
    await pump(3000);
    expect(cloud.requests.length).toBe(requests);
    await pump(999);
    expect(cloud.requests.length).toBe(requests);
    await pump(1);
    expect(cloud.requests.length).toBeGreaterThan(requests);
    a.sync.dispose();
  });

  it('a retry planned for a task waiting for its backoff fires when it is due', async () => {
    const cloud = new InMemoryProvider();
    const a = await ownDevice(cloud, 1);
    sources.set('a.mp3', bytes('audio a'));
    vi.useRealTimers();
    const t = await a.add('a.mp3'); // the hash needs real time
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let aborts = 1;
    cloud.abortPut = (name) => name.startsWith('audio/') && aborts-- > 0;
    await a.sync.sync();
    expect(a.sync.nextRetry).toBe(2000);
    tick(2000);
    await pump(1999);
    expect(cloud.files.has(`audio/${t.id}.mp3`)).toBe(false);
    await pump(1);
    expect(cloud.files.has(`audio/${t.id}.mp3`)).toBe(true);
    a.sync.dispose();
  });

  it('dispose ends the waiting change and the planned retry', async () => {
    const cloud = new InMemoryProvider();
    cloud.offline = true;
    const a = await ownDevice(cloud, 1);
    await a.sync.sync(); // plans a retry
    a.sync.localChanged(); // and a sync after the change
    expect(vi.getTimerCount()).toBe(2);
    a.sync.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a sync runs at once and ends a waiting change', async () => {
    const cloud = new InMemoryProvider();
    const a = await ownDevice(cloud, 1);
    a.sync.localChanged();
    await a.sync.sync();
    const reads = stateReads(cloud);
    expect(reads).toBe(1);
    await pump(100);
    expect(stateReads(cloud)).toBe(reads);
    a.sync.dispose();
  });

  it('a change gives a state that gave up another chance; a waiting state keeps its backoff', async () => {
    const cloud = new InMemoryProvider();
    const a = await ownDevice(cloud, 1);
    cloud.abortPut = (name) => name === ownName(a.library);
    for (let i = 0; i < a.sync.maxAttempts; i++) {
      await a.sync.sync();
      tick(10 * 60 * 1000);
    }
    expect(a.sync.failed.map((x) => x.key)).toEqual(['state']);
    const reads = stateReads(cloud);
    await a.sync.sync();
    expect(stateReads(cloud), 'given up: not read again').toBe(reads);
    cloud.abortPut = null;
    a.sync.localChanged();
    await pump(20);
    expect(stateReads(cloud)).toBe(reads + 1);
    expect(a.sync.pending).toEqual([]);
    expect(a.sync.status).toBe('idle');
    a.sync.dispose();
  });
});

describe('#37/AK3 offline retries', () => {
  it('automatic retries stop after maxOfflineRetries', async () => {
    const cloud = new InMemoryProvider();
    cloud.offline = true;
    const d = new Device(cloud, 1);
    await d.library.load();
    const s = new CloudSync(cloud, d.library, { maxOfflineRetries: 2 });
    onTestFinished(() => s.dispose());
    await s.sync();
    expect(s.nextRetry).toBe(2000);
    await s.sync();
    expect(s.nextRetry, 'the second retry is the last').toBe(4000);
    await s.sync();
    expect(s.nextRetry).toBeNull();
    expect(s.status).toBe('offline');
    // «Sync now» starts the count anew
    await s.syncNow();
    expect(s.nextRetry).toBe(2000);
  });

  it('the delay grows up to backoffMax', async () => {
    const cloud = new InMemoryProvider();
    cloud.offline = true;
    const d = new Device(cloud, 1);
    await d.library.load();
    const s = new CloudSync(cloud, d.library, { backoffBase: 1000, backoffMax: 5000, maxOfflineRetries: 20 });
    onTestFinished(() => s.dispose());
    const seen: (number | null)[] = [];
    for (let i = 0; i < 5; i++) {
      await s.sync();
      seen.push(s.nextRetry);
    }
    expect(seen).toEqual([1000, 2000, 4000, 5000, 5000]);
  });

  it('the defaults of the engine', () => {
    const s = new CloudSync(
      new InMemoryProvider(),
      new Library(new MemoryFileStore(), { probe: () => 1, readSource: async () => null }),
    );
    expect([s.eagerDownload, s.changeDelay, s.backoffBase, s.backoffMax, s.maxAttempts, s.maxOfflineRetries]).toEqual([
      true,
      5000,
      2000,
      5 * 60 * 1000,
      5,
      8,
    ]);
    expect(s.status).toBe('idle');
    expect(s.lastSync).toBeNull();
    expect(s.nextRetry).toBeNull();
    expect(CloudSync.staleAfter).toBe(180 * 24 * 60 * 60 * 1000);
    expect(CloudSync.refreshAfter).toBe(30 * 24 * 60 * 60 * 1000);
    expect([CloudSync.formatName, CloudSync.devicesPrefix, CloudSync.backupCount]).toEqual([
      'format.json',
      'devices/',
      5,
    ]);
    s.dispose();
  });
});

describe('#37 a sync requested while one runs', () => {
  it('follows right after it and sends the later change', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const t = await a.add('a.mp3');
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    // the first sync waits while writing its device file, after it read the state
    cloud.beforePut = (name) => (name.startsWith('devices/') ? gate : Promise.resolve());
    const first = a.sync.sync();
    await eventually(
      () => cloud.requests.some((r) => r.startsWith('put devices/')),
      'the first sync writes its device file',
    );
    tick();
    a.library.editMetadata(t.id, { title: 'Später', artist: null });
    const second = a.sync.sync();
    cloud.beforePut = null;
    open();
    await first;
    await second;
    const state = ownJson(cloud, a.library) as { tracks: { [k: string]: { values: { [k: string]: Json } } } };
    expect(state.tracks[t.id]?.values['title']).toBe('Später');
    expect(a.sync.status).toBe('idle');
  });

  it('no second round after a sync that ended offline', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    cloud.beforePut = async (name) => {
      if (name.startsWith('devices/')) {
        await gate;
        cloud.offline = true;
      }
    };
    const first = a.sync.sync();
    await eventually(() => cloud.requests.some((r) => r.startsWith('put devices/')), 'writing');
    void a.sync.sync();
    open();
    await first;
    expect(a.sync.status).toBe('offline');
    expect(cloud.countOf(`list ${CloudSync.devicesPrefix}`)).toBe(1);
  });
});

describe('#37 status for the UI', () => {
  it('a library from a newer app gives «too new» without a request', async () => {
    const cloud = new InMemoryProvider();
    const library = await tooNewLibrary();
    const s = new CloudSync(cloud, library);
    onTestFinished(() => s.dispose());
    const seen: SyncStatus[] = [];
    s.listen(() => seen.push(s.status));
    await s.sync();
    expect(s.status).toBe('tooNew');
    expect(seen).toEqual(['tooNew']);
    expect(cloud.requests).toEqual([]);
  });

  it('listeners see «syncing», the files in the cloud, then «idle»', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const t = await a.add('a.mp3');
    await a.sync.sync();
    const b = await device(cloud, 2, { eager: false });
    const seen: [SyncStatus, boolean][] = [];
    const stop = b.sync.listen(() => seen.push([b.sync.status, b.sync.inCloud(t.id)]));
    await b.sync.sync();
    expect(seen[0]).toEqual(['syncing', false]);
    expect(seen).toContainEqual(['syncing', true]); // after listing audio/
    expect(seen.at(-1)).toEqual(['idle', true]);
    stop();
    const count = seen.length;
    await b.sync.sync();
    expect(seen.length, 'no longer heard').toBe(count);
  });

  it('a waiting local change is saved before the sync reads it', async () => {
    const cloud = new InMemoryProvider();
    const library = new Library(new MemoryFileStore(), {
      probe: () => 2.5,
      readSource: async () => bytes('audio'),
      saveDelay: 60 * 60 * 1000,
    });
    await library.load();
    const s = new CloudSync(cloud, library);
    onTestFinished(() => {
      s.dispose();
      library.dispose();
    });
    await library.importFiles(['x.mp3']);
    library.sortOrder = 'alphabetical';
    library.metronomePreset = { bpm: 99 };
    await s.sync();
    expect(fileOf(cloud, library).settings.values['metronome.bpm']).toBe(99);
  });

  it('lastSync and the devices seen', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const b = await device(cloud, 2);
    await a.sync.sync();
    const at = new Date(a.sync.lastSync?.getTime() ?? 0);
    expect(a.sync.lastSync).toEqual(at);
    tick();
    await b.sync.sync();
    tick();
    await a.sync.sync();
    expect(a.sync.devices).toEqual(
      new Map([
        [a.library.device.deviceId, at],
        [b.library.device.deviceId, new Date(at.getTime() + 1000)],
      ]),
    );
    expect(a.sync.lastSync?.getTime()).toBe(at.getTime() + 2000);
  });
});

describe('#37/AK5 audio files', () => {
  it('an uploaded or deleted file shows in the cloud state at once', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const t = await a.add('a.mp3');
    await a.sync.sync();
    expect(a.sync.inCloud(t.id)).toBe(true);
    tick();
    a.library.delete(new Set([t.id]));
    await a.sync.sync();
    expect(a.sync.inCloud(t.id)).toBe(false);
  });

  it('a track excluded after a failed upload is not uploaded', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const t = await a.add('a.mp3');
    cloud.abortPut = (name) => name.startsWith('audio/');
    await a.sync.sync();
    expect(a.sync.pending.map((x) => x.key)).toContain(`up:${t.id}`);
    cloud.abortPut = null;
    a.library.setNoUpload(new Set([t.id]), true);
    await a.sync.syncNow();
    expect([...cloud.files.keys()].filter((k) => k.startsWith('audio/'))).toEqual([]);
  });

  it('a good download leaves no task; a damaged one is retried', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const t = await a.add('a.mp3');
    await a.sync.sync();
    const b = await device(cloud, 2);
    await b.sync.sync();
    expect(b.library.hasFile(t.id)).toBe(true);
    expect(b.sync.pending).toEqual([]);

    const c = await device(cloud, 3);
    cloud.putDirect(Library.cloudAudioName(t), bytes('damaged'));
    await c.sync.sync();
    expect(c.library.hasFile(t.id)).toBe(false);
    expect(c.sync.pending.map((x) => x.key)).toEqual([`down:${t.id}`]);
    expect(String(c.sync.pending[0]?.lastError)).toContain(`download of ${t.id} failed`);
  });

  it('fetchAudio: here already, missing in the cloud, offline', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const t = await a.add('a.mp3');
    const requests = cloud.requests.length;
    expect(await a.sync.fetchAudio(t)).toBe(true); // here already
    expect(cloud.requests.length).toBe(requests);
    await a.sync.sync();
    const b = await device(cloud, 2, { eager: false });
    await b.sync.sync();
    cloud.offline = true;
    expect(await b.sync.fetchAudio(t)).toBe(false);
    cloud.offline = false;
    await cloud.delete(Library.cloudAudioName(t));
    expect(await b.sync.fetchAudio(t)).toBe(false);
    expect(b.library.hasFile(t.id)).toBe(false);
  });

  it('#39/AK3 fetchAudio keeps the file just loaded even above the cache limit; a sync trims the rest', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const t1 = await a.add('a.mp3');
    tick();
    const t2 = await a.add('b.mp3');
    await a.sync.sync();
    const b = await device(cloud, 2, { eager: false });
    await b.sync.sync();
    await b.library.setCacheLimit(1);
    expect(await b.sync.fetchAudio(t1)).toBe(true);
    expect(b.library.hasFile(t1.id), 'just loaded: kept').toBe(true);
    expect(await b.sync.fetchAudio(t2)).toBe(true);
    expect(b.library.hasFile(t2.id)).toBe(true);
    expect(b.library.hasFile(t1.id), 'above the limit and in the cloud: removed').toBe(false);
    await b.sync.sync();
    expect(b.library.hasFile(t2.id), 'a sync keeps nothing above the limit').toBe(false);
    // the desktop keeps every file
    await a.library.setCacheLimit(1);
    await a.sync.sync();
    expect(a.library.hasFile(t1.id) && a.library.hasFile(t2.id)).toBe(true);
  });

  it('#39/AK3 a failed trim of the cache leaves the files and the sync goes on', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const t = await a.add('a.mp3');
    await a.sync.sync();
    const b = await device(cloud, 2, { eager: false });
    await b.sync.sync();
    expect(await b.sync.fetchAudio(t)).toBe(true);
    await b.library.setCacheLimit(1);
    b.library.trimCache = () => Promise.reject(new Error('disk'));
    await b.sync.sync();
    expect(b.sync.status).toBe('idle');
    expect(b.library.hasFile(t.id)).toBe(true);
  });
});

describe('#10/AK7, #53/AK5 contents of a device file', () => {
  it('a track or folder the app cannot show makes the file unreadable: skipped, the rest is merged', async () => {
    const cloud = new InMemoryProvider();
    const a = await device(cloud, 1);
    const t = await a.add('a.mp3');
    const f = a.library.createFolder('F');
    await a.sync.sync();
    const good = cloud.files.get(ownName(a.library)) as Uint8Array;
    for (const [kind, id, field] of [
      ['tracks', t.id, 'fileName'],
      ['folders', f.id, 'name'],
    ] as const) {
      const j = JSON.parse(text(good)) as { [k: string]: { [id: string]: { values: { [k: string]: Json } } } };
      (j[kind]?.[id] as { values: { [k: string]: Json } }).values[field] = 7;
      cloud.putDirect(ownName(a.library), bytes(JSON.stringify(j)));
      const b = await device(cloud, 2);
      const own = await b.add('b.mp3');
      await b.sync.sync();
      expect(b.sync.status, kind).toBe('idle');
      expect(
        b.library.tracks.map((x) => x.id),
        kind,
      ).toEqual([own.id]);
      expect(b.library.lastError, kind).toBeNull();
    }
  });

  it('a generation that is not a counter counts as 0', async () => {
    for (const g of ['x', -5, 2.5, 0x80000000] as Json[]) {
      const cloud = new InMemoryProvider();
      const a = await device(cloud, 1);
      await a.add('a.mp3');
      cloud.putDirect(ownName(a.library), withGeneration(a, g));
      tick();
      await a.add('b.mp3');
      await a.sync.sync();
      expect(a.sync.status, `${g}`).toBe('idle');
      expect(cloudGeneration(cloud, a.library), `${g}`).toBe(1);
      expect([...cloud.files.keys()]).toContain(CloudSync.backupName(a.library.device.deviceId, 1));
    }
    // the largest counter is one
    const f = CloudSync.decodeDevice(
      'devices/00000000000000aa.json',
      bytes(text(CloudSync.encodeDevice(SharedState.empty, '00000000000000aa', 0x7fffffff, new Date(0)))),
    );
    expect(f.generation).toBe(0x7fffffff);
    expect(
      CloudSync.decodeDevice(
        'devices/00000000000000aa.json',
        CloudSync.encodeDevice(SharedState.empty, 'x', 0, new Date(0)),
      ).generation,
    ).toBe(0);
  });

  it('a time of writing that is not a time counts as unknown', () => {
    for (const w of ['x', -5, 1.5] as Json[]) {
      const j = JSON.parse(
        text(CloudSync.encodeDevice(SharedState.empty, '00000000000000aa', 1, new Date(Date.UTC(2026, 0)))),
      ) as { [k: string]: Json };
      j['written'] = w;
      const f = CloudSync.decodeDevice('devices/00000000000000aa.json', bytes(JSON.stringify(j)));
      expect(f.written, `${w}`).toBeNull();
    }
    const f = CloudSync.decodeDevice(
      'devices/00000000000000aa.json',
      CloudSync.encodeDevice(SharedState.empty, '00000000000000aa', 4, new Date(Date.UTC(2026, 2, 4))),
    );
    expect(f.written).toEqual(new Date(Date.UTC(2026, 2, 4)));
    expect(f.generation).toBe(4);
    expect(f.deviceId).toBe('00000000000000aa');
    expect(f.copy).toBe(false);
    expect(f.name).toBe('devices/00000000000000aa.json');
    expect(() => CloudSync.decodeDevice('format.json', f.bytes)).toThrow('not a device file: format.json');
  });

  it('a time of writing beyond the range of a date makes the file unreadable', () => {
    for (const [w, ok] of [
      [8640000000000000, true],
      [8640000000000001, false],
    ] as const) {
      const j = JSON.parse(text(CloudSync.encodeDevice(SharedState.empty, '00000000000000aa', 1, new Date(0)))) as {
        [k: string]: Json;
      };
      j['written'] = w;
      const decode = () => CloudSync.decodeDevice('devices/00000000000000aa.json', bytes(JSON.stringify(j)));
      if (ok) expect(decode().written?.getTime()).toBe(w);
      else expect(decode).toThrow(/out of range/);
    }
  });
});

describe('#37 sync() (without the repair of #65, #111)', () => {
  it('a disposed engine or a read-only library sends nothing', async () => {
    const cloud = new InMemoryProvider();
    const d = new Device(cloud, 1);
    await d.library.load();
    d.sync.dispose();
    await d.sync.sync();
    expect(cloud.requests).toEqual([]);
    const s = new CloudSync(cloud, await tooNewLibrary());
    onTestFinished(() => s.dispose());
    await s.sync();
    expect(s.status).toBe('tooNew');
    expect(cloud.requests).toEqual([]);
  });

  it('a sync writes the latest local state, also a change still waiting to be saved', async () => {
    const cloud = new InMemoryProvider();
    const library = new Library(new MemoryFileStore(), {
      probe: () => 2.5,
      readSource: async () => null,
      saveDelay: 60 * 60 * 1000,
    });
    await library.load();
    const s = new CloudSync(cloud, library);
    onTestFinished(() => {
      s.dispose();
      library.dispose();
    });
    library.metronomePreset = { bpm: 66 };
    await s.sync();
    expect(fileOf(cloud, library).settings.values['metronome.bpm']).toBe(66);
  });
});

describe('#37 dispose', () => {
  it('a disposed engine sends nothing and is ended', async () => {
    const cloud = new InMemoryProvider();
    const d = new Device(cloud, 1);
    await d.library.load();
    d.sync.dispose();
    await d.sync.sync();
    expect(cloud.requests).toEqual([]);
    expect(() => d.sync.addListener(() => undefined)).toThrow(Error);
  });

  it('a sync running while the engine is disposed tells no listener any more', async () => {
    const cloud = new InMemoryProvider();
    const d = new Device(cloud, 1);
    await d.library.load();
    let heard = 0;
    d.sync.listen(() => heard++);
    const running = d.sync.sync();
    d.sync.dispose();
    const before = heard;
    await running;
    expect(heard).toBe(before);
    expect(d.sync.status).toBe('idle');
  });
});
