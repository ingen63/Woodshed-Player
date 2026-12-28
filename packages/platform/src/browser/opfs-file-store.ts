// #35: the library in the Origin Private File System of the browser, as OpfsFileStore of the Flutter app
// (app/lib/app/file_store_web.dart): the same folder «WoodshedPlayer» and the same names (Invariante 1), so the web app
// keeps its library. Operations run one after another in call order.
import { sha256Hex } from '../sha256.ts';
import type { FileStore, StorageInfo } from '../types.ts';

/** Name of the library folder in the OPFS, as platform_web.dart. */
export const OPFS_DIR = 'WoodshedPlayer';

/** What the store needs of `navigator.storage`. */
export type Storage = Pick<StorageManager, 'estimate' | 'persisted' | 'persist'>;

/** Whether `error` means that the entry (or a folder on the way) is not there; anything else is a real failure (#215). */
function isMissing(error: unknown): boolean {
  const { name } = error as DOMException;
  return name === 'NotFoundError' || name === 'TypeMismatchError';
}

export class OpfsFileStore implements FileStore {
  readonly #root: FileSystemDirectoryHandle;
  readonly #storage: Storage;
  #queue: Promise<unknown> = Promise.resolve();

  private constructor(root: FileSystemDirectoryHandle, storage: Storage) {
    this.#root = root;
    this.#storage = storage;
  }

  /** The store in folder `dir` of the origin (created if missing). */
  static async open(dir: string = OPFS_DIR, storage: StorageManager = navigator.storage): Promise<OpfsFileStore> {
    const origin = await storage.getDirectory();
    return new OpfsFileStore(await origin.getDirectoryHandle(dir, { create: true }), storage);
  }

  /** The store in an existing folder handle (tests). */
  static at(root: FileSystemDirectoryHandle, storage: Storage): OpfsFileStore {
    return new OpfsFileStore(root, storage);
  }

  #serial<T>(op: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(op);
    this.#queue = result.catch(() => undefined);
    return result;
  }

  /** The folder of `name` and its last part; rejects if a folder on the way is missing (and not created). */
  async #parent(name: string, create = false): Promise<[FileSystemDirectoryHandle, string]> {
    const parts = name.split('/');
    const file = parts.pop() as string;
    let dir = this.#root;
    for (const p of parts) dir = await dir.getDirectoryHandle(p, { create });
    return [dir, file];
  }

  async #handle(name: string): Promise<FileSystemFileHandle | null> {
    try {
      const [dir, file] = await this.#parent(name);
      return await dir.getFileHandle(file);
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  async #read(name: string): Promise<Uint8Array | null> {
    const h = await this.#handle(name);
    return h ? new Uint8Array(await (await h.getFile()).arrayBuffer()) : null;
  }

  async #write(name: string, bytes: Uint8Array): Promise<void> {
    const [dir, file] = await this.#parent(name, true);
    const w = await (await dir.getFileHandle(file, { create: true })).createWritable();
    await w.write(bytes as Uint8Array<ArrayBuffer>);
    await w.close();
  }

  async #delete(name: string): Promise<void> {
    try {
      const [dir, file] = await this.#parent(name);
      await dir.removeEntry(file);
    } catch (error) {
      if (!isMissing(error)) throw error; // otherwise already gone
    }
  }

  read(name: string): Promise<Uint8Array | null> {
    return this.#serial(() => this.#read(name));
  }

  write(name: string, bytes: Uint8Array): Promise<void> {
    return this.#serial(() => this.#write(name, bytes));
  }

  exists(name: string): Promise<boolean> {
    return this.#serial(async () => (await this.#handle(name)) !== null);
  }

  delete(name: string): Promise<void> {
    return this.#serial(() => this.#delete(name));
  }

  rename(from: string, to: string): Promise<void> {
    return this.#serial(async () => {
      const bytes = await this.#read(from);
      if (!bytes) throw new Error(`${from} is missing`);
      await this.#write(to, bytes);
      await this.#delete(from);
    });
  }

  async sha256(name: string): Promise<string | null> {
    const bytes = await this.read(name);
    return bytes ? sha256Hex(bytes) : null;
  }

  size(name: string): Promise<number | null> {
    return this.#serial(async () => {
      const h = await this.#handle(name);
      return h ? (await h.getFile()).size : null;
    });
  }

  locate(name: string): string {
    return name;
  }

  localPath(): string | null {
    return null;
  }

  async storageInfo(): Promise<StorageInfo> {
    const estimate = await this.#storage.estimate();
    return {
      used: estimate.usage ?? 0,
      ...(estimate.quota === undefined ? {} : { quota: estimate.quota }),
      persisted: await this.#storage.persisted(),
    };
  }

  async requestPersistence(): Promise<boolean | null> {
    try {
      return (await this.#storage.persisted()) || (await this.#storage.persist());
    } catch {
      return false;
    }
  }
}
