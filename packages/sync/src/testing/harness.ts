// Devices for the tests of the sync engine, as `Device`, `device` and the helpers of app/test/sync_test.dart: libraries
// in a store in memory, each with its own device ID, on InMemoryProviders. Never a real account or the real library.
import { Library, SharedState, type Json, type Track } from '@woodshed/storage';
import { Random } from '@woodshed/test-kit/random';
import { onTestFinished } from 'vitest';
import type { InMemoryProvider } from '../in-memory-provider.ts';
import { CloudSync, type CloudSyncOptions } from '../sync-engine.ts';

/** The FileStore of the library (types of @woodshed/platform without depending on it). */
export type FileStore = ConstructorParameters<typeof Library>[0];
type StorageInfo = Awaited<ReturnType<FileStore['storageInfo']>>;

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

/** FileStore in memory, as MemoryFileStore of @woodshed/platform. */
export class MemoryFileStore implements FileStore {
  readonly files = new Map<string, Uint8Array>();

  async read(name: string): Promise<Uint8Array | null> {
    return this.files.get(name)?.slice() ?? null;
  }
  async write(name: string, bytes: Uint8Array): Promise<void> {
    this.files.set(name, bytes.slice());
  }
  async exists(name: string): Promise<boolean> {
    return this.files.has(name);
  }
  async delete(name: string): Promise<void> {
    this.files.delete(name);
  }
  async rename(from: string, to: string): Promise<void> {
    const b = this.files.get(from);
    if (b === undefined) throw new Error(`${from} is missing`);
    this.files.delete(from);
    this.files.set(to, b);
  }
  async sha256(name: string): Promise<string | null> {
    const b = this.files.get(name);
    return b === undefined ? null : hex(await crypto.subtle.digest('SHA-256', b.slice()));
  }
  locate(name: string): string {
    return name;
  }
  localPath(): string | null {
    return null;
  }
  async storageInfo(): Promise<StorageInfo> {
    let used = 0;
    for (const b of this.files.values()) used += b.length;
    return { used };
  }
  async size(name: string): Promise<number | null> {
    return this.files.get(name)?.length ?? null;
  }
  async requestPersistence(): Promise<boolean | null> {
    return null;
  }
}

/** The test clock shared by every device (each test starts it anew). */
export const clock = { now: new Date(Date.UTC(2026, 10, 1)) };

export function resetClock(at: Date = new Date(Date.UTC(2026, 10, 1))): void {
  clock.now = at;
}

export function tick(ms = 1000): void {
  clock.now = new Date(clock.now.getTime() + ms);
}

export const DAY = 24 * 60 * 60 * 1000;

/** Import sources: name → contents (generated text, no real audio). */
export const sources = new Map<string, Uint8Array>();

export const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
export const text = (b: Uint8Array | null | undefined): string => new TextDecoder().decode(b ?? new Uint8Array());

/** A library on `store` with the test clock. */
export function open(store: FileStore, o: { saveDelay?: number; random?: Random } = {}): Library {
  return new Library(store, {
    probe: () => 2.5,
    readSource: async (s) => sources.get(s) ?? null,
    now: () => clock.now,
    saveDelay: o.saveDelay ?? 0,
    ...(o.random === undefined ? {} : { random: o.random }),
  });
}

/** One device: its own library in memory, its own device ID, the same cloud. */
export class Device {
  readonly store = new MemoryFileStore();
  readonly library: Library;
  readonly sync: CloudSync;

  constructor(
    readonly cloud: InMemoryProvider,
    seed: number,
    o: { eager?: boolean } & CloudSyncOptions = {},
  ) {
    this.library = open(this.store, { random: new Random(seed) });
    this.sync = new CloudSync(cloud, this.library, {
      eagerDownload: o.eager ?? true,
      now: () => clock.now,
      changeDelay: 20,
      ...o,
    });
  }

  async add(name: string, o: { folderId?: string | null } = {}): Promise<Track> {
    if (!sources.has(name)) sources.set(name, bytes(`audio ${name}`));
    const r = await this.library.importFiles([name], { folderId: o.folderId ?? null });
    const all = [...r.imported, ...r.duplicates];
    if (all.length !== 1) throw new Error(`expected one track, got ${all.length}`);
    return all[0] as Track;
  }

  t(id: string): Track {
    const t = this.library.track(id);
    if (t === null) throw new Error(`no track ${id}`);
    return t;
  }
}

/** A loaded device whose engine is disposed at the end of the test. */
export async function device(cloud: InMemoryProvider, seed: number, o: { eager?: boolean } = {}): Promise<Device> {
  const d = new Device(cloud, seed, o);
  await d.library.load();
  onTestFinished(() => d.sync.dispose());
  return d;
}

/** Shared state in the cloud: every device file merged, as a new device would see it. */
export function cloudState(c: InMemoryProvider): SharedState {
  return [...c.files]
    .filter(([k]) => CloudSync.parseDeviceName(k) !== null)
    .map(([k, v]) => CloudSync.decodeDevice(k, v).state)
    .reduce((a, b) => a.merge(b), SharedState.empty)
    .purge(clock.now);
}

/** Name of the device file of `l`. */
export const ownName = (l: Library): string => CloudSync.deviceName(l.device.deviceId);

/** The device file of `l` as JSON. */
export function ownJson(c: InMemoryProvider, l: Library): { [key: string]: Json } {
  return JSON.parse(text(c.files.get(ownName(l)))) as { [key: string]: Json };
}

export const cloudGeneration = (c: InMemoryProvider, l: Library): number => ownJson(c, l)['generation'] as number;

/** Writes of device files (with every device on this storage). */
export const deviceWrites = (c: InMemoryProvider): number =>
  c.requests.filter((r) => r.startsWith('put devices/')).length;

/** Waits until `done` holds, polling in real time, instead of waiting a fixed time (#92). Fails only when the state is
 *  not reached within `hangGuard` milliseconds. */
export async function eventually(done: () => boolean, what: string, hangGuard = 60000): Promise<void> {
  const start = Date.now();
  while (!done() && Date.now() - start < hangGuard) await new Promise((r) => setTimeout(r, 5));
  if (!done()) throw new Error(`hang: «${what}» not reached within ${hangGuard / 1000} s`);
}

/** Lets every pending promise of the in-memory stores run (one macrotask; not faked by the fake timers). */
export function settle(): Promise<void> {
  const g = globalThis as unknown as { setImmediate(f: () => void): void };
  return new Promise((r) => g.setImmediate(r));
}
