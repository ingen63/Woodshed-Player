// Data model of the library (#16), as app/lib/library/track.dart. Since #36 a track is identified by the SHA-256 of
// its audio file and is stored as shared fields with stamps (stamps.ts). `Track.fromLegacyJson` reads the former
// Swift-compatible `library.json` (format 1: UUIDs in capitals, dates as seconds since 2001-01-01) for the migration
// only. Times are microseconds since 1970 (UTC), as a `DateTime` of Dart.
import {
  asBoolOrNull,
  asNumOrNull,
  asString,
  asStringOrNull,
  dartRound,
  dateFromSwift,
  toIso8601Utc,
  tryParseDartDate,
  utcMicros,
} from './dart.ts';
import { PlaybackSettings, playbackSettingsOf } from './playback-settings.ts';
import { type Json, type Values, isJsonObject } from './stamps.ts';

/** Random integers in [0, max) (`Random` of Dart). */
export interface RandomSource {
  nextInt(max: number): number;
}

/**
 * Random numbers of the platform (Web Crypto, in Node as in the browser), evenly distributed for every bound
 * (#200/AK1): values below `2^32 mod max` are drawn again, so the remaining range is a multiple of `max`.
 */
export const secureRandom: RandomSource = {
  nextInt: (max) => {
    const skip = 0x1_0000_0000 % max;
    const word = new Uint32Array(1);
    for (;;) {
      const x = crypto.getRandomValues(word)[0] as number;
      if (x >= skip) return x % max;
    }
  },
};

/** New UUID (version 4) in capitals, as `UUID().uuidString`. */
export function newUuid(random: RandomSource = secureRandom): string {
  const b = Array.from({ length: 16 }, () => random.nextInt(256));
  b[6] = ((b[6] as number) & 0x0f) | 0x40;
  b[8] = ((b[8] as number) & 0x3f) | 0x80;
  const hex = b
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return `${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20)}`;
}

/** Start and end of a loop in seconds (#37/AK4). */
export class LoopRange {
  constructor(
    readonly start: number,
    readonly end: number,
  ) {}

  toJson(): { [key: string]: Json } {
    return { start: this.start, end: this.end };
  }

  /** #116/AK6: this loop in a file trimmed to `cut` … `cut` + `length` seconds: moved by `cut`, clamped to 0 …
   *  `length`; null if it lies entirely outside (touching a bound counts as outside) or, #136, was invalid before
   *  (start at or after its end). */
  trimmed(cut: number, length: number): LoopRange | null {
    return new LoopRange(this.start - cut, this.end - cut).within(length);
  }

  /** #136: this loop clamped to 0 … `duration` (only to 0 while the duration is unknown, 0); null if nothing is left
   *  of it (start at or after its end, or not a number). */
  within(duration: number): LoopRange | null {
    const s = Math.max(0, this.start);
    const e = duration > 0 ? Math.min(duration, this.end) : this.end;
    return s < e ? new LoopRange(s, e) : null;
  }

  /** null for a deleted loop or invalid contents. */
  static fromJson(j: Json | undefined): LoopRange | null {
    if (!isJsonObject(j)) return null;
    const s = j['start'];
    const e = j['end'];
    return typeof s === 'number' && typeof e === 'number' ? new LoopRange(s, e) : null;
  }

  equals(o: unknown): boolean {
    return o instanceof LoopRange && o.start === this.start && o.end === this.end;
  }
}

export type Loops = ReadonlyMap<string, LoopRange | null>;

export interface TrackFields {
  /** SHA-256 of the audio file (64 lowercase hex digits, #36): identifies the track on every device; the same file is
   *  stored only once. */
  id: string;
  /** File name in the library's `Tracks/` folder: `<id>.<ext>`. */
  fileName: string;
  /** Original file name at the import. */
  originalFileName: string;
  title: string;
  artist: string | null;
  album: string | null;
  /** #141: year of the recording (four digits); null if unknown. */
  year: number | null;
  duration: number;
  hasArtwork: boolean;
  /** Microseconds since 1970 (UTC). */
  dateAdded: number;
  customOrder: number;
  settings: PlaybackSettings;
  /** Folder; null = «Without folder». */
  folderId: string | null;
  /** ID of the loop shown in the player (its range is settings.loopStart/loopEnd); null = no loop (#37). */
  loopId: string | null;
  /** All loops of the track by ID, null for a deleted one (#37/AK4). Each loop is a shared field of its own, so
   *  loops from several devices are merged element by element. The active one is taken from `settings` when saving. */
  loops: Loops;
  /** «Don't upload» (#37/AK5): the audio file stays on this device, the metadata are synced anyway. */
  noUpload: boolean;
}

type Optional = 'artist' | 'album' | 'year' | 'settings' | 'folderId' | 'loopId' | 'loops' | 'noUpload';

/** Changes of `copyWith`: a missing key keeps the value, null clears a field that may be null. */
export type TrackChanges = Partial<
  Pick<TrackFields, 'id' | 'fileName' | 'title' | 'duration' | 'hasArtwork' | 'customOrder' | 'settings'>
> &
  Partial<Pick<TrackFields, 'artist' | 'year' | 'folderId' | 'loopId' | 'loops' | 'noUpload'>>;

const keep = <T>(change: T | undefined, value: T): T => (change === undefined ? value : change);

export class Track implements TrackFields {
  readonly id: string;
  readonly fileName: string;
  readonly originalFileName: string;
  readonly title: string;
  readonly artist: string | null;
  readonly album: string | null;
  readonly year: number | null;
  readonly duration: number;
  readonly hasArtwork: boolean;
  readonly dateAdded: number;
  readonly customOrder: number;
  readonly settings: PlaybackSettings;
  readonly folderId: string | null;
  readonly loopId: string | null;
  readonly loops: Loops;
  readonly noUpload: boolean;

  constructor(o: Omit<TrackFields, Optional> & Partial<Pick<TrackFields, Optional>>) {
    this.id = o.id;
    this.fileName = o.fileName;
    this.originalFileName = o.originalFileName;
    this.title = o.title;
    this.artist = o.artist ?? null;
    this.album = o.album ?? null;
    this.year = o.year ?? null;
    this.duration = o.duration;
    this.hasArtwork = o.hasArtwork;
    this.dateAdded = o.dateAdded;
    this.customOrder = o.customOrder;
    this.settings = o.settings ?? PlaybackSettings.defaults;
    this.folderId = o.folderId ?? null;
    this.loopId = o.loopId ?? null;
    this.loops = o.loops ?? new Map();
    this.noUpload = o.noUpload ?? false;
  }

  /** SHA-256 of the contents; the same as `id`. */
  get contentHash(): string {
    return this.id;
  }

  copyWith(c: TrackChanges): Track {
    return new Track({
      id: c.id ?? this.id,
      fileName: c.fileName ?? this.fileName,
      originalFileName: this.originalFileName,
      title: c.title ?? this.title,
      artist: keep(c.artist, this.artist),
      album: this.album,
      year: keep(c.year, this.year),
      duration: c.duration ?? this.duration,
      hasArtwork: c.hasArtwork ?? this.hasArtwork,
      dateAdded: this.dateAdded,
      customOrder: c.customOrder ?? this.customOrder,
      settings: c.settings ?? this.settings,
      folderId: keep(c.folderId, this.folderId),
      loopId: keep(c.loopId, this.loopId),
      loops: c.loops ?? this.loops,
      noUpload: c.noUpload ?? this.noUpload,
    });
  }

  /** New playback settings from the player. Setting a loop where there was none creates a loop with a new ID from
   *  `newLoopId`; clearing it deletes the active loop (#37/AK4). #136: a loop is clamped to 0 … duration; one with
   *  nothing left (start at or after its end) counts as cleared. */
  withSettings(s: PlaybackSettings, newLoopId: () => string): Track {
    // no loop end (0) leaves nothing of the range either
    const range = new LoopRange(s.loopStart, s.loopEnd).within(this.duration);
    if (range !== null) {
      s = s.copyWith({ loopStart: range.start, loopEnd: range.end });
    } else if (s.loopEnd > 0) {
      s = s.copyWith({ loopEnabled: false, loopStart: 0, loopEnd: 0 });
    }
    if (range !== null && this.loopId === null) {
      const id = newLoopId();
      return this.copyWith({
        settings: s,
        loopId: id,
        loops: new Map([...this.loops, [id, new LoopRange(s.loopStart, s.loopEnd)]]),
      });
    }
    if (range === null && this.loopId !== null) {
      return this.copyWith({ settings: s, loopId: null, loops: new Map([...this.loops, [this.loopId, null]]) });
    }
    return this.copyWith({ settings: s });
  }

  /** #116/AK5, AK6: the same track after its file was trimmed to `start` … `start` + `duration` seconds and stored as
   *  `fileName` under the new `id`. Title, artist, folder, order, tempo and the other settings stay; every loop moves
   *  by `start` so it marks the same passage, is clamped to the new length if it reaches outside it and is dropped if
   *  it lies outside entirely. A dropped active loop switches the loop off. */
  trimmed(o: { id: string; fileName: string; start: number; duration: number; hasArtwork: boolean }): Track {
    const moved = new Map<string, LoopRange | null>();
    for (const [k, r] of this.loops) {
      const t = r?.trimmed(o.start, o.duration) ?? null;
      if (t !== null) moved.set(k, t);
    }
    let s = this.settings;
    let active = this.loopId;
    if (active !== null) {
      const r = new LoopRange(s.loopStart, s.loopEnd).trimmed(o.start, o.duration);
      if (r === null) {
        moved.delete(active);
        active = null;
        s = s.copyWith({ loopEnabled: false, loopStart: 0, loopEnd: 0 });
      } else {
        moved.set(active, r);
        s = s.copyWith({ loopStart: r.start, loopEnd: r.end });
      }
    } else {
      s = s.copyWith({ loopStart: 0, loopEnd: 0 });
    }
    return new Track({
      ...this.#fields(),
      id: o.id,
      fileName: o.fileName,
      duration: o.duration,
      hasArtwork: o.hasArtwork,
      settings: s,
      loopId: active,
      loops: moved,
    });
  }

  #fields(): TrackFields {
    return {
      id: this.id,
      fileName: this.fileName,
      originalFileName: this.originalFileName,
      title: this.title,
      artist: this.artist,
      album: this.album,
      year: this.year,
      duration: this.duration,
      hasArtwork: this.hasArtwork,
      dateAdded: this.dateAdded,
      customOrder: this.customOrder,
      settings: this.settings,
      folderId: this.folderId,
      loopId: this.loopId,
      loops: this.loops,
      noUpload: this.noUpload,
    };
  }

  /** Entry of the former `library.json` (format 1, Swift app); `id` is still the UUID there. Its loop gets the fixed
   *  ID «0». */
  static fromLegacyJson(j: { readonly [key: string]: Json }): Track {
    const fileName = asString(j['fileName']);
    const t = new Track({
      id: asString(j['id']).toUpperCase(),
      fileName,
      originalFileName: asStringOrNull(j['originalFileName']) ?? fileName,
      title: asString(j['title']),
      artist: asStringOrNull(j['artist']),
      album: asStringOrNull(j['album']),
      duration: asNumOrNull(j['duration']) ?? 0,
      hasArtwork: asBoolOrNull(j['hasArtwork']) ?? false,
      dateAdded: dateFromSwift(asNumOrNull(j['dateAdded']) ?? 0),
      customOrder: Math.trunc(asNumOrNull(j['customOrder']) ?? 0),
      settings: playbackSettingsOf(j['settings']),
      folderId: asStringOrNull(j['folderID'])?.toUpperCase() ?? null,
    });
    const s = t.settings;
    return s.loopEnd > 0
      ? t.copyWith({ loopId: '0', loops: new Map([['0', new LoopRange(s.loopStart, s.loopEnd)]]) })
      : t;
  }

  /** Prefix of the loop fields: `loops.<id>` = `{start, end}` or null (deleted). */
  static readonly loopPrefix = 'loops.';

  /** Shared fields (#36/AK5), each stamped on its own. Every loop is one field `loops.<id>` with start and end, so
   *  merging never mixes the boundaries of two devices but keeps loops from both (#37/AK4). */
  toShared(): Map<string, Json> {
    const s = this.settings;
    const m = new Map<string, Json>([
      ['fileName', this.fileName],
      ['originalFileName', this.originalFileName],
      ['title', this.title],
      ['artist', this.artist],
      ['album', this.album],
    ]);
    // #141: only once known. An unknown year stamped as null would win over a year another device read earlier, and
    // every track would be stamped anew on the first save.
    if (this.year !== null) m.set('year', this.year);
    m.set('duration', this.duration);
    m.set('hasArtwork', this.hasArtwork);
    m.set('dateAdded', toIso8601Utc(this.dateAdded));
    m.set('customOrder', this.customOrder);
    m.set('folderId', this.folderId);
    m.set('speedEnabled', s.speedEnabled);
    m.set('speed', s.speed);
    m.set('loopEnabled', s.loopEnabled);
    m.set('activeLoop', this.loopId);
    for (const [k, r] of this.loops) m.set(`${Track.loopPrefix}${k}`, r?.toJson() ?? null);
    if (this.loopId !== null)
      m.set(`${Track.loopPrefix}${this.loopId}`, new LoopRange(s.loopStart, s.loopEnd).toJson());
    m.set('noUpload', this.noUpload);
    m.set('rampEnabled', s.rampEnabled);
    m.set('rampStart', s.rampStart);
    m.set('rampTarget', s.rampTarget);
    m.set('rampStep', s.rampStep);
    m.set('rampPasses', s.rampPasses);
    return m;
  }

  static fromShared(id: string, v: Values): Track {
    const d = (x: Json | undefined, fallback: number) => (typeof x === 'number' ? x : fallback);
    const i = (x: Json | undefined) => (typeof x === 'number' ? dartRound(x) : null);
    const loops = new Map<string, LoopRange | null>();
    for (const [k, x] of v) {
      if (k.startsWith(Track.loopPrefix)) loops.set(k.substring(Track.loopPrefix.length), LoopRange.fromJson(x));
    }
    let loopId = asStringOrNull(v.get('activeLoop'));
    let loopEnabled = asBoolOrNull(v.get('loopEnabled')) ?? false;
    const old = v.get('loop');
    if (!v.has('activeLoop') && isJsonObject(old)) {
      // Format 2 before #37: one loop {enabled, start, end}; it gets the fixed ID «0» on every device.
      loopEnabled = asBoolOrNull(old['enabled']) ?? false;
      const r = LoopRange.fromJson(old);
      if (r !== null) {
        loopId = '0';
        loops.set('0', r);
      }
    }
    // Stryker disable next-line ConditionalExpression: `loops` has no null key, so null finds nothing either way
    const active = loopId === null ? null : (loops.get(loopId) ?? null);
    if (active === null) loopId = null; // deleted on another device
    const fileName = asString(v.get('fileName'));
    const year = v.get('year');
    return new Track({
      id,
      fileName,
      originalFileName: asStringOrNull(v.get('originalFileName')) ?? fileName,
      title: asStringOrNull(v.get('title')) ?? '',
      artist: asStringOrNull(v.get('artist')),
      album: asStringOrNull(v.get('album')),
      year: Number.isInteger(year) && (year as number) > 0 && (year as number) <= 9999 ? (year as number) : null,
      duration: d(v.get('duration'), 0),
      hasArtwork: asBoolOrNull(v.get('hasArtwork')) ?? false,
      // Stryker disable next-line StringLiteral: any text that is no date gives the same fallback
      dateAdded: tryParseDartDate(asStringOrNull(v.get('dateAdded')) ?? '') ?? utcMicros(2001),
      customOrder: i(v.get('customOrder')) ?? 0,
      folderId: asStringOrNull(v.get('folderId')),
      loopId,
      loops,
      noUpload: asBoolOrNull(v.get('noUpload')) ?? false,
      settings: new PlaybackSettings({
        speedEnabled: asBoolOrNull(v.get('speedEnabled')) ?? false,
        speed: d(v.get('speed'), 1),
        loopEnabled,
        loopStart: active?.start ?? 0,
        loopEnd: active?.end ?? 0,
      }).copyWith({
        rampEnabled: asBoolOrNull(v.get('rampEnabled')),
        rampStart: i(v.get('rampStart')),
        rampTarget: i(v.get('rampTarget')),
        rampStep: i(v.get('rampStep')),
        rampPasses: i(v.get('rampPasses')),
      }),
    });
  }
}

/** Folder of the library (`TrackFolder` in Swift). #146: folders nest; `parentId` names the folder this one lies in,
 *  null for the top level. */
export class TrackFolder {
  readonly id: string;
  readonly name: string;
  /** «Sync» (#37/AK5): the audio files of its tracks go to the cloud; off keeps them on this device, the metadata are
   *  synced anyway. */
  readonly sync: boolean;
  /** #146: the folder this one lies in; null: top level. */
  readonly parentId: string | null;

  constructor(o: { id: string; name: string; sync?: boolean | null; parentId?: string | null }) {
    this.id = o.id;
    this.name = o.name;
    this.sync = o.sync ?? true;
    this.parentId = o.parentId ?? null;
  }

  copyWith(c: { name?: string; sync?: boolean; parentId?: string | null }): TrackFolder {
    return new TrackFolder({
      id: this.id,
      name: c.name ?? this.name,
      sync: c.sync ?? this.sync,
      parentId: keep(c.parentId, this.parentId),
    });
  }

  /** Entry of the former `library.json` (format 1). */
  static fromLegacyJson(j: { readonly [key: string]: Json }): TrackFolder {
    return new TrackFolder({ id: asString(j['id']).toUpperCase(), name: asStringOrNull(j['name']) ?? '' });
  }

  /** #146: the shared field holding `parentId`. */
  static readonly parentField = 'parent';

  /** Shared fields (#36/AK5). #146: `parent` only for a subfolder, so a library without subfolders is written as
   *  before. */
  toShared(): Map<string, Json> {
    const m = new Map<string, Json>([
      ['name', this.name],
      ['sync', this.sync],
    ]);
    if (this.parentId !== null) m.set(TrackFolder.parentField, this.parentId);
    return m;
  }

  static fromShared(id: string, v: Values): TrackFolder {
    return new TrackFolder({
      id,
      name: asStringOrNull(v.get('name')) ?? '',
      sync: asBoolOrNull(v.get('sync')),
      parentId: asStringOrNull(v.get(TrackFolder.parentField)),
    });
  }
}

/** Playlist (#114): a named list of tracks in its own order. A track may stand in several playlists and several
 *  times in one; `entries` hold track IDs, the audio file exists once. Shared playlists are synced like folders; one
 *  «only on this device» (`shared` false) stays on the device that chose it. */
export class Playlist {
  readonly id: string;
  readonly name: string;
  /** «On all devices» (#114/AK9); new playlists are shared. */
  readonly shared: boolean;
  /** Track IDs in playing order, possibly repeated; may name tracks deleted on another device, which the library
   *  leaves out. */
  readonly entries: readonly string[];

  constructor(o: { id: string; name: string; shared?: boolean | null; entries?: readonly string[] }) {
    this.id = o.id;
    this.name = o.name;
    this.shared = o.shared ?? true;
    this.entries = o.entries ?? [];
  }

  copyWith(c: { name?: string; shared?: boolean; entries?: readonly string[] }): Playlist {
    return new Playlist({
      id: this.id,
      name: c.name ?? this.name,
      shared: c.shared ?? this.shared,
      entries: c.entries ?? this.entries,
    });
  }

  /** Shared fields; `entries` is one field, so a sync takes the newer order as a whole. */
  toShared(): Map<string, Json> {
    return new Map<string, Json>([
      ['name', this.name],
      ['shared', this.shared],
      ['entries', [...this.entries]],
    ]);
  }

  /** Throws on values of the wrong type (a damaged file), like the other records. */
  static fromShared(id: string, v: Values): Playlist {
    const entries = v.get('entries');
    // Stryker disable next-line ConditionalExpression,CallExpression,StringLiteral: any other value fails at `map` as
    // well, and the message is never shown (the library reports the file as damaged)
    if (entries != null && !Array.isArray(entries)) throw new TypeError('not a List');
    return new Playlist({
      id,
      name: asStringOrNull(v.get('name')) ?? '',
      shared: asBoolOrNull(v.get('shared')),
      entries: ((entries ?? []) as readonly Json[]).map(asString),
    });
  }
}

/** #124: what a playlist is sorted by once, from the menu; the result becomes its own order. */
export type PlaylistSortKey = 'title' | 'artist' | 'duration' | 'dateAdded';

/** Sort order of the library; the UI names it in the user's language (#43). */
export type TrackSortOrder = 'alphabetical' | 'dateAdded' | 'custom';

export const TrackSortOrder = {
  values: ['alphabetical', 'dateAdded', 'custom'] as const,
  parse(s: unknown): TrackSortOrder {
    return TrackSortOrder.values.find((v) => v === s) ?? 'dateAdded';
  },
};

/** Light or dark appearance of the app (#31); `system` follows the platform setting. */
export type Appearance = 'system' | 'light' | 'dark';

export const Appearance = {
  values: ['system', 'light', 'dark'] as const,
  /** #149/AK1: the appearance without a saved choice (first start, new library); before #149 `system`. */
  standard: 'dark' as Appearance,
  /** #149/AK2: missing, unknown or wrongly typed values mean `standard`. A saved `system` stays (#149/AK4). */
  parse(s: unknown): Appearance {
    return Appearance.values.find((v) => v === s) ?? Appearance.standard;
  },
};
