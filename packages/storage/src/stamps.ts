// Data model for merging changes from several devices (#36, plan W4), as app/lib/library/stamps.dart: every shared
// field carries a hybrid logical clock stamp (time, counter, device ID); per field the higher stamp wins. Deleted
// tracks and folders stay as tombstones for 90 days; after that the newest removed deletion is kept as the purge
// horizon, so a device offline for longer cannot bring them back (#98). Pure, without I/O.
//
// Numbers are JavaScript numbers, as in the web app of Flutter; only the tie-break of equal stamps writes them as
// the Dart VM does, so that the desktop apps of both kinds choose the same value.
import { FormatError, dartDoubleString, parseDartInt } from './dart.ts';

/** A JSON value as `JSON.parse` gives it. */
export type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };

/** A JSON object (`Map` of Dart): not null, not a list. */
export function isJsonObject(v: unknown): v is { readonly [key: string]: Json } {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Hybrid logical clock stamp: wall time in milliseconds, a counter for events within the same millisecond (or while
 *  the clock lags behind a stamp already seen), and the ID of the device that made the change. Ordered by time, then
 *  counter, then device ID, so two stamps are never equal across devices. */
export class Hlc {
  constructor(
    readonly millis: number,
    readonly counter: number,
    readonly device: string,
  ) {}

  /** Largest time of a stamp (that of a Dart `DateTime`), largest counter. */
  static readonly maxMillis = 8640000000000000;
  static readonly maxCounter = 0x7fffffff;

  get time(): Date {
    return new Date(this.millis);
  }

  compareTo(o: Hlc): number {
    // Stryker disable next-line EqualityOperator: the times differ here
    if (this.millis !== o.millis) return this.millis < o.millis ? -1 : 1;
    // Stryker disable next-line EqualityOperator: the counters differ here
    if (this.counter !== o.counter) return this.counter < o.counter ? -1 : 1;
    return this.device < o.device ? -1 : this.device > o.device ? 1 : 0;
  }

  gt(o: Hlc): boolean {
    return this.compareTo(o) > 0;
  }

  lt(o: Hlc): boolean {
    return this.compareTo(o) < 0;
  }

  equals(o: Hlc | null | undefined): boolean {
    return o != null && this.compareTo(o) === 0;
  }

  /** «millis-counter-device», e.g. `1763560000000-0-3f2a9c1e5b7d4a60`. */
  toString(): string {
    return `${this.millis}-${this.counter}-${this.device}`;
  }

  static parse(s: string): Hlc {
    const a = s.indexOf('-');
    const b = s.indexOf('-', a + 1);
    if (a <= 0 || b <= a + 1 || b === s.length - 1) throw new FormatError(`Invalid stamp: ${s}`);
    const millis = parseDartInt(s.substring(0, a));
    const counter = parseDartInt(s.substring(a + 1, b));
    // #10/AK7: only times a DateTime can hold and counters exact in JavaScript (web app).
    if (millis > Hlc.maxMillis || counter > Hlc.maxCounter) throw new FormatError(`Stamp out of range: ${s}`);
    return new Hlc(millis, counter, s.substring(b + 1));
  }

  static maxOf(stamps: Iterable<Hlc | null | undefined>): Hlc | null {
    let m: Hlc | null = null;
    for (const s of stamps) if (s != null && (m === null || s.gt(m))) m = s;
    return m;
  }
}

/** Issues stamps for this device. Every new stamp is higher than all stamps issued or `observe`d before, even if the
 *  wall clock goes backwards. */
export class HlcClock {
  #last: Hlc | null = null;

  constructor(
    readonly device: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  tick(): Hlc {
    const wall = this.now().getTime();
    const last = this.#last;
    this.#last =
      last === null || wall > last.millis
        ? new Hlc(wall, 0, this.device)
        : new Hlc(last.millis, last.counter + 1, this.device);
    return this.#last;
  }

  /** Takes note of a stamp from the file or another device. */
  observe(h: Hlc | null | undefined): void {
    if (h == null) return;
    const last = this.#last;
    // Stryker disable next-line EqualityOperator: an equal stamp gives the same `#last` again (it carries this device)
    if (last === null || h.millis > last.millis || (h.millis === last.millis && h.counter > last.counter)) {
      this.#last = new Hlc(h.millis, h.counter, this.device);
    }
  }
}

/** Deep equality of JSON values. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => sameJson(v, b[i]));
  }
  if (isJsonObject(a) && isJsonObject(b)) {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && sameJson(a[k], b[k]));
  }
  return a === b;
}

/** #10 (found by the random tests): JSON allows numbers beyond the range of a double (`1e400`), which are read as
 *  infinity; such a value could be read but never written again. A file containing one is damaged. */
export function isFiniteJson(v: unknown): boolean {
  if (typeof v === 'number') return Number.isFinite(v);
  if (Array.isArray(v)) return v.every(isFiniteJson);
  if (isJsonObject(v)) return Object.values(v).every(isFiniteJson);
  return true;
}

/** JSON with sorted keys and numbers as doubles of the Dart VM, used only to break ties deterministically. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (isJsonObject(v)) {
    const keys = Object.keys(v).sort();
    const fields = keys.map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`);
    // Stryker disable next-line StringLiteral: a value in an object is followed by «,"» or «}» in both texts, so the
    // separator never decides the order
    const body = fields.join(',');
    return `{${body}}`;
  }
  if (typeof v === 'number') return dartDoubleString(v);
  return JSON.stringify(v);
}

export type Values = ReadonlyMap<string, Json>;
export type Stamps = ReadonlyMap<string, Hlc>;

/** One track, folder or the shared settings: field values, a stamp per field and, once deleted, the stamp of the
 *  deletion. A record is alive if it was never deleted or a field changed after the deletion. */
export class StampedRecord {
  constructor(
    readonly values: Values,
    readonly stamps: Stamps,
    readonly deleted: Hlc | null = null,
  ) {}

  static readonly empty = new StampedRecord(new Map(), new Map());

  /** New record whose fields all carry `stamp`. */
  static create(values: Values, stamp: Hlc): StampedRecord {
    return new StampedRecord(new Map(values), new Map([...values.keys()].map((k) => [k, stamp])));
  }

  /** Highest field stamp. */
  get latest(): Hlc | null {
    return Hlc.maxOf(this.stamps.values());
  }

  get alive(): boolean {
    const d = this.deleted;
    if (d === null) return true;
    const l = this.latest;
    return l !== null && l.gt(d);
  }

  /** Stamps every field whose value differs from `current` with `stamp`. A deleted record is revived with all fields
   *  stamped. Returns this record if nothing changed. */
  update(current: Values, stamp: Hlc): StampedRecord {
    if (!this.alive) {
      return new StampedRecord(new Map(current), new Map([...current.keys()].map((k) => [k, stamp])), this.deleted);
    }
    const changed = [...current.keys()].filter(
      (k) => !this.values.has(k) || !sameJson(this.values.get(k), current.get(k)),
    );
    if (changed.length === 0) return this;
    const values = new Map(this.values);
    const stamps = new Map(this.stamps);
    for (const k of changed) {
      values.set(k, current.get(k) as Json);
      stamps.set(k, stamp);
    }
    return new StampedRecord(values, stamps, this.deleted);
  }

  /** Every field stamped anew with `stamp`, values and deletion unchanged (#104). */
  restamp(stamp: Hlc): StampedRecord {
    return new StampedRecord(this.values, new Map([...this.stamps.keys()].map((k) => [k, stamp])), this.deleted);
  }

  /** Marks the record deleted; its values stay so that a newer change elsewhere can revive it. */
  delete(stamp: Hlc): StampedRecord {
    return new StampedRecord(this.values, this.stamps, stamp);
  }

  /** Field by field the value with the higher stamp; the later deletion. Commutative, associative and idempotent. */
  merge(o: StampedRecord): StampedRecord {
    const values = new Map<string, Json>();
    const stamps = new Map<string, Hlc>();
    for (const k of new Set([...this.stamps.keys(), ...o.stamps.keys()])) {
      const a = this.stamps.get(k);
      const b = o.stamps.get(k);
      let takeOther: boolean;
      if (a === undefined || b === undefined) {
        takeOther = a === undefined;
      } else if (!a.equals(b)) {
        takeOther = b.gt(a);
      } else {
        // Same stamp, so normally the same value; otherwise choose deterministically.
        takeOther = canonical(o.values.get(k) ?? null) > canonical(this.values.get(k) ?? null);
      }
      values.set(k, (takeOther ? o.values.get(k) : this.values.get(k)) ?? null);
      stamps.set(k, (takeOther ? b : a) as Hlc);
    }
    return new StampedRecord(values, stamps, Hlc.maxOf([this.deleted, o.deleted]));
  }

  toJson(): { [key: string]: Json } {
    return {
      values: Object.fromEntries(this.values),
      stamps: Object.fromEntries([...this.stamps].map(([k, v]) => [k, v.toString()])),
      ...(this.deleted === null ? {} : { deleted: this.deleted.toString() }),
    };
  }

  static fromJson(j: { readonly [key: string]: Json }): StampedRecord {
    const values = new Map(Object.entries(asObject(j['values'])));
    const stamps = new Map(Object.entries(asObject(j['stamps'])).map(([k, v]) => [k, Hlc.parse(asString(v))]));
    for (const k of values.keys()) if (!stamps.has(k)) throw new FormatError('Field without stamp');
    const d = j['deleted'];
    return new StampedRecord(values, stamps, typeof d === 'string' ? Hlc.parse(d) : null);
  }
}

/** `m as Map? ?? const {}` of Dart: an object, nothing for null, an error for anything else. */
function asObject(m: Json | undefined): { readonly [key: string]: Json } {
  if (m === undefined || m === null) return {};
  if (!isJsonObject(m)) throw new TypeError('not a map');
  return m;
}

function asString(v: Json): string {
  if (typeof v !== 'string') throw new TypeError('not a string');
  return v;
}

export type Records = ReadonlyMap<string, StampedRecord>;

/** Keys of tracks, folders and playlists. */
export interface RecordKeys {
  tracks: Set<string>;
  folders: Set<string>;
  playlists: Set<string>;
}

const DAY = 24 * 60 * 60 * 1000;

/** Contents of `library.json` from format version 2 on: tracks (key = SHA-256 of the audio file), folders,
 *  playlists (#114, optional, so older apps of format 2 read the file and ignore them) and the shared settings, each
 *  with stamps. Device-local data never goes in here (see DeviceSettings). */
export class SharedState {
  readonly tracks: Records;
  readonly folders: Records;
  /** #114: playlists by ID (UUID); merged like folders. */
  readonly playlists: Records;
  readonly settings: StampedRecord;
  /** Purge horizon (#98): the newest deletion whose tombstone `purge` removed; null if none was removed yet. A record
   *  deleted and purged here was last changed before this stamp. So a record the other side of a `merge` does not
   *  know may be one deleted here: it is deleted at this stamp, which kills it if it was last changed before (a
   *  device offline for longer than the tombstones). Records changed later (a new import) stay alive. */
  readonly purged: Hlc | null;

  constructor(
    o: {
      tracks?: Records;
      folders?: Records;
      playlists?: Records;
      settings?: StampedRecord;
      purged?: Hlc | null;
    } = {},
  ) {
    this.tracks = o.tracks ?? new Map();
    this.folders = o.folders ?? new Map();
    this.playlists = o.playlists ?? new Map();
    this.settings = o.settings ?? StampedRecord.empty;
    this.purged = o.purged ?? null;
  }

  static readonly empty = new SharedState();

  /** Version of the file format written by this app; 1 is the former Swift-compatible `library.json`. */
  static readonly formatVersion = 2;

  /** Tombstones are removed after this time (milliseconds). */
  static readonly tombstoneLifetime = 90 * DAY;

  #all(): StampedRecord[] {
    return [...this.tracks.values(), ...this.folders.values(), ...this.playlists.values()];
  }

  get latest(): Hlc | null {
    return Hlc.maxOf([...this.#all(), this.settings].flatMap((r) => [r.latest, r.deleted]));
  }

  copyWith(o: { tracks?: Records; folders?: Records; playlists?: Records; settings?: StampedRecord; purged?: Hlc }) {
    return new SharedState({
      tracks: o.tracks ?? this.tracks,
      folders: o.folders ?? this.folders,
      playlists: o.playlists ?? this.playlists,
      settings: o.settings ?? this.settings,
      purged: o.purged ?? this.purged,
    });
  }

  /** Merges record by record. A record only one side knows is merged with a tombstone at the other side's purge
   *  horizon (#98): a record last changed before the horizon may have been deleted there and is dead afterwards, a
   *  later one stays alive. The result keeps the higher horizon. Being a merge of records throughout, it is
   *  commutative, associative and idempotent. */
  merge(o: SharedState): SharedState {
    const against = (r: StampedRecord, horizon: Hlc | null) => {
      const d = Hlc.maxOf([r.deleted, horizon]);
      // Stryker disable next-line ConditionalExpression: a copy with the same deletion is the same record
      return d === r.deleted ? r : new StampedRecord(r.values, r.stamps, d);
    };
    const both = (a: Records, b: Records): Records =>
      new Map(
        [...new Set([...a.keys(), ...b.keys()])].map((k) => {
          const x = a.get(k);
          const y = b.get(k);
          const r =
            x === undefined
              ? against(y as StampedRecord, this.purged)
              : y === undefined
                ? against(x, o.purged)
                : x.merge(y);
          return [k, r];
        }),
      );
    return new SharedState({
      tracks: both(this.tracks, o.tracks),
      folders: both(this.folders, o.folders),
      playlists: both(this.playlists, o.playlists),
      settings: this.settings.merge(o.settings),
      purged: Hlc.maxOf([this.purged, o.purged]),
    });
  }

  /** #104: prepares the state of a device that has never synced for its first merge with `remote`; the purge horizon
   *  applies only between devices that have synced before. This device's own horizon only concerns records it never
   *  shared, so it is dropped. Its alive records that `remote` does not know and whose horizon would kill are stamped
   *  anew with `stamp`, which must be higher than every stamp and the horizon of `remote`. Records `remote` knows,
   *  even as tombstones, are left as they are. `merge` itself stays unchanged. */
  beforeFirstSync(remote: SharedState, stamp: Hlc): SharedState {
    const lost = this.lostTo(remote);
    return new SharedState({
      tracks: restamped(this.tracks, lost.tracks, stamp),
      folders: restamped(this.folders, lost.folders, stamp),
      playlists: restamped(this.playlists, lost.playlists, stamp),
      settings: this.settings,
    });
  }

  /** #104, #107: keys of the alive tracks, folders and playlists (#114) of this state that a `merge` with `remote`
   *  would kill by the purge horizon of `remote`: `remote` does not know them and they were last changed before the
   *  horizon. */
  lostTo(remote: SharedState): RecordKeys {
    const h = remote.purged;
    const lost = (mine: Records, theirs: Records) => {
      const keys = new Set<string>();
      if (h === null) return keys;
      for (const [k, r] of mine) {
        const l = r.latest;
        if (l !== null && r.alive && !theirs.has(k) && !l.gt(h)) keys.add(k);
      }
      return keys;
    };
    return {
      tracks: lost(this.tracks, remote.tracks),
      folders: lost(this.folders, remote.folders),
      playlists: lost(this.playlists, remote.playlists),
    };
  }

  /** #107 «Keep»: these tracks, folders and playlists stamped anew with `stamp`, so the purge horizon no longer
   *  applies to them and they reach the other devices. */
  restamp(tracks: Set<string>, folders: Set<string>, stamp: Hlc, playlists: Set<string> = new Set()): SharedState {
    return this.copyWith({
      tracks: restamped(this.tracks, tracks, stamp),
      folders: restamped(this.folders, folders, stamp),
      playlists: restamped(this.playlists, playlists, stamp),
    });
  }

  /** Some stamp, deletion or the horizon comes from a device other than `device`: this state has been merged with
   *  another one (#104, for `device.json` files written before the flag existed). */
  stampedByOthers(device: string): boolean {
    return [this.purged, ...[...this.#all(), this.settings].flatMap((r) => [...r.stamps.values(), r.deleted])].some(
      (h) => h !== null && h.device !== device,
    );
  }

  /** Removes tombstones whose deletion is older than `tombstoneLifetime` and moves the purge horizon up to the newest
   *  deletion removed (#98). */
  purge(now: Date): SharedState {
    const limit = now.getTime() - SharedState.tombstoneLifetime;
    const keep = (r: StampedRecord) => r.alive || (r.deleted as Hlc).millis >= limit;
    const kept = (m: Records): Records => new Map([...m].filter(([, r]) => keep(r)));
    return new SharedState({
      tracks: kept(this.tracks),
      folders: kept(this.folders),
      playlists: kept(this.playlists),
      settings: this.settings,
      purged: Hlc.maxOf([this.purged, ...this.#all().map((r) => (keep(r) ? null : r.deleted))]),
    });
  }

  toJson(): { [key: string]: Json } {
    const records = (m: Records) => Object.fromEntries([...m].map(([k, r]) => [k, r.toJson()]));
    return {
      formatVersion: SharedState.formatVersion,
      ...(this.purged === null ? {} : { purged: this.purged.toString() }),
      settings: this.settings.toJson(),
      folders: records(this.folders),
      ...(this.playlists.size === 0 ? {} : { playlists: records(this.playlists) }),
      tracks: records(this.tracks),
    };
  }

  /** Reads format version 2; throws if the contents are invalid. */
  static fromJson(j: { readonly [key: string]: Json }): SharedState {
    const records = (m: Json | undefined): Records =>
      new Map(
        Object.entries(asObject(m)).map(([k, v]) => {
          if (!isJsonObject(v)) throw new TypeError('not a map');
          return [k, StampedRecord.fromJson(v)];
        }),
      );
    const settings = j['settings'];
    const purged = j['purged'];
    return new SharedState({
      tracks: records(j['tracks']),
      folders: records(j['folders']),
      playlists: records(j['playlists']),
      settings: isJsonObject(settings) ? StampedRecord.fromJson(settings) : StampedRecord.empty,
      purged: typeof purged === 'string' ? Hlc.parse(purged) : null,
    });
  }
}

function restamped(records: Records, keys: Set<string>, stamp: Hlc): Records {
  return new Map([...records].map(([k, r]) => [k, keys.has(k) ? r.restamp(stamp) : r]));
}
