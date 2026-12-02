// Device-local settings (#36/AK5), as app/lib/library/device_settings.dart: `device.json` next to `library.json`.
// They never go into the shared state and are never synced. Device-local are the device ID, the cache of this device
// (#39/AK3), the hint «Add to Home Screen» (#110), the area last chosen (#115), the recording source (#113), the storage
// chosen for the sync (#54, the tokens are in the keychain or IndexedDB, never here), the open section «Library»
// (#123), the closed folders (#146), the width of the sidebar (#129), «Armed» (#147, #156), whether this device has
// synced before (#104) and the own records held back from the sync (#107, #114).
import type { FileStore } from '@woodshed/platform';
import type { RandomSource } from './track.ts';

export interface DeviceSettingsFields {
  /** Random ID of this device (16 hex digits); part of every stamp this device issues. */
  deviceId: string;
  /** This device has merged or uploaded its shared state at least once (#104): from then on the purge horizon of
   *  other devices applies to its records. Written only once true, so older files stay valid. */
  synced: boolean;
  /** Bytes of audio files this device keeps before the oldest are removed (#39/AK3). */
  cacheLimit: number;
  /** Tracks whose file is never removed to keep the limit («Keep offline», #39/AK3). */
  keepOffline: ReadonlySet<string>;
  /** Tracks whose file was removed to keep the limit; loaded again when played (#39/AK4). */
  evicted: ReadonlySet<string>;
  /** Track ID → milliseconds since the epoch when the track was last used on this device. */
  lastUsed: ReadonlyMap<string, number>;
  /** ID of the library this device syncs with (#53, `format.json`); null until the first sync. */
  libraryId: string | null;
  /** The hint «Add to Home Screen» was closed here and stays away (#110). Written only once true. */
  installHintClosed: boolean;
  /** #107: own tracks, folders and (#114) playlists, never synced, that a merge would remove because they were last
   *  changed before the purge horizon of the other devices. */
  heldTracks: ReadonlySet<string>;
  heldFolders: ReadonlySet<string>;
  heldPlaylists: ReadonlySet<string>;
  /** #115/AK7: name of the area last chosen here (`player`, `practice`, `metronome`); null until one is chosen. */
  area: string | null;
  /** #113/AK1: name of the recording source last chosen here (`system`, `microphone`); null until one is chosen. */
  recordingSource: string | null;
  /** #54/AK7: the storage chosen on this device (`google`); null: no sync, no connection (AK6). */
  syncProvider: string | null;
  /** #123/AK1, AK3: the section «Library» (all tracks) is open on this device. Written only while true. */
  libraryOpen: boolean;
  /** #146/AK2: folders closed in the library list on this device; the others are open. */
  closedFolders: ReadonlySet<string>;
  /** #129/AK3: width of the library sidebar (points) chosen on this device; null: the default width. */
  sidebarWidth: number | null;
  /** #141/AK3: the years of the tracks already in the library were read from their files here. */
  yearsRead: boolean;
  /** #147/AK9: threshold (dBFS) of the armed practice recording chosen here; null: the default. */
  armThresholdDb: number | null;
  /** #147/AK9: pause (seconds) that ends a take of the armed practice recording; null: the default. */
  armSilenceSeconds: number | null;
  /** #156/AK1: «Armed» stays on after a take for the next one; false (the default): it goes off. */
  armKeepsOn: boolean;
}

/** Changes of `copyWith`: a missing key (or null) keeps the value; `syncProvider` and `sidebarWidth` are cleared with
 *  null. */
export type DeviceSettingsChanges = Partial<Omit<DeviceSettingsFields, 'deviceId'>>;

const sortedList = (s: ReadonlySet<string>) => [...s].sort();

export class DeviceSettings implements DeviceSettingsFields {
  static readonly fileName = 'device.json';
  /** #39/AK3: 2 GB unless the user chose another limit. */
  static readonly defaultCacheLimit = 2000000000;

  readonly deviceId: string;
  readonly synced: boolean;
  readonly cacheLimit: number;
  readonly keepOffline: ReadonlySet<string>;
  readonly evicted: ReadonlySet<string>;
  readonly lastUsed: ReadonlyMap<string, number>;
  readonly libraryId: string | null;
  readonly installHintClosed: boolean;
  readonly heldTracks: ReadonlySet<string>;
  readonly heldFolders: ReadonlySet<string>;
  readonly heldPlaylists: ReadonlySet<string>;
  readonly area: string | null;
  readonly recordingSource: string | null;
  readonly syncProvider: string | null;
  readonly libraryOpen: boolean;
  readonly closedFolders: ReadonlySet<string>;
  readonly sidebarWidth: number | null;
  readonly yearsRead: boolean;
  readonly armThresholdDb: number | null;
  readonly armSilenceSeconds: number | null;
  readonly armKeepsOn: boolean;

  constructor(o: Pick<DeviceSettingsFields, 'deviceId'> & DeviceSettingsChanges) {
    this.deviceId = o.deviceId;
    this.synced = o.synced ?? false;
    this.cacheLimit = o.cacheLimit ?? DeviceSettings.defaultCacheLimit;
    this.keepOffline = o.keepOffline ?? new Set();
    this.evicted = o.evicted ?? new Set();
    this.lastUsed = o.lastUsed ?? new Map();
    this.libraryId = o.libraryId ?? null;
    this.installHintClosed = o.installHintClosed ?? false;
    this.heldTracks = o.heldTracks ?? new Set();
    this.heldFolders = o.heldFolders ?? new Set();
    this.heldPlaylists = o.heldPlaylists ?? new Set();
    this.area = o.area ?? null;
    this.recordingSource = o.recordingSource ?? null;
    this.syncProvider = o.syncProvider ?? null;
    this.libraryOpen = o.libraryOpen ?? false;
    this.closedFolders = o.closedFolders ?? new Set();
    this.sidebarWidth = o.sidebarWidth ?? null;
    this.yearsRead = o.yearsRead ?? false;
    this.armThresholdDb = o.armThresholdDb ?? null;
    this.armSilenceSeconds = o.armSilenceSeconds ?? null;
    this.armKeepsOn = o.armKeepsOn ?? false;
  }

  copyWith(c: DeviceSettingsChanges): DeviceSettings {
    return new DeviceSettings({
      deviceId: this.deviceId,
      synced: c.synced ?? this.synced,
      cacheLimit: c.cacheLimit ?? this.cacheLimit,
      keepOffline: c.keepOffline ?? this.keepOffline,
      evicted: c.evicted ?? this.evicted,
      lastUsed: c.lastUsed ?? this.lastUsed,
      libraryId: c.libraryId ?? this.libraryId,
      installHintClosed: c.installHintClosed ?? this.installHintClosed,
      heldTracks: c.heldTracks ?? this.heldTracks,
      heldFolders: c.heldFolders ?? this.heldFolders,
      heldPlaylists: c.heldPlaylists ?? this.heldPlaylists,
      area: c.area ?? this.area,
      recordingSource: c.recordingSource ?? this.recordingSource,
      syncProvider: c.syncProvider === undefined ? this.syncProvider : c.syncProvider,
      libraryOpen: c.libraryOpen ?? this.libraryOpen,
      closedFolders: c.closedFolders ?? this.closedFolders,
      sidebarWidth: c.sidebarWidth === undefined ? this.sidebarWidth : c.sidebarWidth,
      yearsRead: c.yearsRead ?? this.yearsRead,
      armThresholdDb: c.armThresholdDb ?? this.armThresholdDb,
      armSilenceSeconds: c.armSilenceSeconds ?? this.armSilenceSeconds,
      armKeepsOn: c.armKeepsOn ?? this.armKeepsOn,
    });
  }

  toJson(): Record<string, unknown> {
    const j: Record<string, unknown> = { deviceId: this.deviceId };
    if (this.synced) j['synced'] = true;
    if (this.cacheLimit !== DeviceSettings.defaultCacheLimit) j['cacheLimit'] = this.cacheLimit;
    if (this.keepOffline.size > 0) j['keepOffline'] = sortedList(this.keepOffline);
    if (this.evicted.size > 0) j['evicted'] = sortedList(this.evicted);
    if (this.lastUsed.size > 0) j['lastUsed'] = Object.fromEntries(this.lastUsed);
    if (this.libraryId !== null) j['libraryId'] = this.libraryId;
    if (this.installHintClosed) j['installHintClosed'] = true;
    if (this.heldTracks.size > 0) j['heldTracks'] = sortedList(this.heldTracks);
    if (this.heldFolders.size > 0) j['heldFolders'] = sortedList(this.heldFolders);
    if (this.heldPlaylists.size > 0) j['heldPlaylists'] = sortedList(this.heldPlaylists);
    if (this.area !== null) j['area'] = this.area;
    if (this.recordingSource !== null) j['recordingSource'] = this.recordingSource;
    if (this.syncProvider !== null) j['syncProvider'] = this.syncProvider;
    if (this.libraryOpen) j['libraryOpen'] = true;
    if (this.closedFolders.size > 0) j['closedFolders'] = sortedList(this.closedFolders);
    if (this.sidebarWidth !== null) j['sidebarWidth'] = this.sidebarWidth;
    if (this.yearsRead) j['yearsRead'] = true;
    if (this.armThresholdDb !== null) j['armThresholdDb'] = this.armThresholdDb;
    if (this.armSilenceSeconds !== null) j['armSilenceSeconds'] = this.armSilenceSeconds;
    if (this.armKeepsOn) j['armKeepsOn'] = true;
    return j;
  }

  static newDeviceId(random?: RandomSource): string {
    const bytes = random
      ? Array.from({ length: 8 }, () => random.nextInt(256))
      : [...crypto.getRandomValues(new Uint8Array(8))];
    return bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  /** Reads `device.json`; creates it with a new device ID if it is missing or unreadable. Unreadable cache fields fall
   *  back to their defaults, the device ID stays. */
  static async load(store: FileStore, random?: RandomSource): Promise<DeviceSettings> {
    try {
      const raw = await store.read(DeviceSettings.fileName);
      // Stryker disable next-line ConditionalExpression: no file decodes to '', which JSON.parse rejects as well
      if (raw !== null) {
        const j: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw));
        // not a map: `null` throws on the next line, any other value has no `deviceId` (caught below as well)
        const v = j as Record<string, unknown>;
        const id = v['deviceId'];
        if (typeof id === 'string' && /^[0-9a-f]{16}$/.test(id)) {
          const cacheLimit = v['cacheLimit'];
          const lastUsed = v['lastUsed'];
          const sidebarWidth = v['sidebarWidth'];
          return new DeviceSettings({
            deviceId: id,
            synced: v['synced'] === true,
            cacheLimit:
              Number.isInteger(cacheLimit) && (cacheLimit as number) > 0
                ? (cacheLimit as number)
                : DeviceSettings.defaultCacheLimit,
            keepOffline: ids(v['keepOffline']),
            evicted: ids(v['evicted']),
            lastUsed: new Map(
              typeof lastUsed === 'object' && lastUsed !== null && !Array.isArray(lastUsed)
                ? Object.entries(lastUsed).filter((e): e is [string, number] => Number.isInteger(e[1]))
                : [],
            ),
            libraryId: text(v['libraryId']),
            installHintClosed: v['installHintClosed'] === true,
            heldTracks: ids(v['heldTracks']),
            heldFolders: ids(v['heldFolders']),
            heldPlaylists: ids(v['heldPlaylists']),
            area: text(v['area']),
            recordingSource: text(v['recordingSource']),
            syncProvider: text(v['syncProvider']),
            libraryOpen: v['libraryOpen'] === true,
            closedFolders: ids(v['closedFolders']),
            sidebarWidth: (finite(sidebarWidth) ?? 0) > 0 ? (sidebarWidth as number) : null,
            yearsRead: v['yearsRead'] === true,
            armThresholdDb: finite(v['armThresholdDb']),
            armSilenceSeconds: finite(v['armSilenceSeconds']),
            armKeepsOn: v['armKeepsOn'] === true,
          });
        }
      }
    } catch {
      // unreadable: a new device ID
    }
    const d = new DeviceSettings({ deviceId: DeviceSettings.newDeviceId(random) });
    try {
      await d.save(store);
    } catch {
      // kept in memory
    }
    return d;
  }

  save(store: FileStore): Promise<void> {
    return store.write(DeviceSettings.fileName, new TextEncoder().encode(JSON.stringify(this.toJson())));
  }
}

/** A non-empty text; null for anything else. */
function text(v: unknown): string | null {
  return typeof v === 'string' && v !== '' ? v : null;
}

/** A finite number; null for anything else (JSON holds no other numbers but those read as infinity). */
function finite(v: unknown): number | null {
  return Number.isFinite(v) ? (v as number) : null;
}

function ids(v: unknown): Set<string> {
  return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
}
