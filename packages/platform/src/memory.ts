// In memory, for tests and the fake platform of the browser tests (M8): MemoryFileStore as the FileStore of the tests of
// the Flutter app, MemorySecretStore as in app/lib/sync/secret_store.dart.
import { sha256Hex } from './sha256.ts';
import type { FileStore, SecretStore, StorageInfo } from './types.ts';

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
    const bytes = this.files.get(from);
    if (!bytes) throw new Error(`${from} is missing`);
    this.files.delete(from);
    this.files.set(to, bytes);
  }

  async sha256(name: string): Promise<string | null> {
    const bytes = this.files.get(name);
    return bytes ? sha256Hex(bytes) : null;
  }

  locate(name: string): string {
    return name;
  }

  localPath(): string | null {
    return null;
  }

  async storageInfo(): Promise<StorageInfo> {
    let used = 0;
    for (const bytes of this.files.values()) used += bytes.length;
    return { used };
  }

  async size(name: string): Promise<number | null> {
    return this.files.get(name)?.length ?? null;
  }

  async requestPersistence(): Promise<boolean | null> {
    return null;
  }
}

export class MemorySecretStore implements SecretStore {
  readonly values = new Map<string, string>();

  async read(key: string): Promise<string | null> {
    return this.values.get(key) ?? null;
  }

  async write(key: string, value: string): Promise<void> {
    this.values.set(key, value);
  }

  async delete(key: string): Promise<void> {
    this.values.delete(key);
  }
}
