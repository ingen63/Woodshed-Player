// Library in memory for the tests, as `_Lib` of app/test/library_rules_test.dart and the helpers of
// app/test/library_test.dart: never the real library.
import { MemoryFileStore, sha256Hex, type StorageInfo } from '@woodshed/platform';
import { Library, type DurationProbe } from '../library.ts';
import type { Json } from '../stamps.ts';
import type { Track } from '../track.ts';
import { Random } from './random.ts';

export const t0 = new Date(Date.UTC(2026, 10, 1));

/** Import sources: name → contents (generated text, no real audio). */
export const sources = new Map<string, Uint8Array>();

export const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
export const hash = (b: Uint8Array): Promise<string> => sha256Hex(b);
export const text = (b: Uint8Array | null | undefined): string => new TextDecoder().decode(b ?? new Uint8Array());

/** An MP3-like file whose ID3v2.3 tag holds a front cover. */
export function withCover(contents: string, cover: number[]): Uint8Array {
  const syncsafe = (v: number) => [(v >> 21) & 0x7f, (v >> 14) & 0x7f, (v >> 7) & 0x7f, v & 0x7f];
  const codes = (s: string) => [...s].map((c) => c.charCodeAt(0));
  const apic = [0, ...codes('image/jpeg'), 0, 3, 0, ...cover];
  const frame = [...codes('APIC'), 0, 0, 0, apic.length, 0, 0, ...apic];
  return new Uint8Array([...codes('ID3'), 3, 0, 0, ...syncsafe(frame.length), ...frame, ...bytes(contents)]);
}

export interface LibOptions {
  store?: MemoryFileStore;
  probe?: DurationProbe;
  /** Milliseconds. */
  saveDelay?: number;
  now?: Date;
  readSource?: (s: string) => Promise<Uint8Array | null>;
}

export class Lib {
  readonly store: MemoryFileStore;
  now: Date;
  readonly library: Library;
  notified = 0;

  constructor(o: LibOptions = {}) {
    this.store = o.store ?? new MemoryFileStore();
    this.now = o.now ?? t0;
    this.library = new Library(this.store, {
      probe: o.probe ?? (() => 2.5),
      readSource:
        o.readSource ??
        (async (s) => {
          if (s.startsWith('throw')) throw new Error('unreadable');
          return sources.get(s) ?? null;
        }),
      now: () => this.now,
      saveDelay: o.saveDelay ?? 0,
      random: new Random(1),
    });
    this.library.addListener(() => this.notified++);
  }

  async add(name: string, o: { contents?: string; bytes?: Uint8Array } = {}): Promise<Track> {
    sources.set(name, o.bytes ?? bytes(o.contents ?? `audio ${name}`));
    const r = await this.library.importFiles([name]);
    const all = [...r.imported, ...r.duplicates];
    if (all.length !== 1) throw new Error(`expected one track, got ${all.length}`);
    return all[0] as Track;
  }

  /** library.json as stored. */
  get saved(): { [key: string]: Json } {
    return JSON.parse(text(this.store.files.get(Library.indexName))) as { [key: string]: Json };
  }
}

export async function loaded(o: LibOptions = {}): Promise<Lib> {
  const l = new Lib(o);
  await l.library.load();
  return l;
}

/** A store that counts the writes of library.json. */
export class CountingStore extends MemoryFileStore {
  indexWrites = 0;
  override async write(name: string, b: Uint8Array): Promise<void> {
    if (name === Library.indexName) this.indexWrites++;
    return super.write(name, b);
  }
}

/** A store whose used storage cannot be measured: only the library's own notifications remain. */
export class NoStorageStore extends MemoryFileStore {
  override async storageInfo(): Promise<StorageInfo> {
    throw new Error('no storage');
  }
}

/** A store whose writes of library.json fail. */
export class FailingStore extends MemoryFileStore {
  override async write(name: string, b: Uint8Array): Promise<void> {
    if (name === Library.indexName) throw new Error('disk full');
    return super.write(name, b);
  }
}

/** Field `key` of the saved record `id` in `group` (tracks, folders, playlists). */
export function savedValues(saved: { [key: string]: Json }, group: string, id: string): { [key: string]: Json } {
  const records = saved[group] as { [key: string]: { [key: string]: Json } };
  return (records[id] as { [key: string]: Json })['values'] as { [key: string]: Json };
}

/** Waits a moment of real time (an absence: nothing may happen meanwhile). */
export const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
