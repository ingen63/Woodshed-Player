// Library (#16), ported from app/lib/library/library.dart (#173): files are copied into the library, metadata and
// settings live in `library.json`, through a FileStore (file system in Tauri, OPFS in the browser).
// Since #36 a track is identified by the SHA-256 of its contents (the same file is stored only once), and
// `library.json` holds the shared state with stamps and tombstones in format 2 (stamps.ts). The former
// Swift-compatible format 1 is migrated on the first start (migration.ts); device-local settings live in
// `device.json` (device-settings.ts).
// #114: playlists (named lists of track IDs in their own order) are records of the shared state too; one «only on this
// device» never leaves the device.
// #116: trimming a track's file gives it a new ID (the SHA-256 of the new file). The old record becomes a tombstone
// naming its successor (`replacedBy`), so every device shows the trimmed track instead of the old one, and a playlist
// entry made elsewhere for the old ID finds the new one.
//
// Numbers are JS numbers, as in the Flutter web app: `library.json` writes `60` where the Dart VM wrote `60.0`; both
// read the same value.
import { sha256Hex, type FileStore, type StorageInfo } from '@woodshed/platform';
import { ChangeNotifier } from './change-notifier.ts';
import { asString, asStringOrNull, clamp, compareNum, dartTrim, encodeJson, toIso8601Local } from './dart.ts';
import { DeviceSettings, type DeviceSettingsChanges } from './device-settings.ts';
import { folderSubtree, folderTreeOrder, validFolderTree } from './folder-tree.ts';
import { readMetadata } from './metadata.ts';
import { LibraryFiles, migrateLegacyLibrary } from './migration.ts';
import { NaturalKey, naturalCompare, sortedNaturally } from './natural-compare.ts';
import type { PlaybackSettings } from './playback-settings.ts';
import {
  HlcClock,
  isFiniteJson,
  isJsonObject,
  sameJson,
  SharedState,
  StampedRecord,
  type Hlc,
  type Json,
  type Records,
  type Values,
} from './stamps.ts';
import {
  Appearance,
  newUuid,
  Playlist,
  Track,
  TrackFolder,
  TrackSortOrder,
  type PlaylistSortKey,
  type RandomSource,
} from './track.ts';

/** Duration of a file in seconds, < 0 = error (the audio core). null = known only when loading (browser, where the
 *  core decodes in the worklet). */
export type DurationProbe = (path: string) => number | null | Promise<number | null>;

/** Contents of a picked or dropped file (import source); null if it is missing. */
export type SourceReader = (source: string) => Promise<Uint8Array | null>;

/** Problem the library reports to the UI (#43: data, worded by the UI in the user's language). */
export type LibraryMessage =
  /** `library.json` was unreadable and was kept under `backupName`. */
  | { readonly kind: 'corrupt'; readonly backupName: string }
  /** `library.json` was written by a newer app (`version` > formatVersion): read-only, never overwritten (#36/AK4). */
  | { readonly kind: 'tooNew'; readonly version: number }
  /** Saving `library.json` failed. */
  | { readonly kind: 'saveFailed'; readonly detail: string }
  /** The audio file of this track (title) is on another device only and not in the cloud (#37/AK5). */
  | { readonly kind: 'trackNotOnDevice'; readonly title: string }
  /** #192/AK3: the audio file of this track (title) is in the cloud, but the chosen sync has nobody signed in. */
  | { readonly kind: 'trackNeedsSignIn'; readonly title: string }
  /** `state.json` in the cloud was written by a newer app (`version`); nothing is synced (#10/AK7). */
  | { readonly kind: 'cloudTooNew'; readonly version: number }
  /** These files (names) could not be imported. */
  | { readonly kind: 'importFailed'; readonly files: readonly string[] }
  /** #116/AK9: trimming `title` failed for `problem`; the track is unchanged. */
  | { readonly kind: 'trimFailed'; readonly title: string; readonly problem: TrimProblem };

/** #116/AK9: why trimming a track failed; the UI words it in the user's language. */
export type TrimProblem =
  /** The format cannot be trimmed or the file is damaged. */
  | 'format'
  /** #120: an MP4/M4A file with several audio tracks. */
  | 'multipleTracks'
  /** #120: a fragmented MP4/M4A file. */
  | 'fragmented'
  /** Less than 1 s would remain. */
  | 'tooShort'
  /** The audio file is not on this device. */
  | 'notOnDevice'
  /** No space left to store the trimmed file. */
  | 'noSpace'
  /** Not enough memory to trim. */
  | 'memory'
  /** The library is from a newer app and read-only. */
  | 'readOnly'
  /** Anything else (a read or write error). */
  | 'failed';

/** #116: a file trimmed by the audio core (`Trimmed` of @woodshed/audio-web): its bytes and where it starts and ends
 *  in the old file (seconds), or the error code (< 0) with no bytes. */
export interface Trimmed {
  readonly code: number;
  readonly bytes: Uint8Array | null;
  readonly start: number;
  readonly end: number;
}

/** The codes of the audio core (`WpCode`) trimming may return. */
export const TrimCode = {
  ok: 0,
  invalidArgument: -1,
  unsupportedFormat: -3,
  outOfMemory: -5,
  multipleTracks: -10,
  fragmented: -11,
} as const;

/** Shortest part a trim may leave (WP_TRIM_MIN_SECONDS). */
export const TRIM_MIN_SECONDS = 1;

/** #116: cuts an audio file to `start` … `end` seconds (the audio core). */
export type AudioTrimmer = (bytes: Uint8Array, start: number, end: number) => Promise<Trimmed>;

export interface ImportResult {
  readonly imported: readonly Track[];
  /** Original file names that could not be imported. */
  readonly failed: readonly string[];
  /** Tracks whose contents were already in the library (no second file). */
  readonly duplicates: readonly Track[];
  /** #121: the imported and the already present tracks in the order of the files. */
  readonly tracks: readonly Track[];
}

export interface LibraryOptions {
  probe: DurationProbe;
  readSource: SourceReader;
  now?: () => Date;
  /** Milliseconds; 0 saves at once. */
  saveDelay?: number;
  random?: RandomSource;
}

const METRONOME_PREFIX = 'metronome.';
const PUBLIC_RECORD = new StampedRecord(new Map(), new Map());

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...b].every((x) => a.has(x));
const ignore = (p: Promise<unknown>): Promise<void> =>
  p.then(
    () => undefined,
    () => undefined,
  );
const without = <T>(m: ReadonlyMap<string, T>, drop: (k: string, v: T) => boolean): Map<string, T> =>
  new Map([...m].filter(([k, v]) => !drop(k, v)));

const secureRandom: RandomSource = {
  nextInt: (max) => (crypto.getRandomValues(new Uint32Array(1))[0] as number) % max,
};

export class Library extends ChangeNotifier {
  readonly store: FileStore;
  readonly probe: DurationProbe;
  readonly readSource: SourceReader;
  /** Milliseconds. */
  readonly saveDelay: number;
  readonly #now: () => Date;
  readonly #random: RandomSource | undefined;

  /** `store` holds `library.json`, `device.json` and the `Tracks/` folder. `readSource` reads the files being imported
   *  (path on the desktop, file picker key in the browser). */
  constructor(store: FileStore, o: LibraryOptions) {
    super();
    this.store = store;
    this.probe = o.probe;
    this.readSource = o.readSource;
    this.#now = o.now ?? (() => new Date());
    this.saveDelay = o.saveDelay ?? 400;
    this.#random = o.random;
    this.#clock = new HlcClock(this.#device.deviceId, this.#now);
  }

  static readonly indexName = 'library.json';

  /** Settings of the Flutter app before #36; read once and then kept as a backup. */
  static readonly legacyPrefsName = 'preferences.json';
  static trackName(fileName: string): string {
    return LibraryFiles.trackName(fileName);
  }

  /** Name of the cover picture of track `id` in the store. */
  static artworkNameFor(id: string): string {
    return LibraryFiles.artworkName(id);
  }

  #tracks: Track[] = [];
  #folders: TrackFolder[] = [];
  /** #114: playlists shown on this device (the alive ones). */
  #playlists: Playlist[] = [];
  #sortOrder: TrackSortOrder = 'dateAdded';
  #appearance: Appearance = Appearance.standard;
  #metronome: Record<string, Json> | null = null;
  #importing = false;
  #droppedMissing = 0;

  /** Persisted shared state with stamps; the lists above are its live view. `save` stamps the differences. */
  #state: SharedState = SharedState.empty;
  #device = new DeviceSettings({ deviceId: '0000000000000000' });
  #clock: HlcClock;
  #readOnly = false;
  #newerVersion = 0;

  /** Tracks whose audio file is not on this device (synced from another one, #37). */
  readonly #absent = new Set<string>();

  /** #116: tracks trimmed since the last commit: old ID → new ID. */
  readonly #replacements = new Map<string, string>();

  /** #116: field of a trimmed track's tombstone naming the ID of the trimmed track. */
  static readonly replacedByField = 'replacedBy';

  /** #116/AK8: the record was replaced by a trimmed track. It stays hidden even when a change made elsewhere at the
   *  same time revives it (no second track; the next save deletes it again); importing the old file anew stamps its
   *  file name later than the replacement and brings it back. */
  static replaced(r: StampedRecord): boolean {
    const by = r.stamps.get(Library.replacedByField);
    const file = r.stamps.get('fileName');
    return (
      typeof r.values.get(Library.replacedByField) === 'string' &&
      by !== undefined &&
      (file === undefined || !file.gt(by))
    );
  }

  /** #116: the track `id` stands for now: the trimmed one if it was replaced, possibly more than once. */
  current(id: string): string {
    let at = id;
    for (let i = 0; i < 16; i++) {
      const r = this.#state.tracks.get(at);
      if (r === undefined || !Library.replaced(r)) break;
      at = asString(r.values.get(Library.replacedByField));
    }
    return at;
  }

  /** Called after the library saved a change made on this device (not after `mergeRemote`); the sync engine
   *  schedules a sync (#37). */
  onLocalChange: (() => void) | null = null;

  /** Problem for the UI (#43: as data, the UI words it); the UI clears it after showing it. */
  lastError: LibraryMessage | null = null;
  #pendingSave: ReturnType<typeof setTimeout> | null = null;
  #storage: StorageInfo | null = null;
  #persistAsked = false;

  get tracks(): readonly Track[] {
    return Object.freeze([...this.#tracks]);
  }
  get folders(): readonly TrackFolder[] {
    return Object.freeze([...this.#folders]);
  }
  get playlists(): readonly Playlist[] {
    return Object.freeze([...this.#playlists]);
  }
  get isImporting(): boolean {
    return this.#importing;
  }

  /** Entries removed at the last load whose file was missing. */
  get droppedMissing(): number {
    return this.#droppedMissing;
  }

  /** `state` computed for this `#state`; cleared whenever the held records change. */
  #shared: [SharedState, SharedState] | null = null;

  /** Shared state as last saved (with stamps and tombstones), for the sync engine (#37). Tracks, folders and
   *  playlists held back (`heldNames`, #107) are left out: they stay on this device until the user decides.
   *  #114/AK10: playlists «only on this device» are left out too; they never leave this device. */
  get state(): SharedState {
    const d = this.#device;
    const s = this.#state;
    const anyPrivate = [...s.playlists.values()].some(Library.#isPrivate);
    // Stryker disable next-line ConditionalExpression: the copy below has the same contents (a shortcut)
    if (d.heldTracks.size === 0 && d.heldFolders.size === 0 && d.heldPlaylists.size === 0 && !anyPrivate) return s;
    const cached = this.#shared;
    if (cached !== null && cached[0] === s) return cached[1];
    const shared = s.copyWith({
      tracks: without(s.tracks, (k) => d.heldTracks.has(k)),
      folders: without(s.folders, (k) => d.heldFolders.has(k)),
      playlists: without(s.playlists, (k, v) => d.heldPlaylists.has(k) || Library.#isPrivate(v)),
    });
    this.#shared = [s, shared];
    return shared;
  }

  /** #114/AK10: a deleted playlist without its name and tracks; one only on this device stays so. */
  static #bareTombstone(r: StampedRecord, stamp: Hlc): StampedRecord {
    return Library.#isPrivate(r)
      ? new StampedRecord(new Map([['shared', false]]), new Map([['shared', r.stamps.get('shared') as Hlc]]), stamp)
      : new StampedRecord(new Map(), new Map(), stamp);
  }

  /** #114/AK10: the playlist is «only on this device». Its record is never synced, so no other device knows its ID
   *  (`setPlaylistShared` gives it a new one) and the purge horizon of others never applies to it. */
  static #isPrivate(this: void, r: StampedRecord): boolean {
    return r.values.get('shared') === false;
  }

  /** Removes old tombstones of `s` (#98). #137: a playlist only on this device never left it, so its tombstone goes
   *  without moving the purge horizon; that horizon reaches the other devices with `state` and would differ from
   *  theirs (as in `mergeRemote`, where such playlists stay out of the merge). */
  #purgeKeepingPrivate(s: SharedState): SharedState {
    const now = this.#now();
    const shared = s.copyWith({ playlists: without(s.playlists, (_, v) => Library.#isPrivate(v)) }).purge(now);
    // Stryker disable next-line ArrowFunction: purging all playlists here changes nothing, `shared` (purged alike) comes first below
    const priv = new SharedState({ playlists: without(s.playlists, (_, v) => !Library.#isPrivate(v)) }).purge(now);
    // in the order of `s`, so saving again writes the same file
    const playlists = new Map<string, StampedRecord>();
    for (const k of s.playlists.keys()) {
      const r = shared.playlists.get(k) ?? priv.playlists.get(k);
      if (r !== undefined) playlists.set(k, r);
    }
    return shared.copyWith({ playlists });
  }

  /** #107: names of the own tracks and folders (#114: and playlists) held back from the sync, folders first, then
   *  playlists, then tracks, each sorted; empty if there is nothing to decide. */
  get heldNames(): string[] {
    const d = this.#device;
    return [
      ...this.#folders
        .filter((f) => d.heldFolders.has(f.id))
        .map((f) => f.name)
        .sort(naturalCompare),
      ...this.#playlists
        .filter((p) => d.heldPlaylists.has(p.id))
        .map((p) => p.name)
        .sort(naturalCompare),
      ...this.#tracks
        .filter((t) => d.heldTracks.has(t.id))
        .map((t) => t.title)
        .sort(naturalCompare),
    ];
  }

  /** Device-local settings (#36/AK5). */
  get device(): DeviceSettings {
    return this.#device;
  }

  /** The file is from a newer app: nothing is written (#36/AK4). */
  get readOnly(): boolean {
    return this.#readOnly;
  }

  /** Used storage (in the browser also available space and persistence); null until measured. */
  get storage(): StorageInfo | null {
    return this.#storage;
  }

  get sortOrder(): TrackSortOrder {
    return this.#sortOrder;
  }
  set sortOrder(o: TrackSortOrder) {
    if (o === this.#sortOrder) return;
    this.#sortOrder = o;
    void this.save();
    this.notifyListeners();
  }

  /** Light, dark or system appearance (#31), a shared setting next to the sort order. */
  get appearance(): Appearance {
    return this.#appearance;
  }
  set appearance(a: Appearance) {
    if (a === this.#appearance) return;
    this.#appearance = a;
    void this.save();
    this.notifyListeners();
  }

  /** Metronome and ramp presets (shared, #36/AK5) as MetronomeSettings JSON; null until first set. */
  get metronomePreset(): Readonly<Record<string, Json>> | null {
    return this.#metronome === null ? null : Object.freeze({ ...this.#metronome });
  }
  set metronomePreset(m: Readonly<Record<string, Json>> | null) {
    if (m === null || sameJson(m, this.#metronome)) return;
    this.#metronome = { ...m };
    this.#scheduleSave();
  }

  // ---- Loading and saving ----

  async load(): Promise<void> {
    this.#device = await DeviceSettings.load(this.store, this.#random);
    this.#clock = new HlcClock(this.#device.deviceId, this.#now);
    this.#droppedMissing = 0;
    this.#readOnly = false;
    this.#absent.clear();
    const raw = await this.store.read(Library.indexName);
    if (raw === null) {
      await this.#setHeld([], [], []);
      await this.#readLegacyPrefs();
      this.notifyListeners();
      return this.#afterLoad();
    }
    let json: unknown = null;
    try {
      json = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw));
    } catch {
      // unreadable: json stays null
    }
    // an unreadable file counts as format 1 and fails in the migration
    const version = isJsonObject(json) ? json['formatVersion'] : 1;
    if (Number.isInteger(version) && (version as number) > SharedState.formatVersion) {
      // #36/AK4: never overwrite a newer format.
      this.#readOnly = true;
      this.#newerVersion = version as number;
      this.lastError = { kind: 'tooNew', version: version as number };
      this.notifyListeners();
      return this.#afterLoad();
    }
    try {
      // An unreadable file fails the migration, a number beyond a double fails in `fromJson` or the migration as well.
      // Stryker disable next-line ConditionalExpression,StringLiteral: see above; the message is never shown
      if (json === null || !isFiniteJson(json)) throw new SyntaxError('unreadable');
      if (version === SharedState.formatVersion) {
        // the format version comes from an object only
        this.#state = SharedState.fromJson(json as { readonly [key: string]: Json });
        this.#clock.observe(this.#state.latest);
        this.#clock.observe(this.#state.purged);
        // #104: a `device.json` from before the flag; foreign stamps show that this device has synced
        if (!this.#device.synced && this.#state.stampedByOthers(this.#device.deviceId)) await this.markSynced();
        this.#state = this.#purgeKeepingPrivate(this.#state);
        this.#materialize();
      } else {
        await this.#migrate(raw);
      }
    } catch {
      // Unreadable: keep the file instead of overwriting it with the next save.
      const stamp = toIso8601Local(this.#now()).replaceAll(':', '-');
      const backupName = `${Library.indexName}.defekt-${stamp}`;
      try {
        await this.store.rename(Library.indexName, backupName);
      } catch {
        // the next save overwrites it
      }
      this.lastError = { kind: 'corrupt', backupName };
      this.#state = SharedState.empty;
      await this.#setHeld([], [], []);
      this.#tracks = [];
      this.#folders = [];
      this.#playlists = [];
      this.notifyListeners();
      return this.#afterLoad();
    }
    const present: Track[] = [];
    for (const t of this.#tracks) {
      if (await this.store.exists(Library.trackName(t.fileName))) {
        present.push(t);
      } else if (
        this.#device.evicted.has(t.id) ||
        // Stryker disable next-line OptionalChaining: every track comes from a record with a stamped file name
        this.#state.tracks.get(t.id)?.stamps.get('fileName')?.device !== this.#device.deviceId
      ) {
        // Imported on another device (#37) or removed from the cache (#39/AK3): stays visible without a file here.
        present.push(t);
        this.#absent.add(t.id);
      }
    }
    // A file imported here and now missing drops out as before; its record goes too (no tombstone).
    const kept = new Set(present.map((t) => t.id));
    const gone = new Set(this.#tracks.map((t) => t.id).filter((id) => !kept.has(id)));
    this.#droppedMissing += gone.size;
    this.#tracks = present;
    this.#state = this.#state.copyWith({ tracks: without(this.#state.tracks, (k) => gone.has(k)) });
    // #107/AK5: the held records survive a restart, as far as they are still there and alive
    const aliveIn = (records: Records, ids: ReadonlySet<string>) =>
      [...ids].filter((id) => records.get(id)?.alive ?? false);
    await this.#setHeld(
      aliveIn(this.#state.tracks, this.#device.heldTracks),
      aliveIn(this.#state.folders, this.#device.heldFolders),
      aliveIn(this.#state.playlists, this.#device.heldPlaylists),
    );
    this.notifyListeners();
    return this.#afterLoad();
  }

  /** Format 1 → 2 (#36/AK3): IDs and files renamed, everything stamped now, written at once. */
  async #migrate(raw: Uint8Array): Promise<void> {
    const legacy = await migrateLegacyLibrary(this.store, raw);
    this.#folders = legacy.folders;
    // #10 (found with the golden files): `[Track]` of the Swift app has no folders, but its entries may still name
    // one. Such a track showed in no folder until the next start; now it shows without one, like a track whose folder
    // was deleted on another device.
    const folderIds = new Set(this.#folders.map((f) => f.id));
    this.#tracks = legacy.tracks.map((t) =>
      // Stryker disable next-line ConditionalExpression: a track without a folder stays without one either way
      t.folderId === null || folderIds.has(t.folderId) ? t : t.copyWith({ folderId: null }),
    );
    this.#droppedMissing = legacy.missing;
    await this.#readLegacyPrefs();
    this.#state = SharedState.empty;
    await this.#write();
  }

  /** Builds the live lists from the alive records. A track in a deleted folder shows without folder. */
  #materialize(): void {
    const s = this.#state;
    // #146/AK8: missing parents and cycles from moves on two devices end in a valid tree
    this.#folders = validFolderTree(
      [...s.folders].filter(([, r]) => r.alive).map(([k, r]) => TrackFolder.fromShared(k, r.values)),
      // Stryker disable next-line OptionalChaining: asked for the folders given only
      (id) => s.folders.get(id)?.stamps.get(TrackFolder.parentField),
    );
    const folderIds = new Set(this.#folders.map((f) => f.id));
    this.#tracks = [...s.tracks]
      .filter(([, r]) => r.alive && !Library.replaced(r))
      .map(([k, r]) => {
        const t = Track.fromShared(k, r.values);
        // Stryker disable next-line ConditionalExpression: a track without a folder stays without one either way
        return t.folderId !== null && !folderIds.has(t.folderId) ? t.copyWith({ folderId: null }) : t;
      });
    this.#playlists = [...s.playlists].filter(([, r]) => r.alive).map(([k, r]) => Playlist.fromShared(k, r.values));
    const v = s.settings.values;
    this.#sortOrder = TrackSortOrder.parse(asStringOrNull(v.get('sortOrder')));
    this.#appearance = Appearance.parse(v.get('appearance'));
    const m: Record<string, Json> = {};
    for (const [k, x] of v) if (k.startsWith(METRONOME_PREFIX)) m[k.substring(METRONOME_PREFIX.length)] = x;
    this.#metronome = Object.keys(m).length === 0 ? null : m;
  }

  /** Shared settings (#36/AK5), each stamped on its own. */
  #settingsValues(): Map<string, Json> {
    const v = new Map<string, Json>([
      ['sortOrder', this.#sortOrder],
      ['appearance', this.#appearance],
    ]);
    if (this.#metronome !== null)
      for (const [k, x] of Object.entries(this.#metronome)) v.set(`${METRONOME_PREFIX}${k}`, x);
    return v;
  }

  /** Stamps everything that changed since the last save; removed tracks and folders become tombstones. */
  #commit(): void {
    const stamp = this.#clock.tick();
    const records = (old: Records, live: Map<string, Values>, bare = false): Map<string, StampedRecord> => {
      const out = new Map<string, StampedRecord>();
      for (const [k, r] of old) {
        if (!live.has(k)) out.set(k, !r.alive ? r : bare ? Library.#bareTombstone(r, stamp) : r.delete(stamp));
      }
      for (const [k, v] of live) out.set(k, old.get(k)?.update(v, stamp) ?? StampedRecord.create(v, stamp));
      return out;
    };
    const s = this.#state;
    const tracks = records(s.tracks, new Map(this.#tracks.map((t) => [t.id, t.toShared()])));
    // #116: a trimmed track's old record names its successor in the same stamp as its deletion
    for (const [old, next] of this.#replacements) {
      const r = s.tracks.get(old);
      // `trimTrack` saves at once: the old record was saved, is alive and is deleted by this commit.
      // Stryker disable next-line ConditionalExpression,LogicalOperator: see above
      if (r !== undefined && r.alive && !(tracks.get(old) as StampedRecord).alive) {
        tracks.set(old, r.update(new Map([...r.values, [Library.replacedByField, next]]), stamp).delete(stamp));
      }
    }
    this.#replacements.clear();
    this.#state = new SharedState({
      tracks,
      // #146: a folder back on the top level clears its stamped parent; one that never had a parent is written as
      // before
      folders: records(
        s.folders,
        new Map(
          this.#folders.map((f) => {
            const v = f.toShared();
            if (f.parentId === null && (s.folders.get(f.id)?.values.has(TrackFolder.parentField) ?? false)) {
              v.set(TrackFolder.parentField, null);
            }
            return [f.id, v];
          }),
        ),
      ),
      // #114/AK10: a deleted playlist goes out without its name and tracks: a playlist made «only on this device»
      // before it was ever synced leaves nothing of itself behind
      playlists: records(s.playlists, new Map(this.#playlists.map((p) => [p.id, p.toShared()])), true),
      settings: s.settings.update(this.#chosenSettings(), stamp),
      purged: s.purged,
    });
  }

  /** #10 (found by the random sync tests): shared settings without a stamp that are still at their default (sort
   *  order «date added», appearance `Appearance.standard`) were never chosen on this device and are not stamped.
   *  Before, the first save of a new device stamped its defaults as the newest change, and its first sync reset the
   *  sort order and appearance chosen on all other devices. */
  #chosenSettings(): Map<string, Json> {
    const stamped = this.#state.settings.stamps;
    return new Map([...this.#settingsValues()].filter(([k, v]) => stamped.has(k) || !Library.#isDefault(k, v)));
  }

  static readonly #defaults: ReadonlyMap<string, Json> = new Map([
    ['sortOrder', 'dateAdded'],
    ['appearance', Appearance.standard],
  ]);

  static #isDefault(key: string, value: Json): boolean {
    return Library.#defaults.get(key) === value;
  }

  async #afterLoad(): Promise<void> {
    if (this.#tracks.length > 0) await this.#askPersistence();
    await this.refreshStorage();
  }

  /** Requests persistent storage once there is something to keep (only has an effect in the browser). */
  async #askPersistence(): Promise<void> {
    if (this.#persistAsked) return;
    this.#persistAsked = true;
    try {
      await this.store.requestPersistence();
    } catch {
      // nothing to do
    }
  }

  /** Measures used storage again (after load, import and delete). */
  async refreshStorage(): Promise<void> {
    try {
      this.#storage = await this.store.storageInfo();
      this.notifyListeners();
    } catch {
      // stays as it was
    }
  }

  /** Writes `library.json` atomically, in call order. Never when the file is from a newer app (#36/AK4). */
  save(): Promise<void> {
    this.#cancelPendingSave();
    if (this.#readOnly) return Promise.resolve();
    const before = this.#state.latest;
    const done = this.#write().catch((e: unknown) => {
      this.lastError = { kind: 'saveFailed', detail: String(e) };
      this.notifyListeners();
    });
    const after = this.#state.latest;
    // Stryker disable next-line ConditionalExpression: stamps only grow, so `after` is null only when `before` is
    if (!(after === null ? before === null : after.equals(before))) this.onLocalChange?.();
    return done;
  }

  #cancelPendingSave(): void {
    // Stryker disable next-line ConditionalExpression: clearTimeout(null) does nothing
    if (this.#pendingSave !== null) clearTimeout(this.#pendingSave);
    this.#pendingSave = null;
  }

  // ---- Sync (#37) ----

  /** Merges the shared state of another device or the cloud into the library and saves the result. Local changes not
   *  yet saved are stamped first, so nothing is lost. Tracks deleted elsewhere lose their local files; tracks new here
   *  are marked as without a file until it arrives (`addAudio`). */
  async mergeRemote(remote: SharedState): Promise<void> {
    if (this.#readOnly) return;
    this.#cancelPendingSave();
    this.#commit();
    this.#clock.observe(remote.latest);
    this.#clock.observe(remote.purged);
    // #114/AK10: playlists only on this device stay out of the merge, as out of `state`
    const priv = without(this.#state.playlists, (_, v) => !Library.#isPrivate(v));
    this.#state = this.#state.copyWith({ playlists: without(this.#state.playlists, (k) => priv.has(k)) });
    if (!this.#device.synced) {
      // #104: the purge horizon applies only between devices that have synced before
      this.#state = this.#state.beforeFirstSync(remote, this.#clock.tick());
    }
    const before = new Map(this.#tracks.map((t) => [t.id, t]));
    // #107: own records the horizon of `remote` would kill are held back as they are until the user keeps or removes
    // them; everything else is merged
    const lost = this.#state.lostTo(remote);
    const mine = this.#state;
    const merged = this.#state.merge(remote).purge(this.#now());
    const back = (m: Records, ids: Set<string>, mineOf: Records) =>
      new Map([...m, ...[...ids].map((id): [string, StampedRecord] => [id, mineOf.get(id) as StampedRecord])]);
    this.#state = merged.copyWith({
      tracks: back(merged.tracks, lost.tracks, mine.tracks),
      folders: back(merged.folders, lost.folders, mine.folders),
      playlists: new Map([...back(merged.playlists, lost.playlists, mine.playlists), ...priv]),
    });
    await this.#setHeld(lost.tracks, lost.folders, lost.playlists);
    this.#materialize();
    const alive = new Set(this.#tracks.map((t) => t.id));
    for (const t of before.values()) {
      if (!alive.has(t.id)) await this.#deleteFiles(t);
    }
    for (const id of [...this.#absent]) if (!alive.has(id)) this.#absent.delete(id);
    for (const t of this.#tracks) {
      if (!before.has(t.id) || this.#absent.has(t.id)) {
        if (await this.store.exists(Library.trackName(t.fileName))) {
          this.#absent.delete(t.id);
        } else {
          this.#absent.add(t.id);
        }
      }
    }
    try {
      await this.#write();
      await this.markSynced();
    } catch (e) {
      this.lastError = { kind: 'saveFailed', detail: String(e) };
    }
    this.notifyListeners();
  }

  async #deleteFiles(t: Track): Promise<void> {
    await ignore(this.store.delete(Library.trackName(t.fileName)));
    await ignore(this.store.delete(Library.artworkNameFor(t.id)));
  }

  /** #107 «Keep»: the held tracks, folders and playlists are stamped anew, so the purge horizon no longer applies to
   *  them, and go to the other devices with the next sync. */
  async keepHeld(): Promise<void> {
    if (this.#readOnly || !this.#anyHeld) return;
    // changes not yet saved are stamped by #write afterwards, with a higher stamp
    const [tracks, folders, playlists] = this.#aliveHeld();
    this.#state = this.#state.restamp(tracks, folders, this.#clock.tick(), playlists);
    await this.#setHeld([], [], []);
    try {
      await this.#write();
    } catch (e) {
      this.lastError = { kind: 'saveFailed', detail: String(e) };
    }
    this.onLocalChange?.();
    this.notifyListeners();
  }

  /** #107 «Remove»: the held tracks (with their audio files), folders and playlists are removed from this device, as
   *  the merge would have done; tracks in a removed folder or playlist stay. */
  async removeHeld(): Promise<void> {
    if (this.#readOnly || !this.#anyHeld) return;
    this.#commit();
    const [tracks, folders, playlists] = this.#aliveHeld();
    for (const t of this.#tracks.filter((t) => tracks.has(t.id))) await this.#deleteFiles(t);
    // gone without a tombstone, as after the merge and purge: no other device knows them
    this.#state = this.#state.copyWith({
      tracks: without(this.#state.tracks, (k) => tracks.has(k)),
      folders: without(this.#state.folders, (k) => folders.has(k)),
      playlists: without(this.#state.playlists, (k) => playlists.has(k)),
    });
    this.#materialize();
    for (const id of tracks) this.#absent.delete(id);
    await this.#setHeld([], [], []);
    this.#forgetOnDevice(tracks);
    try {
      await this.#write();
    } catch (e) {
      this.lastError = { kind: 'saveFailed', detail: String(e) };
    }
    this.notifyListeners();
    await this.refreshStorage();
  }

  /** The held tracks and folders still alive: one deleted here meanwhile stays deleted (a tombstone like any other)
   *  and is neither revived by «Keep» nor removed without its tombstone by «Remove». */
  #aliveHeld(): [Set<string>, Set<string>, Set<string>] {
    const d = this.#device;
    const s = this.#state;
    const alive = (ids: ReadonlySet<string>, records: Records) =>
      // Stryker disable next-line OptionalChaining,BooleanLiteral: held IDs always have a record (kept back by mergeRemote, checked by load)
      new Set([...ids].filter((id) => records.get(id)?.alive ?? false));
    return [alive(d.heldTracks, s.tracks), alive(d.heldFolders, s.folders), alive(d.heldPlaylists, s.playlists)];
  }

  get #anyHeld(): boolean {
    const d = this.#device;
    return d.heldTracks.size > 0 || d.heldFolders.size > 0 || d.heldPlaylists.size > 0;
  }

  /** Remembers the held records in `device.json`, so the question survives a restart (#107/AK5). */
  #setHeld(tracks: Iterable<string>, folders: Iterable<string>, playlists: Iterable<string>): Promise<void> {
    const t = new Set(tracks);
    const f = new Set(folders);
    const p = new Set(playlists);
    const d = this.#device;
    if (sameSet(t, d.heldTracks) && sameSet(f, d.heldFolders) && sameSet(p, d.heldPlaylists)) return Promise.resolve();
    this.#shared = null;
    return this.#updateDevice(d.copyWith({ heldTracks: t, heldFolders: f, heldPlaylists: p }));
  }

  /** This device has shared its state (#104): from now on the purge horizon applies to its records. Called after a
   *  merge is saved and by the sync engine after it wrote `state.json`. */
  async markSynced(): Promise<void> {
    if (this.#device.synced) return;
    this.#device = this.#device.copyWith({ synced: true });
    try {
      await this.#device.save(this.store);
    } catch {
      // only this run knows it; after a restart foreign stamps in the state show it (`load`)
    }
  }

  /** Remembers the library ID of the storage this device syncs with (#53, `format.json`). */
  setLibraryId(id: string): Promise<void> {
    return this.#updateDevice(this.#device.copyWith({ libraryId: id }));
  }

  /** Shows `m` to the user, e.g. a problem of the sync (#10/AK7). */
  report(m: LibraryMessage): void {
    this.lastError = m;
    this.notifyListeners();
  }

  /** The audio file of track `id` is on this device. */
  hasFile(id: string): boolean {
    return !this.#absent.has(id);
  }

  /** Name of the audio file in the cloud: `audio/<hash>.<ext>` (plan, cloud layout). */
  static cloudAudioName(t: Track): string {
    const dot = t.fileName.lastIndexOf('.');
    return `audio/${t.id}${dot > 0 ? t.fileName.substring(dot) : ''}`;
  }

  /** The audio file of `t` may go to the cloud: not «don't upload» and its folder is synced (#37/AK5). */
  uploadable(t: Track): boolean {
    if (t.noUpload || this.#device.heldTracks.has(t.id)) return false;
    // no folder has the ID null
    const f = t.folderId;
    return this.#folders.find((x) => x.id === f)?.sync ?? true;
  }

  /** Contents of the audio file of `t`; null if it is not on this device. */
  readAudio(t: Track): Promise<Uint8Array | null> {
    return this.store.read(Library.trackName(t.fileName));
  }

  /** Stores the audio file of track `id` that came from the cloud. Returns false if `bytes` do not match the track's
   *  hash (damaged download). */
  async addAudio(id: string, bytes: Uint8Array): Promise<boolean> {
    const t = this.track(id);
    if (t === null) return false;
    if ((await sha256Hex(bytes)) !== id) return false;
    await this.store.write(Library.trackName(t.fileName), bytes);
    if (this.#device.evicted.has(id)) {
      await this.#updateDevice(
        this.#device.copyWith({ evicted: new Set([...this.#device.evicted].filter((x) => x !== id)) }),
      );
    }
    if (t.hasArtwork) {
      const art = readMetadata(bytes).artwork;
      // The bytes match the hash, so this is the cover found at the import, where a missing or empty one gave no artwork.
      // Stryker disable next-line ConditionalExpression,LogicalOperator,EqualityOperator: see above
      if (art !== null && art.length > 0) await ignore(this.store.write(Library.artworkNameFor(id), art));
    }
    this.#absent.delete(id);
    this.notifyListeners();
    await this.refreshStorage();
    return true;
  }

  // ---- Audio cache of this device (#39/AK3) ----

  /** Track loaded in the player (set by the app); `trimCache` never removes its file. */
  inUse: string | null = null;

  /** Bytes of audio files this device keeps; above it `trimCache` removes the oldest. */
  get cacheLimit(): number {
    return this.#device.cacheLimit;
  }

  /** Sets the limit (device-local, never synced); values below 1 are ignored. */
  async setCacheLimit(bytes: number): Promise<void> {
    if (bytes < 1 || bytes === this.#device.cacheLimit) return;
    await this.#updateAndNotify({ cacheLimit: bytes });
  }

  async #updateAndNotify(c: DeviceSettingsChanges): Promise<void> {
    const saving = this.#updateDevice(this.#device.copyWith(c));
    this.notifyListeners();
    await saving;
  }

  /** The hint «Add to Home Screen» was closed on this device (#110, device-local, never synced). */
  get installHintClosed(): boolean {
    return this.#device.installHintClosed;
  }

  /** Remembers that the hint was closed; a failed write keeps it closed for this run only (#110/AK4). */
  async closeInstallHint(): Promise<void> {
    if (this.#device.installHintClosed) return;
    await this.#updateAndNotify({ installHintClosed: true });
  }

  /** #115/AK7: the area last chosen on this device (its name); null until one is chosen. */
  get area(): string | null {
    return this.#device.area;
  }

  /** Remembers the area chosen on this device; a failed write keeps it for this run only. */
  async setArea(name: string): Promise<void> {
    if (this.#device.area === name) return;
    await this.#updateDevice(this.#device.copyWith({ area: name }));
  }

  /** #113/AK1: name of the recording source last chosen on this device; null until one is chosen. */
  get recordingSource(): string | null {
    return this.#device.recordingSource;
  }

  /** Remembers the recording source chosen on this device (device-local, never synced). */
  async setRecordingSource(name: string): Promise<void> {
    if (this.#device.recordingSource === name) return;
    await this.#updateDevice(this.#device.copyWith({ recordingSource: name }));
  }

  /** #147/AK9: threshold (dBFS) of the armed practice recording chosen on this device; null: not chosen. */
  get armThresholdDb(): number | null {
    return this.#device.armThresholdDb;
  }
  /** #147/AK9: pause (seconds) of the armed practice recording chosen on this device; null: not chosen. */
  get armSilenceSeconds(): number | null {
    return this.#device.armSilenceSeconds;
  }

  /** #147/AK9: remembers the settings of the armed practice recording on this device (device-local, never synced); a
   *  failed write keeps them for this run only. A missing or null value keeps the one there is. */
  setArmSettings(o: { thresholdDb?: number | null; silenceSeconds?: number | null }): Promise<void> {
    // null keeps the value there is
    const next = this.#device.copyWith({
      armThresholdDb: o.thresholdDb ?? null,
      armSilenceSeconds: o.silenceSeconds ?? null,
    });
    if (
      next.armThresholdDb === this.#device.armThresholdDb &&
      next.armSilenceSeconds === this.#device.armSilenceSeconds
    ) {
      return Promise.resolve();
    }
    return this.#updateDevice(next);
  }

  /** #156/AK1: «Armed» stays on after a take on this device; off by default. */
  get armKeepsOn(): boolean {
    return this.#device.armKeepsOn;
  }

  /** #156/AK1: remembers on this device whether «Armed» stays on after a take (device-local, never synced); a failed
   *  write keeps it for this run only. */
  setArmKeepsOn(keep: boolean): Promise<void> {
    if (this.#device.armKeepsOn === keep) return Promise.resolve();
    return this.#updateDevice(this.#device.copyWith({ armKeepsOn: keep }));
  }

  /** #123: the section «Library» (all tracks) is open in the library list on this device; closed by default. */
  get libraryOpen(): boolean {
    return this.#device.libraryOpen;
  }

  /** #123/AK2, AK3: opens or closes the section «Library»; kept per device (a failed write keeps it for this run
   *  only). */
  async setLibraryOpen(open: boolean): Promise<void> {
    if (this.#device.libraryOpen === open) return;
    await this.#updateAndNotify({ libraryOpen: open });
  }

  /** #146/AK2: the folder is closed in the library list on this device; folders are open by default. */
  folderClosed(id: string): boolean {
    return this.#device.closedFolders.has(id);
  }

  /** #146/AK2: opens or closes a folder in the list; kept per device (a failed write keeps it for this run only). */
  async setFolderClosed(id: string, closed: boolean): Promise<void> {
    if (this.folderClosed(id) === closed) return;
    const ids = new Set(this.#device.closedFolders);
    if (closed) ids.add(id);
    else ids.delete(id);
    await this.#updateAndNotify({ closedFolders: ids });
  }

  /** #129/AK3: width of the library sidebar chosen on this device; null: the default width. */
  get sidebarWidth(): number | null {
    return this.#device.sidebarWidth;
  }

  /** #129/AK3, AK4: remembers the width of the library sidebar on this device (null: back to the default); a failed
   *  write keeps it for this run only. */
  async setSidebarWidth(width: number | null): Promise<void> {
    if (this.#device.sidebarWidth === width) return;
    await this.#updateAndNotify({ sidebarWidth: width });
  }

  /** #54/AK7: the storage chosen for the sync on this device (`google`); null: none. */
  async setSyncProvider(name: string | null): Promise<void> {
    if (this.#device.syncProvider === name) return;
    await this.#updateDevice(this.#device.copyWith({ syncProvider: name }));
  }

  /** #54/AK10: bytes of the audio files of folder `id` on this device. */
  async folderBytes(id: string): Promise<number> {
    let sum = 0;
    for (const t of this.#tracks) {
      if (t.folderId !== id || !this.hasFile(t.id)) continue;
      try {
        sum += (await this.store.size(Library.trackName(t.fileName))) ?? 0;
      } catch {
        // counts as 0
      }
    }
    return sum;
  }

  /** #54/AK9: takes the shared state of a backup back. Every track, folder, playlist and setting that differs from it
   *  gets the value of the backup with a new stamp, so the next sync carries it to the other devices; what was not in
   *  the backup is deleted. Held records (#107) and playlists only on this device (#114/AK10) are not in a backup and
   *  stay. A track that comes back without its file here is loaded from the cloud; files of tracks that go are
   *  removed. */
  async restore(backup: SharedState): Promise<boolean> {
    if (this.#readOnly) return false;
    // Stryker disable next-line CallExpression: `save` below cancels it as well
    this.#cancelPendingSave();
    this.#commit();
    const d = this.#device;
    const current = this.#state;
    const before = new Map(this.#tracks.map((t) => [t.id, t]));
    const keepTracks = this.#tracks.filter((t) => d.heldTracks.has(t.id));
    const keepFolders = this.#folders.filter((f) => d.heldFolders.has(f.id));
    const keepPlaylists = this.#playlists.filter(
      (p) => d.heldPlaylists.has(p.id) || Library.#isPrivate(current.playlists.get(p.id) ?? PUBLIC_RECORD),
    );
    this.#state = backup;
    this.#materialize();
    this.#state = current;
    const withKept = <T extends { id: string }>(live: T[], kept: T[]): T[] => {
      const ids = new Set(live.map((x) => x.id));
      return [...live, ...kept.filter((x) => !ids.has(x.id))];
    };
    this.#tracks = withKept(this.#tracks, keepTracks);
    this.#folders = withKept(this.#folders, keepFolders);
    this.#playlists = withKept(this.#playlists, keepPlaylists);
    await this.save();
    const alive = new Set(this.#tracks.map((t) => t.id));
    for (const t of before.values()) {
      if (!alive.has(t.id)) await this.#deleteFiles(t);
    }
    for (const id of [...this.#absent]) if (!alive.has(id)) this.#absent.delete(id);
    for (const t of this.#tracks) {
      if (!before.has(t.id) && !(await this.store.exists(Library.trackName(t.fileName)))) this.#absent.add(t.id);
    }
    this.notifyListeners();
    return true;
  }

  /** The file of track `id` is never removed to keep the limit («Keep offline»). */
  keptOffline(id: string): boolean {
    return this.#device.keepOffline.has(id);
  }

  /** Switches «Keep offline» for these tracks (device-local). */
  async setKeepOffline(ids: ReadonlySet<string>, on: boolean): Promise<void> {
    const next = new Set(this.#device.keepOffline);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    if (sameSet(next, this.#device.keepOffline)) return;
    await this.#updateAndNotify({ keepOffline: next });
  }

  /** Track `id` was played on this device now: it is the last one `trimCache` removes. */
  markUsed(id: string): Promise<void> {
    return this.#updateDevice(
      this.#device.copyWith({ lastUsed: new Map([...this.#device.lastUsed, [id, this.#now().getTime()]]) }),
    );
  }

  /** Sum of the audio files on this device (bytes). */
  async cacheSize(): Promise<number> {
    let total = 0;
    for (const t of this.#tracks) {
      // Stryker disable next-line ConditionalExpression: a track without its file here has no file to measure (null counts as 0)
      if (this.hasFile(t.id)) total += (await this.store.size(Library.trackName(t.fileName))) ?? 0;
    }
    return total;
  }

  /** Keeps the audio files on this device at or below `cacheLimit`: removes the files of the tracks used longest ago
   *  (last played here, else added) until the rest fits. Only files that are in the cloud (`inCloud`) are removed;
   *  never a track kept offline, the loaded track (`inUse`) or one in `keep`. The track stays in the library and is
   *  loaded again when played. Returns the IDs whose file was removed. */
  async trimCache(o: { inCloud: (id: string) => boolean; keep?: ReadonlySet<string> }): Promise<string[]> {
    const keep = o.keep ?? new Set<string>();
    const sizes = new Map<Track, number>();
    for (const t of this.#tracks) {
      if (this.hasFile(t.id)) sizes.set(t, (await this.store.size(Library.trackName(t.fileName))) ?? 0);
    }
    // at or below the limit the loop below stops at once
    let total = [...sizes.values()].reduce((a, b) => a + b, 0);
    const age = (t: Track) => this.#device.lastUsed.get(t.id) ?? Math.floor(t.dateAdded / 1000);
    const candidates = [...sizes.keys()]
      .filter((t) => o.inCloud(t.id) && !this.keptOffline(t.id) && t.id !== this.inUse && !keep.has(t.id))
      .sort((a, b) => compareNum(age(a), age(b)));
    const removed: string[] = [];
    for (const t of candidates) {
      if (total <= this.cacheLimit) break;
      await ignore(this.store.delete(Library.trackName(t.fileName)));
      this.#absent.add(t.id);
      removed.push(t.id);
      total -= sizes.get(t) as number;
    }
    if (removed.length === 0) return removed;
    await this.#updateDevice(this.#device.copyWith({ evicted: new Set([...this.#device.evicted, ...removed]) }));
    this.notifyListeners();
    await this.refreshStorage();
    return removed;
  }

  /** Removes deleted tracks from the device-local cache lists. */
  #forgetOnDevice(ids: ReadonlySet<string>): void {
    const d = this.#device;
    if (![...ids].some((id) => d.keepOffline.has(id) || d.evicted.has(id) || d.lastUsed.has(id))) return;
    void this.#updateDevice(
      d.copyWith({
        keepOffline: new Set([...d.keepOffline].filter((x) => !ids.has(x))),
        evicted: new Set([...d.evicted].filter((x) => !ids.has(x))),
        lastUsed: new Map([...d.lastUsed].filter(([k]) => !ids.has(k))),
      }),
    );
  }

  /** A failed write keeps the settings for this run; the next change writes them again. */
  async #updateDevice(d: DeviceSettings): Promise<void> {
    this.#device = d;
    try {
      await d.save(this.store);
    } catch {
      // kept for this run
    }
  }

  /** Switches «don't upload» for these tracks (#37/AK5). */
  setNoUpload(ids: ReadonlySet<string>, on: boolean): void {
    this.#tracks = this.#tracks.map((t) => (ids.has(t.id) ? t.copyWith({ noUpload: on }) : t));
    void this.save();
    this.notifyListeners();
  }

  /** Switches «sync» for the folder (#37/AK5). */
  setFolderSync(id: string, on: boolean): void {
    const i = this.#folders.findIndex((f) => f.id === id);
    if (i < 0 || (this.#folders[i] as TrackFolder).sync === on) return;
    this.#folders[i] = (this.#folders[i] as TrackFolder).copyWith({ sync: on });
    void this.save();
    this.notifyListeners();
  }

  /** Async so that an encoding error, too, reaches the caller as a rejected promise (`save` reports it as
   *  `saveFailed`) instead of being thrown into the UI (#10). The commit still happens at once. */
  async #write(): Promise<void> {
    this.#commit();
    const bytes = new TextEncoder().encode(encodeJson(this.#state.toJson(), '  '));
    await this.store.write(Library.indexName, bytes);
  }

  /** Combines frequent changes (e.g. while dragging the tempo slider). */
  #scheduleSave(): void {
    if (this.saveDelay === 0) {
      void this.save();
      return;
    }
    this.#cancelPendingSave();
    this.#pendingSave = setTimeout(() => void this.save(), this.saveDelay);
  }

  /** Saves a pending change at once. */
  flush(): void {
    if (this.#pendingSave !== null) void this.save();
  }

  /** Sort order and appearance from `preferences.json` (before #36); the file stays as it is. */
  async #readLegacyPrefs(): Promise<void> {
    try {
      const raw = await this.store.read(Library.legacyPrefsName);
      // Stryker disable next-line ConditionalExpression: decoding null throws, which ends here as well
      if (raw === null) return;
      const p: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw));
      // Stryker disable next-line ConditionalExpression,CallExpression,StringLiteral: any other JSON value gives the defaults (or throws) as well
      if (!isJsonObject(p)) throw new TypeError('not a Map');
      const sortOrder = TrackSortOrder.parse(asStringOrNull(p['sortOrder']));
      this.#appearance = Appearance.parse(p['appearance']);
      this.#sortOrder = sortOrder;
    } catch {
      // unreadable settings: defaults
    }
  }

  override dispose(): void {
    this.flush();
    super.dispose();
  }

  // ---- Queries ----

  get sortedTracks(): Track[] {
    const list = [...this.#tracks];
    switch (this.#sortOrder) {
      case 'alphabetical':
        return sortedNaturally(this.#tracks, (t) => t.title);
      case 'dateAdded':
        return list.sort((a, b) => compareNum(b.dateAdded, a.dateAdded));
      case 'custom':
        return list.sort((a, b) => compareNum(a.customOrder, b.customOrder));
    }
  }

  /** The folders in the order of the list (#146: each followed by its subfolders, siblings by name). */
  get sortedFolders(): TrackFolder[] {
    return this.folderTree.map((e) => e.folder);
  }

  /** #146/AK2: the folders in the order of the list with their depth (0: top level). */
  get folderTree(): { folder: TrackFolder; depth: number }[] {
    return folderTreeOrder(sortedNaturally(this.#folders, (f) => f.name));
  }

  /** #146: the folder with this ID, if any. */
  folder(id: string): TrackFolder | null {
    return this.#folders.find((f) => f.id === id) ?? null;
  }

  /** #122/AK3: the tracks as the library lists them: without a folder first, then folder by folder. */
  get listedTracks(): Track[] {
    const byFolder = new Map<string | null, Track[]>();
    for (const t of this.sortedTracks) {
      const l = byFolder.get(t.folderId);
      if (l === undefined) byFolder.set(t.folderId, [t]);
      else l.push(t);
    }
    return [...(byFolder.get(null) ?? []), ...this.sortedFolders.flatMap((f) => byFolder.get(f.id) ?? [])];
  }

  /** Tracks of a folder (null = without folder) in the current sort order. */
  sortedTracksIn(folderId: string | null): Track[] {
    return this.sortedTracks.filter((t) => t.folderId === folderId);
  }

  track(id: string): Track | null {
    return this.#tracks.find((t) => t.id === id) ?? null;
  }

  /** Track with these contents (SHA-256), if already in the library. */
  trackWithHash(hash: string): Track | null {
    return this.track(hash);
  }

  /** File location for the audio core: device-local path on the desktop, name in the browser. */
  filePath(t: Track): string {
    return this.store.locate(Library.trackName(t.fileName));
  }

  /** Device-local path of the file (desktop); null in the browser. */
  localPath(t: Track): string | null {
    return this.store.localPath(Library.trackName(t.fileName));
  }

  /** Artwork as a device-local path; none in the browser (yet). */
  artworkPath(t: Track): string | null {
    return t.hasArtwork ? this.store.localPath(Library.artworkNameFor(t.id)) : null;
  }

  get #nextOrder(): number {
    return this.#tracks.reduce((m, t) => Math.max(m, t.customOrder), -1) + 1;
  }

  // ---- Import and delete ----

  /** Adds the files to the library and reads title, artist, album, artwork and duration. Files whose contents are
   *  already present end up in `duplicates` and are not stored again. */
  async importFiles(paths: readonly string[], o: { folderId?: string | null } = {}): Promise<ImportResult> {
    if (this.#readOnly) {
      this.lastError = { kind: 'tooNew', version: this.#newerVersion };
      this.notifyListeners();
      return { imported: [], failed: paths.map(baseName), duplicates: [], tracks: [] };
    }
    this.#importing = true;
    this.notifyListeners();
    const imported: Track[] = [];
    const failed: string[] = [];
    const duplicates: Track[] = [];
    const tracks: Track[] = [];
    for (const path of paths) {
      const r = await this.#importFile(path, o.folderId ?? null);
      if (r === null) {
        failed.push(baseName(path));
      } else if (r[1]) {
        duplicates.push(r[0]);
        tracks.push(r[0]);
      } else {
        this.#tracks.push(r[0]);
        imported.push(r[0]);
        tracks.push(r[0]);
      }
    }
    this.#importing = false;
    if (failed.length > 0) this.lastError = { kind: 'importFailed', files: Object.freeze([...failed]) };
    void this.save();
    this.notifyListeners();
    if (imported.length > 0) await this.#askPersistence();
    await this.refreshStorage();
    return { imported, failed, duplicates, tracks };
  }

  /** [track, already present] or null on failure. */
  async #importFile(source: string, folderId: string | null): Promise<[Track, boolean] | null> {
    const name = baseName(source);
    const dot = name.lastIndexOf('.');
    const ext = dot > 0 ? name.substring(dot + 1).toLowerCase() : 'mp3';
    let dest: string | null = null;
    try {
      const bytes = await this.readSource(source);
      // Stryker disable next-line ConditionalExpression: hashing null throws, which fails the import as well
      if (bytes === null) return null;
      const id = await sha256Hex(bytes);
      const existing = this.track(id);
      if (existing !== null) return [existing, true];
      const fileName = `${id}.${ext}`;
      const target = Library.trackName(fileName);
      await this.store.write(target, bytes);
      dest = target;
      const duration = await this.probe(this.store.locate(target));
      // Stryker disable next-line StringLiteral: the message is never shown
      if (duration !== null && duration <= 0) throw new SyntaxError('no readable audio');
      const meta = readMetadata(bytes);
      let hasArtwork = false;
      // readMetadata gives no empty cover (null instead); writing null throws, which leaves the track without one too.
      // Stryker disable next-line ConditionalExpression,EqualityOperator: see above
      if (meta.artwork !== null && meta.artwork.length > 0) {
        try {
          await this.store.write(Library.artworkNameFor(id), meta.artwork);
          hasArtwork = true;
        } catch {
          // the track goes on without its picture
        }
      }
      const track = new Track({
        id,
        fileName,
        originalFileName: name,
        title: meta.title ?? (dot > 0 ? name.substring(0, dot) : name),
        artist: meta.artist,
        album: meta.album,
        year: meta.year,
        duration: duration ?? 0,
        hasArtwork,
        dateAdded: this.#now().getTime() * 1000,
        customOrder: this.#nextOrder,
        folderId,
      });
      return [track, false];
    } catch {
      // Stryker disable next-line ConditionalExpression: deleting a file that was never written changes nothing
      if (dest !== null) await ignore(this.store.delete(dest));
      return null;
    }
  }

  delete(ids: ReadonlySet<string>): void {
    if (this.#readOnly) return;
    for (const t of this.#tracks.filter((t) => ids.has(t.id))) {
      void ignore(this.store.delete(Library.trackName(t.fileName)));
      void ignore(this.store.delete(Library.artworkNameFor(t.id)));
    }
    this.#tracks = this.#tracks.filter((t) => !ids.has(t.id));
    // #114/AK7: a deleted track leaves every playlist (on other devices `playlistTracks` leaves it out)
    this.#playlists = this.#playlists.map((p) =>
      p.entries.some((e) => ids.has(e)) ? p.copyWith({ entries: p.entries.filter((e) => !ids.has(e)) }) : p,
    );
    for (const id of ids) this.#absent.delete(id);
    this.#forgetOnDevice(ids);
    void this.save();
    this.notifyListeners();
    void this.refreshStorage();
  }

  // ---- Order ----

  /** Moves a row within a folder; `to` counted before removing, as in SwiftUI and Flutter. Switches to the custom
   *  order, starting from the one shown. */
  move(folderId: string | null, from: number, to: number): void {
    const ordered = this.sortedTracks;
    const slots: number[] = [];
    ordered.forEach((t, i) => {
      if (t.folderId === folderId) slots.push(i);
    });
    if (from < 0 || from >= slots.length) return;
    const section = slots.map((s) => ordered[s] as Track);
    const [moving] = section.splice(from, 1) as [Track];
    section.splice(clamp(to > from ? to - 1 : to, 0, section.length), 0, moving);
    slots.forEach((s, i) => (ordered[s] = section[i] as Track));
    this.#renumber(ordered);
    this.#sortOrder = 'custom';
    void this.save();
    this.notifyListeners();
  }

  #renumber(ordered: readonly Track[]): void {
    const pos = new Map(ordered.map((t, i) => [t.id, [i, t.folderId] as const]));
    this.#tracks = this.#tracks.map((t) => {
      const p = pos.get(t.id);
      // Stryker disable next-line ConditionalExpression: every track is in `ordered`
      return p === undefined ? t : t.copyWith({ customOrder: p[0], folderId: p[1] });
    });
  }

  // ---- Folders ----

  /** New folder; a blank `name` becomes `fallback` (the UI passes the localized «New folder»). #146/AK1: with
   *  `parentId` it lies in that folder (top level if there is no such folder). */
  createFolder(name: string, o: { fallback?: string; parentId?: string | null } = {}): TrackFolder {
    const t = dartTrim(name);
    const parentId = o.parentId ?? null;
    const f = new TrackFolder({
      id: newUuid(this.#random),
      name: t === '' ? (o.fallback ?? '') : t,
      // no folder has the ID null
      parentId: this.folder(parentId as string) === null ? null : parentId,
    });
    this.#folders.push(f);
    void this.save();
    this.notifyListeners();
    return f;
  }

  /** #147/AK7: ID of the folder reached by `names` from the top level (e.g. `Recordings`, `2026-11-25`). An existing
   *  folder of that name (the first in the list order) is used again, a missing one is created. Empty `names`: null
   *  (top level). */
  folderPath(names: readonly string[]): string | null {
    let parent: string | null = null;
    for (const name of names) {
      const existing: TrackFolder | undefined = this.#folders.find((f) => f.parentId === parent && f.name === name);
      parent = existing === undefined ? this.createFolder(name, { parentId: parent }).id : existing.id;
    }
    return parent;
  }

  /** Renames the folder; a blank `name` keeps the old one. */
  renameFolder(id: string, name: string): void {
    const i = this.#folders.findIndex((f) => f.id === id);
    const t = dartTrim(name);
    if (i < 0 || t === '') return;
    this.#folders[i] = (this.#folders[i] as TrackFolder).copyWith({ name: t });
    void this.save();
    this.notifyListeners();
  }

  /** #146/AK4: `id` may go into `parentId` (null: top level): both exist and `parentId` is neither the folder itself
   *  nor one of its subfolders. */
  canMoveFolder(id: string, parentId: string | null): boolean {
    return (
      this.folder(id) !== null &&
      (parentId === null || (this.folder(parentId) !== null && !folderSubtree(this.#folders, id).has(parentId)))
    );
  }

  /** #146/AK3: moves the folder with everything in it into `parentId` (null: top level). Returns false and changes
   *  nothing if that would make a cycle (`canMoveFolder`). */
  moveFolder(id: string, parentId: string | null): boolean {
    if (!this.canMoveFolder(id, parentId)) return false;
    const i = this.#folders.findIndex((f) => f.id === id);
    const f = this.#folders[i] as TrackFolder;
    if (f.parentId === parentId) return true;
    this.#folders[i] = f.copyWith({ parentId });
    void this.save();
    this.notifyListeners();
    return true;
  }

  /** #146/AK5: what deleting `id` affects: the tracks in it and its subfolders, and the subfolders. */
  folderContents(id: string): { tracks: number; folders: number } {
    const ids = folderSubtree(this.#folders, id);
    return {
      // no folder has the ID null
      tracks: this.#tracks.filter((t) => ids.has(t.folderId as string)).length,
      folders: ids.size - 1,
    };
  }

  /** Removes the folder and (#146/AK5) all its subfolders; the tracks in them stay in the library without a folder. */
  deleteFolder(id: string): void {
    const ids = folderSubtree(this.#folders, id);
    this.#folders = this.#folders.filter((f) => !ids.has(f.id));
    // no folder has the ID null
    this.#tracks = this.#tracks.map((t) => (ids.has(t.folderId as string) ? t.copyWith({ folderId: null }) : t));
    void this.save();
    this.notifyListeners();
  }

  /** Puts tracks into a folder. With `at` at this row of the folder's list (custom order), else their position
   *  stays. */
  moveTracks(ids: ReadonlySet<string>, folderId: string | null, o: { at?: number | null } = {}): void {
    const at = o.at ?? null;
    if (at === null) {
      this.#tracks = this.#tracks.map((t) => (ids.has(t.id) ? t.copyWith({ folderId }) : t));
    } else {
      const ordered = this.sortedTracks;
      const moving = ordered.filter((t) => ids.has(t.id)).map((t) => t.copyWith({ folderId }));
      const rest = ordered.filter((t) => !ids.has(t.id));
      const slots: number[] = [];
      rest.forEach((t, i) => {
        if (t.folderId === folderId) slots.push(i);
      });
      // #10 (random tests): a negative row counts as the first one instead of throwing a RangeError.
      const row = Math.max(0, at);
      const insertAt =
        row < slots.length ? (slots[row] as number) : slots.length === 0 ? rest.length : (slots.at(-1) as number) + 1;
      rest.splice(insertAt, 0, ...moving);
      this.#renumber(rest);
    }
    void this.save();
    this.notifyListeners();
  }

  /** Drag and drop in the list: before `beforeId` (custom order) or without `beforeId` to the end of the folder
   *  `folderId` (the position stays, as when dropping on a folder in Swift). */
  placeTrack(id: string, folderId: string | null, o: { beforeId?: string | null } = {}): void {
    this.placeTracks(new Set([id]), folderId, o);
  }

  /** #122/AK4: `placeTrack` for several tracks dragged together; they keep their order among themselves. Dropped on
   *  one of themselves, nothing moves. */
  placeTracks(ids: ReadonlySet<string>, folderId: string | null, o: { beforeId?: string | null } = {}): void {
    const beforeId = o.beforeId ?? null;
    // no track has the ID null
    if (ids.size === 0 || ids.has(beforeId as string)) return;
    if (beforeId === null) {
      this.moveTracks(ids, folderId);
      return;
    }
    const others = this.sortedTracksIn(folderId).filter((t) => !ids.has(t.id));
    const at = others.findIndex((t) => t.id === beforeId);
    this.moveTracks(ids, folderId, { at: at < 0 ? others.length : at });
    this.sortOrder = 'custom';
  }

  // ---- Playlists (#114) ----

  /** Playlists by name, like folders. */
  get sortedPlaylists(): Playlist[] {
    return sortedNaturally(this.#playlists, (p) => p.name);
  }

  playlist(id: string): Playlist | null {
    return this.#playlists.find((p) => p.id === id) ?? null;
  }

  /** Tracks of the playlist in its order, repeats included; entries of tracks no longer in the library (deleted on
   *  another device) are left out (#114/AK7). */
  playlistTracks(id: string): Track[] {
    const p = this.playlist(id);
    if (p === null) return [];
    const byId = new Map(this.#tracks.map((t) => [t.id, t]));
    // #116: an entry for a track trimmed on another device finds the trimmed one
    return p.entries.flatMap((e) => byId.get(this.current(e)) ?? []);
  }

  /** New playlist, shared on all devices (#114/AK9); a blank `name` becomes `fallback`. */
  createPlaylist(name: string, o: { fallback?: string } = {}): Playlist {
    const t = dartTrim(name);
    const p = new Playlist({ id: newUuid(this.#random), name: t === '' ? (o.fallback ?? '') : t });
    this.#playlists.push(p);
    void this.save();
    this.notifyListeners();
    return p;
  }

  /** Renames the playlist; a blank `name` keeps the old one. */
  renamePlaylist(id: string, name: string): void {
    const t = dartTrim(name);
    if (t === '') return;
    this.#changePlaylist(id, (p) => p.copyWith({ name: t }));
  }

  /** Removes the playlist; its tracks stay in the library (#114/AK1). */
  deletePlaylist(id: string): void {
    const n = this.#playlists.length;
    this.#playlists = this.#playlists.filter((p) => p.id !== id);
    if (this.#playlists.length === n) return;
    void this.save();
    this.notifyListeners();
  }

  /** «On all devices» or «Only on this device» (#114/AK9). Returns the playlist's ID from now on: a playlist kept on
   *  this device gets a new one, and the old one is deleted for the other devices, so it disappears there and nothing
   *  of it leaves this device any more (#114/AK10). Shared again, it reaches them with the next sync. */
  setPlaylistShared(id: string, shared: boolean): string {
    const i = this.#playlists.findIndex((p) => p.id === id);
    if (this.#readOnly || i < 0 || (this.#playlists[i] as Playlist).shared === shared) return id;
    const p = this.#playlists[i] as Playlist;
    const next = shared
      ? p.copyWith({ shared: true })
      : new Playlist({ id: newUuid(this.#random), name: p.name, shared: false, entries: p.entries });
    this.#playlists[i] = next;
    void this.save();
    this.notifyListeners();
    return next.id;
  }

  /** Adds the tracks `trackIds` in this order before row `at` of `playlistTracks`, or at the end; a track already in
   *  the playlist is added once more (#114/AK3). */
  addToPlaylist(id: string, trackIds: readonly string[], o: { at?: number | null } = {}): void {
    const add = trackIds.filter((t) => this.track(t) !== null);
    if (add.length === 0) return;
    this.#changeEntries(id, (rows) => {
      rows.splice(clamp(o.at ?? rows.length, 0, rows.length), 0, ...add);
    });
  }

  /** Removes row `index` of `playlistTracks`; the track stays in the library (#114/AK2). */
  removeFromPlaylist(id: string, index: number): void {
    this.#changeEntries(id, (rows) => {
      // a row beyond the end removes nothing
      if (index >= 0) rows.splice(index, 1);
    });
  }

  /** Moves row `from` of `playlistTracks` before row `to`, `to` counted before removing, as in `move` (#114/AK4). */
  movePlaylistEntry(id: string, from: number, to: number): void {
    this.#changeEntries(id, (rows) => {
      if (from < 0 || from >= rows.length) return;
      const [moving] = rows.splice(from, 1) as [string];
      rows.splice(clamp(to > from ? to - 1 : to, 0, rows.length), 0, moving);
    });
  }

  /** #124: sorts the playlist once by `key`, `descending` or not; the result is its own order from now on and is
   *  saved and synced like a moved row (#114/AK4). Tracks without an artist come last either way; equal keys go by
   *  title, then keep their order. Returns the old row of each new row (for the queue being played), or null if the
   *  playlist is unknown. */
  sortPlaylist(id: string, key: PlaylistSortKey, o: { descending?: boolean } = {}): number[] | null {
    const descending = o.descending ?? false;
    // a library left read-only (#36/AK4) has no playlists
    if (this.playlist(id) === null) return null;
    const tracks = this.playlistTracks(id);
    const titles = tracks.map((t) => new NaturalKey(t.title));
    const artists = tracks.map((t) => (t.artist === null ? null : new NaturalKey(t.artist)));
    const at = (i: number) => tracks[i] as Track;
    const primary = (a: number, b: number): number => {
      switch (key) {
        case 'title':
          return 0;
        case 'artist':
          return (artists[a] as NaturalKey).compareTo(artists[b] as NaturalKey);
        case 'duration':
          return compareNum(at(a).duration, at(b).duration);
        case 'dateAdded':
          return compareNum(at(a).dateAdded, at(b).dateAdded);
      }
    };
    const noArtist = (i: number) => key === 'artist' && artists[i] === null;
    const compare = (a: number, b: number): number => {
      if (noArtist(a) !== noArtist(b)) return noArtist(a) ? 1 : -1;
      let c = noArtist(a) ? 0 : primary(a, b);
      if (c === 0) c = (titles[a] as NaturalKey).compareTo(titles[b] as NaturalKey);
      if (descending) c = -c;
      // equal keys keep their order: the sort is stable
      return c;
    };
    const order = tracks.map((_, i) => i).sort(compare);
    this.#changeEntries(id, (rows) => {
      const old = [...rows];
      order.forEach((from, i) => (rows[i] = old[from] as string));
    });
    return order;
  }

  /** Changes the rows as shown; entries of tracks no longer in the library drop out with it. */
  #changeEntries(id: string, change: (rows: string[]) => void): void {
    this.#changePlaylist(id, (p) => {
      const rows = this.playlistTracks(id).map((t) => t.id);
      change(rows);
      return p.copyWith({ entries: Object.freeze(rows) });
    });
  }

  #changePlaylist(id: string, change: (p: Playlist) => Playlist): void {
    if (this.#readOnly) return;
    const i = this.#playlists.findIndex((p) => p.id === id);
    if (i < 0) return;
    const p = this.#playlists[i] as Playlist;
    const next = change(p);
    if (sameJson(Object.fromEntries(next.toShared()), Object.fromEntries(p.toShared()))) return;
    this.#playlists[i] = next;
    void this.save();
    this.notifyListeners();
  }

  // ---- Trimming (#116) ----

  /** #116: whether a track of this file type can be trimmed: MP3, WAV, FLAC, AAC (ADTS) and, since #120, M4A/MP4 (AAC
   *  or ALAC). Other types cannot (the menu item stays greyed out with a hint). */
  static trimmable(t: Track): boolean {
    const name = t.fileName;
    const dot = name.lastIndexOf('.');
    // Stryker disable next-line StringLiteral: any text without a dot is no type in the list
    const ext = dot < 0 ? '' : name.substring(dot + 1).toLowerCase();
    return ['mp3', 'wav', 'flac', 'aac', 'm4a', 'mp4'].includes(ext);
  }

  /** #116: cuts the audio file of track `id` to `start` … `end` seconds with `trim`; the old file is not kept. The
   *  track gets the ID of the new file and keeps title, artist, folder, playlists, order and tempo (AK5); its loops
   *  move by the part cut off at the start, are clamped to the new length or dropped (AK6). The old record becomes a
   *  tombstone naming the new ID, so a sync replaces the track on the other devices and removes the old file from the
   *  cloud (AK8). Returns the new ID; null on failure, with `lastError` set to `trimFailed` and the track unchanged
   *  (AK9). */
  async trimTrack(id: string, start: number, end: number, trim: AudioTrimmer): Promise<string | null> {
    const t = this.track(id);
    if (t === null) return null;
    const fail = (problem: TrimProblem): null => {
      this.lastError = { kind: 'trimFailed', title: t.title, problem };
      this.notifyListeners();
      return null;
    };
    if (this.#readOnly) return fail('readOnly');
    if (!Library.trimmable(t)) return fail('format');
    if (end - start < TRIM_MIN_SECONDS) return fail('tooShort');
    // Stryker disable next-line ConditionalExpression,StringLiteral: without its file here the read below gives null, with the same message
    if (!this.hasFile(id)) return fail('notOnDevice');
    let cut: Trimmed;
    try {
      const bytes = await this.store.read(Library.trackName(t.fileName));
      if (bytes === null) return fail('notOnDevice');
      cut = await trim(bytes, start, end);
    } catch {
      return fail('failed');
    }
    const out = cut.bytes;
    if (cut.code !== TrimCode.ok || out === null) return fail(trimProblemOf(cut.code));
    const newId = await sha256Hex(out);
    if (newId === id) return id; // nothing was cut off
    // a trimmable file name has a type, so a dot
    const fileName = `${newId}${t.fileName.substring(t.fileName.lastIndexOf('.'))}`;
    const dest = Library.trackName(fileName);
    try {
      await this.store.write(dest, out);
    } catch (e) {
      await ignore(this.store.delete(dest));
      return fail(Library.#isNoSpace(e) ? 'noSpace' : 'failed');
    }
    let artwork = false;
    if (t.hasArtwork) {
      try {
        const a = await this.store.read(Library.artworkNameFor(id));
        // Stryker disable next-line ConditionalExpression: writing null throws, which keeps the track without its picture as well
        if (a !== null) {
          await this.store.write(Library.artworkNameFor(newId), a);
          artwork = true;
        }
      } catch {
        // the track goes on without its picture
      }
    }
    const i = this.#tracks.findIndex((x) => x.id === id);
    if (i < 0 || this.#readOnly) {
      // deleted (or replaced by a sync) meanwhile: the new file is not needed
      await ignore(this.store.delete(dest));
      await ignore(this.store.delete(Library.artworkNameFor(newId)));
      return null;
    }
    const trimmed = (this.#tracks[i] as Track).trimmed({
      id: newId,
      fileName,
      start: cut.start,
      duration: cut.end - cut.start,
      hasArtwork: artwork,
    });
    this.#tracks[i] = trimmed;
    // the trimmed file may already be in the library as a track of its own: this one takes its place
    this.#tracks = this.#tracks.filter((x) => x.id !== newId || x === trimmed);
    this.#replacements.set(id, newId);
    this.#playlists = this.#playlists.map((p) => p.copyWith({ entries: p.entries.map((e) => (e === id ? newId : e)) }));
    if (this.inUse === id) this.inUse = newId;
    this.#absent.delete(newId);
    const d = this.#device;
    this.#shared = null;
    const used = d.lastUsed.get(id);
    await this.#updateDevice(
      d.copyWith({
        // the old ID leaves the lists with `#forgetOnDevice` below
        ...(d.keepOffline.has(id) ? { keepOffline: new Set([...d.keepOffline, newId]) } : {}),
        ...(used === undefined ? {} : { lastUsed: new Map([...d.lastUsed, [newId, used]]) }),
        ...(d.heldTracks.has(id) ? { heldTracks: new Set([...d.heldTracks].filter((x) => x !== id)) } : {}),
      }),
    );
    this.#forgetOnDevice(new Set([id]));
    await ignore(this.store.delete(Library.trackName(t.fileName)));
    await ignore(this.store.delete(Library.artworkNameFor(id)));
    void this.save();
    this.notifyListeners();
    void this.refreshStorage();
    return newId;
  }

  /** #116/AK9: the write failed for lack of space (file system: ENOSPC; browser: QuotaExceededError). */
  static #isNoSpace(e: unknown): boolean {
    const s = String(e).toLowerCase();
    return s.includes('no space') || s.includes('errno = 28') || s.includes('quota');
  }

  // ---- Title and artist (#24) ----

  /** Changes title and artist in `library.json` only; the audio file and its tags stay untouched. Both are trimmed; a
   *  blank `title` is rejected (returns false), a blank `artist` removes it. */
  editMetadata(id: string, o: { title: string; artist?: string | null }): boolean {
    const i = this.#tracks.findIndex((t) => t.id === id);
    const newTitle = dartTrim(o.title);
    if (i < 0 || newTitle === '') return false;
    const a = o.artist == null ? null : dartTrim(o.artist);
    const newArtist = a === '' ? null : a;
    const t = this.#tracks[i] as Track;
    if (t.title === newTitle && t.artist === newArtist) return true;
    this.#tracks[i] = t.copyWith({ title: newTitle, artist: newArtist });
    void this.save();
    this.notifyListeners();
    return true;
  }

  /** #141, #140: sets the year of track `id`; null clears it. False for an unknown track or a year that is not four
   *  digits (1 … 9999). */
  editYear(id: string, year: number | null): boolean {
    const i = this.#tracks.findIndex((t) => t.id === id);
    if (i < 0 || (year !== null && (year < 1 || year > 9999))) return false;
    const t = this.#tracks[i] as Track;
    if (t.year === year) return true;
    this.#tracks[i] = t.copyWith({ year });
    void this.save();
    this.notifyListeners();
    return true;
  }

  /** #141/AK3: once per device, reads the year from the files of the tracks that have none. A year set already stays.
   *  Tracks whose file is not on this device are skipped; the device that has it reads it. Returns how many tracks got
   *  a year. */
  async fillYears(): Promise<number> {
    if (this.#device.yearsRead || this.#readOnly) return 0;
    let filled = 0;
    for (const t of [...this.#tracks]) {
      if (t.year !== null || !this.hasFile(t.id)) continue;
      let bytes: Uint8Array | null = null;
      try {
        bytes = await this.store.read(Library.trackName(t.fileName));
      } catch {
        // unreadable: no year
      }
      // no bytes give no year (readMetadata gives empty metadata for anything it cannot read)
      const year = readMetadata(bytes as Uint8Array).year;
      const i = this.#tracks.findIndex((x) => x.id === t.id);
      if (year === null || i < 0 || (this.#tracks[i] as Track).year !== null) continue;
      this.#tracks[i] = (this.#tracks[i] as Track).copyWith({ year });
      filled++;
    }
    if (filled > 0) {
      void this.save();
      this.notifyListeners();
    }
    await this.#updateDevice(this.#device.copyWith({ yearsRead: true }));
    return filled;
  }

  /** Stores the duration the audio core found on loading, for tracks imported without one (in the browser only the
   *  core knows it, #42/AK5). Known durations stay as they are. */
  fillDuration(id: string, seconds: number): void {
    const i = this.#tracks.findIndex((t) => t.id === id);
    if (i < 0 || seconds <= 0 || (this.#tracks[i] as Track).duration > 0) return;
    this.#tracks[i] = (this.#tracks[i] as Track).copyWith({ duration: seconds });
    void this.save(); // at once: the page may be reloaded right after loading
    this.notifyListeners();
  }

  // ---- Settings per track ----

  /** Random loop ID (8 hex digits), unique per track in practice (#37/AK4). */
  #newLoopId(): string {
    const r = this.#random ?? secureRandom;
    return Array.from({ length: 4 }, () => r.nextInt(256).toString(16).padStart(2, '0')).join('');
  }

  updateSettings(id: string, settings: PlaybackSettings): void {
    const i = this.#tracks.findIndex((t) => t.id === id);
    if (i < 0 || (this.#tracks[i] as Track).settings.equals(settings)) return;
    this.#tracks[i] = (this.#tracks[i] as Track).withSettings(settings, () => this.#newLoopId());
    this.#scheduleSave();
    this.notifyListeners();
  }
}

function trimProblemOf(code: number): TrimProblem {
  switch (code) {
    case TrimCode.invalidArgument:
      return 'tooShort';
    case TrimCode.unsupportedFormat:
      return 'format';
    case TrimCode.multipleTracks:
      return 'multipleTracks';
    case TrimCode.fragmented:
      return 'fragmented';
    case TrimCode.outOfMemory:
      return 'memory';
    default:
      return 'failed';
  }
}

function baseName(path: string): string {
  return path.split(/[/\\]/).at(-1) as string;
}
