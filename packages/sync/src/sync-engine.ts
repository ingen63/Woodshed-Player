// #177 (M10): sync engine (#37, #53, plan W5), ported from app/lib/sync/sync_engine.dart: merges the library with the
// state of every other device and moves the audio files. Plain TypeScript on top of one or more CloudProviders, the
// same in the desktop app and in the browser.
//
// Layout at every source (docs/KONZEPT-SYNC.md), the same as the Flutter app writes it:
//   format.json                         format version and library ID
//   devices/<device-id>.json            state of that device; only that device writes the file
//   backup/<device-id>/state-<n>.json   the last 5 own states
//   audio/<hash>.<ext>                  audio files, named after the SHA-256 of their contents
//
// One sync: (1) at every source check `format.json`, read every `devices/*.json` (conflict copies too) and merge all of
// them into the library (stamps per field, stamps.ts; the merge is commutative and idempotent, so the order of files
// and sources does not matter). (2) Write the merged state to the own device file at every source; the previous
// contents go to a backup slot first. No write is conditional: no device writes the file of another one. Conflict
// copies and files of devices gone for `CloudSync.staleAfter` are deleted once their contents are in the own file.
// (3) Per source, list `audio/` and plan the tasks: upload what is missing, delete what was deleted or excluded,
// download (desktop) what is missing here. Tasks that fail are retried with growing delays and given up after a few
// attempts; a source without connection waits and is retried later.
//
// Several sources make a bridge (#53/AK4): a device syncing with the cloud and with a paired device carries the
// changes of each to the other, because its own file holds everything it merged. Google Drive (#54) and a paired
// device (#56) are just further CloudProviders.
//
// Durations are milliseconds. Time comes from `now` (injected, as in the Dart engine); the timers are the global
// setTimeout and clearTimeout, which the tests replace with fake timers.
import {
  ChangeNotifier,
  FormatError,
  Hlc,
  Library,
  Playlist,
  SharedState,
  Track,
  TrackFolder,
  TrackSortOrder,
  asStringOrNull,
  encodeJson,
  isFiniteJson,
  isJsonObject,
  sameJson,
  type Json,
  type RandomSource,
} from '@woodshed/storage';
import { CloudError, CloudOffline, type CloudProvider } from './cloud-provider.ts';
import type { SyncService, SyncStatus } from './sync-service.ts';

const DAY = 24 * 60 * 60 * 1000;

/** A source holds the library in a newer format. */
export class SyncTooNew extends Error {
  readonly version: number;
  constructor(version: number) {
    super(`SyncTooNew(${version})`);
    this.name = 'SyncTooNew';
    this.version = version;
  }
}

/** A task of the queue of one source: `state`, `up:<hash>`, `down:<hash>` or `rm:<hash>`. */
export class SyncTask {
  readonly key: string;
  attempts = 0;
  notBefore: Date | null = null;
  /** Failed `CloudSync.maxAttempts` times: not retried until `syncNow` or the next start. */
  parked = false;
  lastError: unknown = null;

  constructor(key: string) {
    this.key = key;
  }
}

/** A device file as read from a source. */
export interface DeviceFile {
  readonly name: string;
  readonly deviceId: string;
  /** A conflict copy made by the storage, not the file the device writes. */
  readonly copy: boolean;
  readonly bytes: Uint8Array;
  readonly state: SharedState;
  /** Counts the writes of the device; picks the backup slot. */
  readonly generation: number;
  /** When the device wrote the file (its clock); null if unknown. */
  readonly written: Date | null;
}

/** Contents of `format.json`; both null if it is missing or damaged. */
interface Format {
  readonly version: number | null;
  readonly id: string | null;
}

const NO_FORMAT: Format = { version: null, id: null };

function parseFormat(bytes: Uint8Array): Format {
  let j: unknown;
  // Stryker disable BlockStatement: an empty catch leaves `j` undefined, which the check below turns into NO_FORMAT as well
  try {
    j = JSON.parse(decodeUtf8(bytes));
  } catch {
    // damaged: written again with the library ID of this device
    return NO_FORMAT;
  }
  // Stryker restore BlockStatement
  if (!isJsonObject(j)) return NO_FORMAT;
  const v = j['formatVersion'];
  const id = j['libraryId'];
  return {
    version: Number.isInteger(v) ? (v as number) : null,
    id: typeof id === 'string' && id.length > 0 ? id : null,
  };
}

const decodeUtf8 = (bytes: Uint8Array): string => new TextDecoder('utf-8', { fatal: true }).decode(bytes);
const encodeUtf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

/** What one sync read from one source. */
interface Read {
  readonly files: DeviceFile[];
  own: DeviceFile | null;
  ownBytes: Uint8Array | null;
}

/** One storage the device syncs with, with its own queue. */
class Source {
  readonly provider: CloudProvider;
  readonly queue = new Map<string, SyncTask>();
  audio = new Set<string>();
  /** The last sync could not reach it. */
  // Stryker disable next-line BooleanLiteral: every sync sets it to false before it is read
  offline = false;
  /** It holds another library (`format.json`): nothing is merged or written. */
  // Stryker disable next-line BooleanLiteral: #readFormat sets it to false before it is read; a source whose state is not due was read before
  foreign = false;

  constructor(provider: CloudProvider) {
    this.provider = provider;
  }

  /** The task of the state; every sync puts it in the queue before it is used. */
  get state(): SyncTask {
    return this.queue.get('state') as SyncTask;
  }
}

export interface CloudSyncOptions {
  /** Further sources after the first one (a paired device, #56). */
  more?: readonly CloudProvider[];
  /** Download missing audio files right away (desktop); otherwise only when played (`fetchAudio`). */
  eagerDownload?: boolean;
  changeDelay?: number;
  backoffBase?: number;
  backoffMax?: number;
  /** Attempts per file before it is given up (protection against endless loops). */
  maxAttempts?: number;
  /** Automatic retries without a connection; after that only start, foreground and changes trigger one. */
  maxOfflineRetries?: number;
  now?: () => Date;
  random?: RandomSource;
}

const secureRandom: RandomSource = {
  nextInt: (max) => (crypto.getRandomValues(new Uint32Array(1))[0] as number) % max,
};

export class CloudSync extends ChangeNotifier implements SyncService {
  static readonly formatName = 'format.json';
  static readonly devicesPrefix = 'devices/';
  static deviceName(deviceId: string): string {
    return `${CloudSync.devicesPrefix}${deviceId}.json`;
  }
  static readonly backupCount = 5;
  static backupName(deviceId: string, n: number): string {
    return `backup/${deviceId}/state-${n}.json`;
  }

  /** #53/AK8: a device file not written for so long is merged and removed. */
  static readonly staleAfter = 180 * DAY;

  /** The own file is written again after this time even without changes, so it never looks stale. */
  static readonly refreshAfter = 30 * DAY;

  readonly library: Library;
  readonly eagerDownload: boolean;
  readonly changeDelay: number;
  readonly backoffBase: number;
  readonly backoffMax: number;
  readonly maxAttempts: number;
  readonly maxOfflineRetries: number;
  readonly #now: () => Date;
  readonly #random: RandomSource;

  readonly #sources: Source[] = [];
  #status: SyncStatus = 'idle';
  #running: Promise<void> | null = null;
  // Stryker disable next-line BooleanLiteral: #loop sets it to false before it is read
  #again = false;
  #offline = 0;
  #changeTimer: ReturnType<typeof setTimeout> | null = null;
  #retryTimer: ReturnType<typeof setTimeout> | null = null;
  #disposed = false;

  /** Format version already reported as too new: one message per version. */
  #reportedTooNew: number | null = null;

  /** Time of the last sync that got through. */
  lastSync: Date | null = null;

  /** When the next automatic retry is due (milliseconds); null if none is planned. */
  nextRetry: number | null = null;

  readonly #devices = new Map<string, Date | null>();

  constructor(provider: CloudProvider, library: Library, o: CloudSyncOptions = {}) {
    super();
    this.library = library;
    this.eagerDownload = o.eagerDownload ?? true;
    this.changeDelay = o.changeDelay ?? 5000;
    this.backoffBase = o.backoffBase ?? 2000;
    this.backoffMax = o.backoffMax ?? 5 * 60 * 1000;
    this.maxAttempts = o.maxAttempts ?? 5;
    this.maxOfflineRetries = o.maxOfflineRetries ?? 8;
    this.#now = o.now ?? (() => new Date());
    this.#random = o.random ?? secureRandom;
    for (const p of [provider, ...(o.more ?? [])]) this.#sources.push(new Source(p));
  }

  /** #54/AK8: every device whose file a sync read, with the time it last wrote it (its clock); the own device with the
   *  time of its last write. */
  get devices(): ReadonlyMap<string, Date | null> {
    return new Map(this.#devices);
  }

  /** The sources in sync order; the first one is the cloud if there is one. */
  get sources(): CloudProvider[] {
    return this.#sources.map((s) => s.provider);
  }

  /** The first source. */
  get provider(): CloudProvider {
    return (this.#sources[0] as Source).provider;
  }

  /** Adds a source, e.g. a paired device that connected (#56). It takes part from the next sync on. */
  addSource(p: CloudProvider): void {
    if (this.#sources.some((s) => s.provider === p)) return;
    this.#sources.push(new Source(p));
  }

  /** Removes a source with its queue (e.g. a paired device that went away). */
  removeSource(p: CloudProvider): void {
    const i = this.#sources.findIndex((s) => s.provider === p);
    if (i >= 0) this.#sources.splice(i, 1);
  }

  get status(): SyncStatus {
    return this.#status;
  }

  /** Tasks still waiting or given up, of every source (for tests and the status in #40). */
  get pending(): readonly SyncTask[] {
    return Object.freeze(this.#sources.flatMap((s) => [...s.queue.values()]));
  }

  /** Tasks given up after `maxAttempts`. */
  get failed(): SyncTask[] {
    return this.pending.filter((t) => t.parked);
  }

  listen(onChange: () => void): () => void {
    this.addListener(onChange);
    return () => this.removeListener(onChange);
  }

  inCloud(trackId: string): boolean {
    return this.#sources.some((s) => s.audio.has(trackId));
  }

  start(): Promise<void> {
    return this.sync();
  }

  resumed(): void {
    void this.sync();
  }

  localChanged(): void {
    // A new change gives the state another chance even if it gave up before.
    for (const s of this.#sources) {
      if (s.queue.get('state')?.parked === true) s.queue.delete('state');
    }
    this.#cancelChange();
    this.#changeTimer = setTimeout(() => void this.sync(), this.changeDelay);
  }

  syncNow(): Promise<void> {
    for (const t of this.pending) {
      t.parked = false;
      t.attempts = 0;
      t.notBefore = null;
    }
    this.#offline = 0;
    return this.sync();
  }

  /** Runs one sync; if one is running, another follows right after it. */
  sync(): Promise<void> {
    if (this.#disposed) return Promise.resolve();
    this.#cancelChange();
    if (this.#running !== null) {
      this.#again = true;
      return this.#running;
    }
    const running = this.#loop().finally(() => {
      this.#running = null;
    });
    this.#running = running;
    return running;
  }

  #cancelChange(): void {
    // Stryker disable next-line ConditionalExpression: clearTimeout(null) does nothing
    if (this.#changeTimer !== null) clearTimeout(this.#changeTimer);
    this.#changeTimer = null;
  }

  async #loop(): Promise<void> {
    do {
      this.#again = false;
      await this.#once();
    } while (
      this.#again &&
      this.#status !== 'offline' &&
      this.#status !== 'tooNew' &&
      this.#status !== 'foreignLibrary'
    );
  }

  async #once(): Promise<void> {
    this.#cancelRetry();
    this.nextRetry = null;
    if (this.library.readOnly) {
      this.#setStatus('tooNew');
      return;
    }
    this.#setStatus('syncing');
    try {
      this.library.flush();
      const active = [...this.#sources];
      for (const s of active) {
        s.offline = false;
        if (!s.queue.has('state')) s.queue.set('state', new SyncTask('state'));
      }
      // (0) format.json everywhere first: a library ID found at any source is taken over before a new one is made for
      // a source that has none yet
      const formats = new Map<Source, Format>();
      for (const s of active) {
        if (!this.#due(s.state)) continue;
        await this.#guard(s, s.state, async () => {
          formats.set(s, await this.#readFormat(s));
        });
      }
      if (this.library.device.libraryId === null) {
        const found = [...formats.values()].map((f) => f.id).find((id) => id !== null);
        // Stryker disable next-line ConditionalExpression: setLibraryId(undefined) keeps the library ID (copyWith) and only saves device.json again
        if (found !== undefined) await this.library.setLibraryId(found as string);
      }
      // (1) read every source, then merge everything at once
      const reads = new Map<Source, Read>();
      for (const [s, format] of formats) {
        await this.#guard(s, s.state, async () => {
          const r = await this.#read(s, format);
          if (r !== null) reads.set(s, r);
        });
      }
      const merged = [...reads.values()].flatMap((r) => r.files.map((f) => f.state));
      if (merged.length > 0) await this.library.mergeRemote(merged.reduce((a, b) => a.merge(b)));
      // (2) write the own file at every source that was read
      for (const [s, read] of reads) {
        if (await this.#guard(s, s.state, () => this.#write(s, read))) s.queue.delete('state');
      }
      // (3) audio at every source whose state got through: first download from all of them, then upload and delete,
      // so a file that arrived from one source goes on to the others at once (AK4)
      // Stryker disable next-line ConditionalExpression,LogicalOperator: a foreign source keeps its state task; an offline one is skipped in the loop below
      const ready = active.filter((s) => !s.offline && !s.foreign && !s.queue.has('state'));
      for (const downloads of [true, false]) {
        for (const s of ready) {
          if (s.offline) continue;
          try {
            if (downloads) {
              this.#plan(s, new Set((await s.provider.list('audio/')).map((e) => CloudSync.#hashOf(e.name))));
            } else {
              this.#plan(s, s.audio);
            }
            await this.#runTasks(s, downloads);
          } catch (e) {
            if (!(e instanceof CloudOffline)) throw e;
            s.offline = true;
          }
        }
      }
      await this.#trimCache();
      const reached = active.filter((s) => !s.offline).length;
      if (active.length > 0 && reached === 0) throw new CloudOffline();
      if (reached < active.length) {
        this.#offlineRetry();
      } else {
        this.#offline = 0;
        this.#scheduleRetry();
      }
      this.lastSync = this.#now();
      this.#setStatus(active.some((s) => s.foreign) ? 'foreignLibrary' : this.failed.length === 0 ? 'idle' : 'failed');
    } catch (e) {
      if (e instanceof CloudOffline) {
        this.#offlineRetry();
        this.#setStatus('offline');
      } else if (e instanceof SyncTooNew) {
        this.#setStatus('tooNew');
      } else {
        throw e;
      }
    }
  }

  #offlineRetry(): void {
    this.#offline++;
    if (this.#offline <= this.maxOfflineRetries) this.#retryIn(this.#backoff(this.#offline));
  }

  #due(t: SyncTask): boolean {
    return !t.parked && !(t.notBefore !== null && t.notBefore.getTime() > this.#now().getTime());
  }

  /** Runs `step` for source `s`; a failure counts against `task`. False if it did not get through. CloudOffline marks
   *  the source as offline; SyncTooNew stops the whole sync. */
  async #guard(s: Source, task: SyncTask, step: () => Promise<void>): Promise<boolean> {
    try {
      await step();
      return true;
    } catch (e) {
      if (e instanceof CloudOffline) {
        s.offline = true;
      } else if (e instanceof SyncTooNew) {
        throw e;
      } else {
        this.#fail(task, e);
      }
    }
    return false;
  }

  #fail(task: SyncTask, e: unknown): void {
    task.lastError = e;
    task.attempts++;
    if (task.attempts >= this.maxAttempts) {
      task.parked = true;
    } else {
      task.notBefore = new Date(this.#now().getTime() + this.#backoff(task.attempts));
    }
  }

  #setStatus(s: SyncStatus): void {
    this.#status = s;
    // Stryker disable next-line ConditionalExpression: a disposed ChangeNotifier calls no listener
    if (!this.#disposed) this.notifyListeners();
  }

  // ---- State: format.json and device files (#53) ----

  /** Settles `format.json` and reads every device file of `s`. Null if `s` holds another library. */
  async #read(s: Source, format: Format): Promise<Read | null> {
    if (!(await this.#settleFormat(s, format))) return null;
    const ownName = CloudSync.deviceName(this.library.device.deviceId);
    const read: Read = { files: [], own: null, ownBytes: null };
    for (const e of await s.provider.list(CloudSync.devicesPrefix)) {
      if (CloudSync.parseDeviceName(e.name) === null) continue; // not a device file: left alone
      const f = await s.provider.get(e.name);
      if (f === null) continue; // gone in the meantime
      let file: DeviceFile;
      try {
        file = CloudSync.decodeDevice(e.name, f.bytes);
      } catch (x) {
        if (x instanceof SyncTooNew) {
          this.#reportTooNew(x.version);
          throw x;
        }
        // #53/AK5: no error; the file stays and is tried again on the next sync
        if (e.name === ownName) read.ownBytes = f.bytes;
        continue;
      }
      read.files.push(file);
      if (!file.copy) this.#seen(file.deviceId, file.written);
      if (e.name === ownName) {
        read.own = file;
        read.ownBytes = f.bytes;
      }
    }
    return read;
  }

  /** Reads `format.json` of `s` (#53/AK9): a newer format stops the sync without writing. */
  async #readFormat(s: Source): Promise<Format> {
    s.foreign = false;
    const f = await s.provider.get(CloudSync.formatName);
    const format = f === null ? NO_FORMAT : parseFormat(f.bytes);
    const v = format.version;
    // Stryker disable next-line ConditionalExpression: null > formatVersion is false
    if (v !== null && v > SharedState.formatVersion) {
      this.#reportTooNew(v);
      throw new SyncTooNew(v);
    }
    return format;
  }

  /** #53/AK9: another library ID is not merged. Writes `format.json` if it is missing, damaged or older, with the
   *  library ID of this device (a new one if it has none yet). */
  async #settleFormat(s: Source, format: Format): Promise<boolean> {
    const mine = this.library.device.libraryId;
    const id = format.id;
    // Stryker disable next-line ConditionalExpression: the library ID found at a source is taken over before any source is read, so `mine` is set here
    if (mine !== null && id !== null && id !== mine) {
      s.foreign = true;
      return false;
    }
    if (id !== null && format.version === SharedState.formatVersion) return true;
    const useId = id ?? mine ?? this.#newLibraryId();
    await s.provider.put(CloudSync.formatName, CloudSync.encodeFormat(useId));
    // two devices may create it at the same moment: the one stored wins, before anything is merged
    const stored = await s.provider.get(CloudSync.formatName);
    const adopt = (stored === null ? null : parseFormat(stored.bytes).id) ?? useId;
    if (mine !== null && adopt !== mine) {
      s.foreign = true;
      return false;
    }
    // Stryker disable next-line ConditionalExpression: here `adopt` equals `mine` when it is set; setLibraryId with the same ID only saves device.json again
    if (mine === null) await this.library.setLibraryId(adopt);
    return true;
  }

  #newLibraryId(): string {
    let id = '';
    for (let i = 0; i < 16; i++) id += this.#random.nextInt(256).toString(16).padStart(2, '0');
    return id;
  }

  #reportTooNew(version: number): void {
    if (this.#reportedTooNew !== version) this.library.report({ kind: 'cloudTooNew', version });
    this.#reportedTooNew = version;
  }

  /** Writes the merged state to the own device file of `s` if it differs (#53/AK1), after keeping the previous contents
   *  as a backup (#53/AK7). Then removes conflict copies and stale files whose contents are in it (#53/AK6, AK8). */
  async #write(s: Source, read: Read): Promise<void> {
    const me = this.library.device.deviceId;
    const mine = this.library.state;
    const own = read.own;
    const now = this.#now();
    const fresh =
      own !== null && own.written !== null && now.getTime() - own.written.getTime() < CloudSync.refreshAfter;
    // Stryker disable next-line ConditionalExpression: without an own file `fresh` is false
    if (own === null || !fresh || !sameJson(own.state.toJson(), mine.toJson())) {
      const generation = own?.generation ?? 0;
      const previous = read.ownBytes;
      if (previous !== null) {
        // the slot follows the generation, so the last 5 remain
        await s.provider.put(CloudSync.backupName(me, (generation % CloudSync.backupCount) + 1), previous);
      }
      await s.provider.put(CloudSync.deviceName(me), CloudSync.encodeDevice(mine, me, generation + 1, now));
      this.#seen(me, now);
    }
    await this.library.markSynced(); // #104
    for (const f of read.files) {
      const stale =
        // Stryker disable next-line ConditionalExpression: the own file is not fresh when it is that old, so it was written anew above and no longer matches what was read
        f.deviceId !== me &&
        !f.copy &&
        f.written !== null &&
        now.getTime() - f.written.getTime() >= CloudSync.staleAfter;
      if (!f.copy && !stale) continue;
      // merged above and written into the own file; delete only what was read (no data loss)
      const again = await s.provider.get(f.name);
      if (again !== null && CloudSync.#same(again.bytes, f.bytes)) {
        await s.provider.delete(f.name);
        if (stale) this.#devices.delete(f.deviceId);
      }
    }
  }

  #seen(device: string, written: Date | null): void {
    const known = this.#devices.get(device) ?? null;
    // Stryker disable next-line EqualityOperator: an equal time replaces the entry with the same time
    if (!this.#devices.has(device) || (written !== null && (known === null || written.getTime() > known.getTime()))) {
      this.#devices.set(device, written);
    }
  }

  static #same(a: Uint8Array, b: Uint8Array): boolean {
    if (a.length !== b.length) return false;
    // Stryker disable next-line EqualityOperator: past the end both arrays give undefined
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  /** The device ID of a file under `devices/` and whether it is a conflict copy; null for other files.
   *
   *  Storages keep both versions of a file written twice at once under a new name (#53/AK6): Google Drive for desktop
   *  `<id> (1).json`, the OneDrive API (`conflictBehavior=rename`) `<id> 1.json`, the OneDrive client
   *  `<id>-<device name>.json`, iCloud `<id> 2.json`, others `<id> (<name>'s conflicted copy <date>).json`, Syncthing
   *  `<id>.sync-conflict-<date>-<time>-<id>.json`. Device IDs are 16 hex digits, so whatever follows them up to `.json`
   *  (starting with another character) marks a copy. */
  static parseDeviceName(name: string): { deviceId: string; copy: boolean } | null {
    const m = /^devices\/([0-9a-f]{16})([^0-9a-f/][^/]*)?\.json$/.exec(name);
    if (m === null) return null;
    return { deviceId: m[1] as string, copy: m[2] !== undefined };
  }

  /** Decodes and checks a device file: not JSON, other types, missing stamps, numbers beyond a double, stamps out of
   *  range or records the app cannot show give a FormatError (#10/AK7); a newer format version gives SyncTooNew. */
  static decodeDevice(name: string, bytes: Uint8Array): DeviceFile {
    const kind = CloudSync.parseDeviceName(name);
    if (kind === null) throw new FormatError(`not a device file: ${name}`);
    try {
      const j: unknown = JSON.parse(decodeUtf8(bytes));
      if (!isJsonObject(j)) throw new FormatError('not an object');
      const v = j['formatVersion'];
      if (Number.isInteger(v) && (v as number) > SharedState.formatVersion) throw new SyncTooNew(v as number);
      if (v !== SharedState.formatVersion || !isFiniteJson(j)) {
        throw new FormatError('format version or numbers');
      }
      const state = SharedState.fromJson(j);
      // every record must be one the app can show (as when loading library.json)
      for (const [id, r] of state.tracks) Track.fromShared(id, r.values);
      for (const [id, r] of state.folders) TrackFolder.fromShared(id, r.values);
      for (const [id, r] of state.playlists) Playlist.fromShared(id, r.values);
      TrackSortOrder.parse(asStringOrNull(state.settings.values.get('sortOrder') ?? null));
      const g = j['generation'];
      const w = j['written'];
      // Stryker disable next-line EqualityOperator: 0 or a generation of 0 is the same
      const generation = Number.isInteger(g) && (g as number) >= 0 && (g as number) <= Hlc.maxCounter ? g : 0;
      let written: Date | null = null;
      if (Number.isInteger(w) && (w as number) >= 0) {
        // beyond the range of a date, as DateTime of Dart refuses it
        if ((w as number) > Hlc.maxMillis) throw new FormatError(`${name}: time of writing out of range`);
        written = new Date(w as number);
      }
      return {
        name,
        deviceId: kind.deviceId,
        copy: kind.copy,
        bytes,
        state,
        generation: generation as number,
        written,
      };
    } catch (e) {
      if (e instanceof SyncTooNew || e instanceof FormatError) throw e;
      throw new FormatError(`${name} unreadable: ${String(e)}`);
    }
  }

  /** A device file: the shared state, the writing device, a generation counter for the backup slots and the time of
   *  writing (for `staleAfter`). */
  static encodeDevice(s: SharedState, deviceId: string, generation: number, written: Date): Uint8Array {
    const j: { [key: string]: Json } = {
      ...s.toJson(),
      deviceId,
      generation,
      written: written.getTime(),
    };
    return encodeUtf8(encodeJson(j, '  '));
  }

  static encodeFormat(libraryId: string): Uint8Array {
    return encodeUtf8(encodeJson({ formatVersion: SharedState.formatVersion, libraryId }, '  '));
  }

  // ---- Audio ----

  /** Hash from `audio/<hash>.<ext>`. */
  static #hashOf(name: string): string {
    const base = name.substring(name.lastIndexOf('/') + 1);
    const dot = base.indexOf('.');
    // Stryker disable next-line EqualityOperator: hashes never start with a dot
    return dot < 0 ? base : base.substring(0, dot);
  }

  #plan(s: Source, hashes: ReadonlySet<string>): void {
    s.audio = new Set(hashes);
    const add = (key: string) => {
      if (!s.queue.has(key)) s.queue.set(key, new SyncTask(key));
    };
    const lib = this.library;
    const tracks = new Map(lib.tracks.map((t) => [t.id, t]));
    for (const t of tracks.values()) {
      const here = lib.hasFile(t.id);
      const there = s.audio.has(t.id);
      if (here && !there && lib.uploadable(t)) add(`up:${t.id}`);
      if (!here && there && this.eagerDownload) add(`down:${t.id}`);
    }
    // Only hashes the state knows: a file of a track this device has not seen yet stays.
    for (const h of s.audio) {
      const rec = lib.state.tracks.get(h);
      if (rec === undefined) continue;
      const t = tracks.get(h);
      // Stryker disable next-line ConditionalExpression: the library deletes every record it does not show at its next commit (a replaced one too), so after a merge an alive record has its track here
      if (!rec.alive || (t !== undefined && !lib.uploadable(t))) add(`rm:${h}`);
    }
    this.notifyListeners();
  }

  /** Runs the due downloads of `s`, or its other audio tasks. CloudOffline stops all of them. */
  async #runTasks(s: Source, downloads: boolean): Promise<void> {
    for (const task of [...s.queue.values()]) {
      // Stryker disable next-line ConditionalExpression,StringLiteral: the state task is never in the queue while audio tasks run (`ready` needs it gone)
      if (task.key === 'state' || !this.#due(task)) continue;
      // Stryker disable next-line ConditionalExpression: running every due task in both rounds gives the same tasks in the same order of sources
      if (task.key.startsWith('down:') !== downloads) continue;
      try {
        await this.#execute(s, task.key);
        s.queue.delete(task.key);
      } catch (e) {
        if (e instanceof CloudOffline) throw e;
        this.#fail(task, e);
      }
    }
  }

  async #execute(s: Source, key: string): Promise<void> {
    const colon = key.indexOf(':');
    const hash = key.substring(colon + 1);
    const lib = this.library;
    const t = lib.track(hash);
    switch (key.substring(0, colon)) {
      case 'up': {
        if (t === null || !lib.uploadable(t) || !lib.hasFile(hash)) return;
        const bytes = await lib.readAudio(t);
        if (bytes === null) return;
        // Content-addressed: writing the same file again changes nothing, so this is idempotent.
        await s.provider.put(Library.cloudAudioName(t), bytes);
        s.audio.add(hash);
        return;
      }
      case 'down':
        // Stryker disable next-line ConditionalExpression: the library marks only files of its own tracks absent, so without a track hasFile is true
        if (t === null || lib.hasFile(hash)) return;
        // #53/AK5: a file with the wrong hash is not stored; the task is tried again later
        if (!(await this.#download(s.provider, t))) throw new CloudError(`download of ${hash} failed`);
        return;
      default: {
        // rm
        const rec = lib.state.tracks.get(hash);
        if (rec === undefined) return;
        // Stryker disable next-line ConditionalExpression,LogicalOperator: the library deletes every record it does not show at its next commit (a replaced one too), so an alive record has its track here and a deleted one none
        if (rec.alive && t !== null && lib.uploadable(t)) return;
        for (const e of await s.provider.list(`audio/${hash}`)) await s.provider.delete(e.name);
        s.audio.delete(hash);
      }
    }
  }

  async #download(p: CloudProvider, t: Track): Promise<boolean> {
    const f = await p.get(Library.cloudAudioName(t));
    if (f === null) return false;
    return this.library.addAudio(t.id, f.bytes);
  }

  async fetchAudio(track: Track): Promise<boolean> {
    if (this.library.hasFile(track.id)) return true;
    let ok = false;
    for (const s of [...this.#sources]) {
      try {
        if (await this.#download(s.provider, track)) {
          ok = true;
          break;
        }
      } catch {
        // try the next source
      }
    }
    if (!ok) return false;
    await this.#trimCache(new Set([track.id])); // the file just loaded is about to be played
    return true;
  }

  /** #39/AK3: without eager downloads (browser) the device is a cache of the cloud: above its limit the files used
   *  longest ago go, as far as they are in the cloud. Desktop keeps every file. */
  async #trimCache(keep: ReadonlySet<string> = new Set()): Promise<void> {
    if (this.eagerDownload) return;
    try {
      await this.library.trimCache({ inCloud: (id) => this.inCloud(id), keep });
    } catch {
      // a failed delete leaves the file; the next sync tries again
    }
  }

  #backoff(attempt: number): number {
    return Math.round(Math.min(this.backoffBase * 2 ** (attempt - 1), this.backoffMax));
  }

  /** Plans a retry when the earliest waiting task is due. */
  #scheduleRetry(): void {
    const now = this.#now().getTime();
    let next: number | null = null;
    for (const t of this.pending) {
      if (t.parked) continue;
      const at = t.notBefore?.getTime() ?? now;
      // Stryker disable next-line EqualityOperator: an equal time gives the same retry
      if (next === null || at < next) next = at;
    }
    if (next !== null) this.#retryIn(Math.max(0, next - now));
  }

  #retryIn(ms: number): void {
    // Stryker disable next-line CallExpression: #once cancels the planned retry before anything can plan another one
    this.#cancelRetry();
    this.nextRetry = ms;
    this.#retryTimer = setTimeout(() => void this.sync(), ms);
  }

  #cancelRetry(): void {
    // Stryker disable next-line ConditionalExpression: clearTimeout(null) does nothing
    if (this.#retryTimer !== null) clearTimeout(this.#retryTimer);
    this.#retryTimer = null;
  }

  override dispose(): void {
    this.#disposed = true;
    this.#cancelChange();
    this.#cancelRetry();
    super.dispose();
  }
}
