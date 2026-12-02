// #172: the library folder of the desktop app through the commands of the app (src/platform.rs, src/files.rs): the
// folder of the Flutter app (Invariante 1), atomic writes, contents as raw bytes (BP3). Calls run one after another in
// call order, as IoFileStore of the Flutter app.
import { sha256Hex } from '../sha256.ts';
import type { FileStore, StorageInfo } from '../types.ts';
import { parseFound, type Ipc } from './ipc.ts';

export class TauriFileStore implements FileStore {
  readonly #ipc: Ipc;
  /** The library folder (device-local path), from `files_dirs`. */
  readonly base: string;
  readonly #separator: string;
  #queue: Promise<unknown> = Promise.resolve();

  private constructor(ipc: Ipc, base: string) {
    this.#ipc = ipc;
    this.base = base;
    this.#separator = base.includes('\\') ? '\\' : '/'; // Windows paths of Rust use backslashes
  }

  static async open(ipc: Ipc): Promise<TauriFileStore> {
    const [base] = (await ipc.invoke('files_dirs')) as [string, string, string];
    return new TauriFileStore(ipc, base);
  }

  #serial<T>(op: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(op);
    this.#queue = result.catch(() => undefined);
    return result;
  }

  read(name: string): Promise<Uint8Array | null> {
    return this.#serial(async () => parseFound((await this.#ipc.invoke('files_read', { name })) as ArrayBuffer));
  }

  write(name: string, bytes: Uint8Array): Promise<void> {
    return this.#serial(async () => {
      await this.#ipc.invoke('files_write', bytes, { 'x-name': encodeURIComponent(name) });
    });
  }

  exists(name: string): Promise<boolean> {
    return this.#serial(async () => (await this.#ipc.invoke('files_exists', { name })) as boolean);
  }

  delete(name: string): Promise<void> {
    return this.#serial(async () => {
      await this.#ipc.invoke('files_delete', { name });
    });
  }

  rename(from: string, to: string): Promise<void> {
    return this.#serial(async () => {
      await this.#ipc.invoke('files_rename', { from, to });
    });
  }

  async sha256(name: string): Promise<string | null> {
    const bytes = await this.read(name);
    return bytes ? sha256Hex(bytes) : null;
  }

  size(name: string): Promise<number | null> {
    return this.#serial(async () => (await this.#ipc.invoke('files_size', { name })) as number | null);
  }

  /** The device-local path, for the audio core. */
  locate(name: string): string {
    return this.base + this.#separator + name.split('/').join(this.#separator);
  }

  localPath(name: string): string | null {
    return this.locate(name);
  }

  async storageInfo(): Promise<StorageInfo> {
    return (await this.#ipc.invoke('files_storage_info')) as StorageInfo;
  }

  /** Only the browser may evict storage. */
  async requestPersistence(): Promise<boolean | null> {
    return null;
  }
}
