// #177 (M10): the sync as the app and its settings see it (#54/AK6, AK7–AK11), ported from
// app/lib/sync/cloud_account.dart. Without a chosen sync the app keeps NoSync and never loads the engine or a provider
// module: `CloudAccount.open` loads the Google part (`loadGoogle`) only if Google Drive was chosen on this device. This
// file must not import the engine or any provider (#37/AK2, #54/AK6). It fits the interface `CloudAccount` of the
// settings (apps/woodshed/src/lib/app/cloud-account.ts) member by member.
import {
  ChangeNotifier,
  compareNum,
  type Library,
  type SharedState,
  type Track,
  type TrackFolder,
} from '@woodshed/storage';
import type { SyncService, SyncStatus } from './sync-service.ts';

/** Storage of the library (docs/KONZEPT-SYNC.md: exactly one per library). */
export type CloudChoice = 'none' | 'google';

/** The state of the sync engine, as the settings name it. */
export type CloudSyncStatus = SyncStatus;

/** A backup of the own state at the provider (`backup/<device>/state-<n>.json`). */
export interface CloudBackup {
  readonly name: string;
  /** When the state was written; null if unknown. */
  readonly written: Date | null;
  readonly state: SharedState;
}

/** What the settings show of the storage space: used and granted bytes (null if unlimited). */
export class CloudSpace {
  readonly used: number;
  readonly total: number | null;

  constructor(used: number, total: number | null) {
    this.used = used;
    this.total = total;
  }

  get free(): number | null {
    return this.total === null ? null : Math.min(Math.max(this.total - this.used, 0), this.total);
  }
}

/** A folder of the library with the size of its audio files on this device (AK10). */
export interface FolderSize {
  readonly folder: TrackFolder;
  readonly bytes: number;
}

/** The provider part, loaded only once a sync is chosen (the sign-in, the provider and the engine together). */
export interface CloudBackend {
  addListener(listener: () => void): void;
  removeListener(listener: () => void): void;
  /** The engine for this provider. */
  readonly sync: SyncService;
  /** Reads what is stored (tokens, redirect answer). */
  load(): Promise<void>;
  readonly signedIn: boolean;
  readonly needsSignIn: boolean;
  /** True when signed in, false if it failed, null when the page went to the provider (web). */
  signIn(o: { doneText: string }): Promise<boolean | null>;
  cancelSignIn(): void;
  signOut(): Promise<void>;
  readonly lastSync: Date | null;
  /** Device ID → when it last wrote its state (the own one included). */
  readonly devices: ReadonlyMap<string, Date | null>;
  /** Errors of files given up (text for the details), empty if none. */
  readonly errors: readonly string[];
  space(): Promise<CloudSpace | null>;
  backups(): Promise<readonly CloudBackup[]>;
  dispose(): void;
}

/** Without an account: no request, no timer, no provider module (#37/AK2). */
export class NoSync extends ChangeNotifier implements SyncService {
  get status(): SyncStatus {
    return 'off';
  }
  async start(): Promise<void> {}
  resumed(): void {}
  localChanged(): void {}
  async syncNow(): Promise<void> {}
  inCloud(trackId: string): boolean {
    void trackId;
    return false;
  }
  async fetchAudio(track: Track): Promise<boolean> {
    void track;
    return false;
  }
  listen(onChange: () => void): () => void {
    this.addListener(onChange);
    return () => this.removeListener(onChange);
  }
}

/** The sync the app talks to; points to NoSync or to the engine of the chosen provider. */
export class SyncSwitch extends ChangeNotifier implements SyncService {
  #inner: SyncService = new NoSync();
  #stop: () => void;

  constructor() {
    super();
    this.#stop = this.#inner.listen(() => this.notifyListeners());
  }

  get inner(): SyncService {
    return this.#inner;
  }

  /** Uses `s` from now on; the previous one is not disposed here (its owner does it). */
  use(s: SyncService): void {
    if (s === this.#inner) return;
    this.#stop();
    this.#inner = s;
    this.#stop = s.listen(() => this.notifyListeners());
    this.notifyListeners();
  }

  get status(): SyncStatus {
    return this.#inner.status;
  }
  start(): Promise<void> {
    return this.#inner.start();
  }
  resumed(): void {
    this.#inner.resumed();
  }
  localChanged(): void {
    this.#inner.localChanged();
  }
  syncNow(): Promise<void> {
    return this.#inner.syncNow();
  }
  inCloud(trackId: string): boolean {
    return this.#inner.inCloud(trackId);
  }
  fetchAudio(track: Track): Promise<boolean> {
    return this.#inner.fetchAudio(track);
  }
  listen(onChange: () => void): () => void {
    this.addListener(onChange);
    return () => this.removeListener(onChange);
  }

  override dispose(): void {
    this.#stop();
    super.dispose();
  }
}

export interface CloudAccountOptions {
  library: Library;
  sync?: SyncSwitch;
  /** Loads the Google part; absent where Google Drive is not offered. */
  loadGoogle?: (() => Promise<CloudBackend>) | null;
  /** Desktop: the first sign-in asks which folders to sync (AK10). */
  chooseFolders?: boolean;
  /** #161/AK2: the system has no token store for the sign-in (Linux without libsecret); Google Drive is not offered
   *  and the settings say why. */
  secretStoreMissing?: boolean;
}

const EARLIEST = Number.NEGATIVE_INFINITY;

export class CloudAccount extends ChangeNotifier {
  readonly library: Library;
  readonly sync: SyncSwitch;
  readonly loadGoogle: (() => Promise<CloudBackend>) | null;
  readonly chooseFolders: boolean;
  readonly secretStoreMissing: boolean;

  #backend: CloudBackend | null = null;
  #signingIn = false;
  #folderChoice = false;
  readonly #changed = () => this.notifyListeners();

  constructor(o: CloudAccountOptions) {
    super();
    this.library = o.library;
    this.sync = o.sync ?? new SyncSwitch();
    this.loadGoogle = o.loadGoogle ?? null;
    this.chooseFolders = o.chooseFolders ?? false;
    this.secretStoreMissing = o.secretStoreMissing ?? false;
    this.sync.addListener(this.#changed);
  }

  /** Google Drive can be chosen on this device. */
  get googleAvailable(): boolean {
    return this.loadGoogle !== null;
  }

  get choice(): CloudChoice {
    return this.library.device.syncProvider === 'google' && this.googleAvailable ? 'google' : 'none';
  }

  get signedIn(): boolean {
    return this.#backend?.signedIn ?? false;
  }
  get needsSignIn(): boolean {
    return this.#backend?.needsSignIn ?? false;
  }
  get signingIn(): boolean {
    return this.#signingIn;
  }

  /** After the first sign-in on the desktop: the folders must be chosen before the first sync (AK10). */
  get needsFolderChoice(): boolean {
    return this.#folderChoice;
  }

  get status(): CloudSyncStatus {
    return this.sync.status;
  }
  get lastSync(): Date | null {
    return this.#backend?.lastSync ?? null;
  }
  get devices(): ReadonlyMap<string, Date | null> {
    return this.#backend?.devices ?? new Map();
  }
  get errors(): readonly string[] {
    return this.#backend?.errors ?? [];
  }
  get deviceId(): string {
    return this.library.device.deviceId;
  }

  /** At start, before the first sync: loads the provider only if one was chosen here (AK6). */
  async open(): Promise<void> {
    if (this.choice !== 'google') return;
    try {
      const b = await this.#load();
      if (b.signedIn) this.sync.use(b.sync);
    } catch {
      // module or stored sign-in not readable: no sync this run, the settings offer to sign in
    }
  }

  async #load(): Promise<CloudBackend> {
    const known = this.#backend;
    if (known !== null) return known;
    const b = await (this.loadGoogle as () => Promise<CloudBackend>)();
    await b.load();
    b.addListener(this.#changed);
    this.#backend = b;
    this.notifyListeners(); // what load found (signed in, sign-in needed) is shown
    return b;
  }

  /** AK7: chooses the storage. «None» signs out first; nothing local is removed. */
  async choose(c: CloudChoice): Promise<void> {
    if (c === this.choice) return;
    if (c === 'none') await this.signOut();
    await this.library.setSyncProvider(c === 'none' ? null : c);
    this.notifyListeners();
  }

  /** AK1, AK7: signs in. True when signed in, false if it failed, null when the page went to the provider and comes
   *  back signed in (web). */
  async signIn(o: { doneText?: string } = {}): Promise<boolean | null> {
    if (this.choice !== 'google' || this.#signingIn) return false;
    this.#signingIn = true;
    this.notifyListeners();
    try {
      const b = await this.#load();
      const ok = await b.signIn({ doneText: o.doneText ?? '' });
      if (ok !== true) return ok;
      if (this.chooseFolders && !this.library.device.synced) {
        this.#folderChoice = true; // AK10: the sync starts once the folders are chosen
      } else {
        this.#startSync(b);
      }
      return true;
    } finally {
      this.#signingIn = false;
      this.notifyListeners();
    }
  }

  cancelSignIn(): void {
    this.#backend?.cancelSignIn();
  }

  #startSync(b: CloudBackend): void {
    this.sync.use(b.sync);
    void this.sync.syncNow();
  }

  /** AK10: the folders of the library with their size on this device. */
  async folderSizes(): Promise<FolderSize[]> {
    const out: FolderSize[] = [];
    for (const folder of this.library.sortedFolders) {
      out.push({ folder, bytes: await this.library.folderBytes(folder.id) });
    }
    return out;
  }

  /** AK10: sets «sync» per folder and starts the first sync. */
  async confirmFolders(sync: ReadonlyMap<string, boolean>): Promise<void> {
    for (const [id, on] of sync) this.library.setFolderSync(id, on);
    this.#folderChoice = false;
    const b = this.#backend;
    if (b !== null && b.signedIn) this.#startSync(b);
    this.notifyListeners();
  }

  /** AK11: removes the tokens, stops every request and timer; the library stays as it is. */
  async signOut(): Promise<void> {
    const b = this.#backend;
    this.#folderChoice = false;
    this.sync.use(new NoSync());
    if (b !== null) {
      this.#backend = null;
      b.removeListener(this.#changed);
      await b.signOut();
      b.dispose();
    }
    this.notifyListeners();
  }

  /** AK8: «Sync now». */
  async syncNow(): Promise<void> {
    const b = this.#backend;
    if (b !== null && b.signedIn && !this.#folderChoice) await b.sync.syncNow();
  }

  /** AK10: used and free space at the provider; null if unknown or not reachable. */
  async space(): Promise<CloudSpace | null> {
    try {
      // Stryker disable next-line OptionalChaining: without a backend the call throws, which ends in the catch below as well
      return (await this.#backend?.space()) ?? null;
    } catch {
      return null;
    }
  }

  /** AK9: the backups of this device, newest first. */
  async backups(): Promise<CloudBackup[]> {
    const b = this.#backend;
    if (b === null || !b.signedIn) return [];
    try {
      const time = (x: CloudBackup) => x.written?.getTime() ?? EARLIEST;
      return [...(await b.backups())].sort((x, y) => compareNum(time(y), time(x)));
    } catch {
      return [];
    }
  }

  /** AK9: takes the state of `backup` as a new change and syncs it. */
  async restore(backup: CloudBackup): Promise<boolean> {
    const ok = await this.library.restore(backup.state);
    if (ok) void this.syncNow();
    return ok;
  }

  override dispose(): void {
    this.sync.removeListener(this.#changed);
    const b = this.#backend;
    if (b !== null) {
      b.removeListener(this.#changed);
      b.dispose();
    }
    super.dispose();
  }
}
