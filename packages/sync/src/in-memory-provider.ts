// #177 (M10): cloud storage in memory for tests (#37/AK7, #53), as app/lib/sync/in_memory_provider.dart: never a real
// account. It can go offline, abort uploads and let «another device» write between reading and writing, and it counts
// every request.
import {
  CloudError,
  CloudOffline,
  VersionConflict,
  type CloudEntry,
  type CloudFile,
  type CloudProvider,
  type CloudQuota,
  type PutOptions,
} from './cloud-provider.ts';

/** A storage without versions refuses a conditional write (#53/AK3). */
export class UnsupportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedError';
  }
}

export class InMemoryProvider implements CloudProvider {
  /** With `conditional` false the storage knows no versions (#53/AK3): every version is empty and a conditional put
   *  throws UnsupportedError. */
  readonly conditional: boolean;
  readonly #files = new Map<string, CloudFile>();
  #version = 0;

  constructor(o: { conditional?: boolean } = {}) {
    this.conditional = o.conditional ?? true;
  }

  /** Every request: «list prefix», «get name», «put name», «delete name», «quota». */
  readonly requests: string[] = [];

  /** No connection: every request throws CloudOffline. */
  offline = false;

  /** Uploads of names for which this returns true are aborted (CloudError, nothing stored). */
  abortPut: ((name: string) => boolean) | null = null;

  /** Called before a put is applied, e.g. to let another device write in between. */
  beforePut: ((name: string) => Promise<void>) | null = null;

  /** Stored files (name → contents), for checks in tests. */
  get files(): Map<string, Uint8Array> {
    return new Map([...this.#files].map(([k, f]) => [k, f.bytes]));
  }

  versionOf(name: string): string | null {
    return this.#files.get(name)?.version ?? null;
  }

  #next(): string {
    return this.conditional ? `v${++this.#version}` : '';
  }

  countOf(request: string): number {
    return this.requests.filter((r) => r === request).length;
  }

  #call(request: string): void {
    this.requests.push(request);
    if (this.offline) throw new CloudOffline('in-memory provider offline');
  }

  async list(prefix: string): Promise<CloudEntry[]> {
    this.#call(`list ${prefix}`);
    return [...this.#files]
      .filter(([k]) => k.startsWith(prefix))
      .map(([name, f]) => ({ name, version: f.version, size: f.bytes.length }));
  }

  async get(name: string): Promise<CloudFile | null> {
    this.#call(`get ${name}`);
    return this.#files.get(name) ?? null;
  }

  async put(name: string, bytes: Uint8Array, options: PutOptions = {}): Promise<string> {
    this.#call(`put ${name}`);
    const ifVersion = options.ifVersion ?? null;
    const ifAbsent = options.ifAbsent ?? false;
    if (!this.conditional && (ifVersion !== null || ifAbsent)) {
      throw new UnsupportedError('no conditional writes');
    }
    await this.beforePut?.(name);
    if (this.abortPut?.(name) ?? false) throw new CloudError(`upload of ${name} aborted`);
    const current = this.#files.get(name);
    if ((ifAbsent && current !== undefined) || (ifVersion !== null && current?.version !== ifVersion)) {
      throw new VersionConflict(name);
    }
    const version = this.#next();
    this.#files.set(name, { bytes: bytes.slice(), version });
    return version;
  }

  /** Writes as another device would, without counting it as a request. */
  putDirect(name: string, bytes: Uint8Array): void {
    this.#files.set(name, { bytes: bytes.slice(), version: this.#next() });
  }

  async delete(name: string): Promise<void> {
    this.#call(`delete ${name}`);
    this.#files.delete(name);
  }

  async quota(): Promise<CloudQuota> {
    this.#call('quota');
    let used = 0;
    for (const f of this.#files.values()) used += f.bytes.length;
    return { used, total: null };
  }
}
