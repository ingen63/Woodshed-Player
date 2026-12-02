// A stand-in of the Origin Private File System for the tests in Node (only what OpfsFileStore calls), with the errors
// of the browser: NotFoundError for a missing entry, TypeMismatchError for a file where a folder is asked and back.
function error(name: string): Error {
  const e = new Error(name);
  e.name = name;
  return e;
}

export class FakeFile {
  bytes = new Uint8Array();
}

export class FakeDir {
  readonly entries = new Map<string, FakeDir | FakeFile>();

  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<FakeDir> {
    let e = this.entries.get(name);
    if (!e && options?.create) this.entries.set(name, (e = new FakeDir()));
    if (!e) throw error('NotFoundError');
    if (!(e instanceof FakeDir)) throw error('TypeMismatchError');
    return e;
  }

  async getFileHandle(name: string, options?: { create?: boolean }) {
    let e = this.entries.get(name);
    if (!e && options?.create) this.entries.set(name, (e = new FakeFile()));
    if (!e) throw error('NotFoundError');
    if (!(e instanceof FakeFile)) throw error('TypeMismatchError');
    const file = e;
    return {
      getFile: async () => ({ size: file.bytes.length, arrayBuffer: async () => file.bytes.slice().buffer }),
      createWritable: async () => {
        const parts: Uint8Array[] = [];
        return {
          write: async (b: Uint8Array) => void parts.push(b.slice()),
          close: async () => {
            const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
            parts.reduce((at, p) => (all.set(p, at), at + p.length), 0);
            file.bytes = all;
          },
        };
      },
    };
  }

  async removeEntry(name: string): Promise<void> {
    if (!this.entries.delete(name)) throw error('NotFoundError');
  }

  /** Every file below this folder, by name with «/». */
  files(prefix = ''): Map<string, Uint8Array> {
    const out = new Map<string, Uint8Array>();
    for (const [name, e] of this.entries) {
      if (e instanceof FakeFile) out.set(prefix + name, e.bytes);
      else for (const [n, b] of e.files(`${prefix}${name}/`)) out.set(n, b);
    }
    return out;
  }

  asHandle(): FileSystemDirectoryHandle {
    return this as unknown as FileSystemDirectoryHandle;
  }
}

/** `navigator.storage` with a fake directory. */
export class FakeStorage {
  readonly origin = new FakeDir();
  persistedNow = false;
  grant = true;
  persistCalls = 0;
  failPersist = false;

  async getDirectory(): Promise<FileSystemDirectoryHandle> {
    return this.origin.asHandle();
  }

  async estimate(): Promise<StorageEstimate> {
    return { usage: 1234, quota: 5678 };
  }

  async persisted(): Promise<boolean> {
    if (this.failPersist) throw new Error('not allowed');
    return this.persistedNow;
  }

  async persist(): Promise<boolean> {
    this.persistCalls++;
    this.persistedNow = this.grant;
    return this.grant;
  }

  asManager(): StorageManager {
    return this as unknown as StorageManager;
  }
}
