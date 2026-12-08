// Behaviour of the Dart core library that the ported modules rely on (docs/UMBAUPLAN-TAURI.md, M6: no behaviour
// change): `String.trim`, `int.parse` and how the Dart VM writes a double in JSON.

/** Dart's `FormatException`. */
export class FormatError extends Error {
  override name = 'FormatError';
}

/** `String.trim` of Dart: as the one of JavaScript, and NEL (U+0085) is whitespace as well. */
export function dartTrim(s: string): string {
  // A loop instead of a regular expression, so the time stays linear (#200/AK2).
  const blank = (i: number): boolean => s.charCodeAt(i) === 0x85 || s.charAt(i).trim() === '';
  let start = 0;
  let end = s.length;
  // Stryker disable next-line EqualityOperator: one step past the edge only swaps the bounds, and slice gives '' as well
  while (start < end && blank(start)) start++;
  // Stryker disable next-line EqualityOperator: one step past the edge only swaps the bounds, and slice gives '' as well
  while (end > start && blank(end - 1)) end--;
  return s.slice(start, end);
}

/** `int.parse` of Dart without radix: whitespace around, a sign, decimal digits or `0x` with hex digits; throws
 *  [FormatError] otherwise. Within the range JavaScript holds exactly. */
export function parseDartInt(source: string): number {
  const m = /^([+-]?)(?:0[xX]([0-9a-fA-F]+)|([0-9]+))$/.exec(dartTrim(source));
  if (m === null) throw new FormatError(`Invalid number: ${source}`);
  const [, sign, hex, dec] = m;
  const v = hex === undefined ? Number(dec) : Number.parseInt(hex, 16);
  return sign === '-' ? -v : v;
}

/** `double.toString` of the Dart VM (also what `jsonEncode` writes): as JavaScript, but a whole number below 1e21
 *  keeps `.0`, and -0 is `-0.0`. */
export function dartDoubleString(n: number): string {
  if (Object.is(n, -0)) return '-0.0';
  const s = String(n);
  return Number.isInteger(n) && Math.abs(n) < 1e21 ? `${s}.0` : s;
}

/** `round` of Dart: halves away from zero. */
export function dartRound(x: number): number {
  return Math.sign(x) * Math.round(Math.abs(x));
}

/** `clamp` of Dart for numbers. */
export function clamp(x: number, lo: number, hi: number): number {
  return Math.min(Math.max(x, lo), hi);
}

// --- casts of Dart (`as String?` …): null passes, a value of another type throws as in Dart

export function asString(v: unknown): string {
  if (typeof v !== 'string') throw new TypeError('not a String');
  return v;
}

export function asStringOrNull(v: unknown): string | null {
  return v == null ? null : asString(v);
}

export function asBoolOrNull(v: unknown): boolean | null {
  if (v == null) return null;
  if (typeof v !== 'boolean') throw new TypeError('not a bool');
  return v;
}

export function asNumOrNull(v: unknown): number | null {
  if (v == null) return null;
  if (typeof v !== 'number') throw new TypeError('not a num');
  return v;
}

// --- DateTime of Dart, as microseconds since 1970-01-01 UTC

/** Largest time of a Dart `DateTime` in microseconds (either side of 1970). */
const MAX_MICROS = 8640000000000000 * 1000;

const pad = (n: number, width: number) => String(n).padStart(width, '0');

/** Microseconds of this UTC time; months, days and so on may overflow as in Dart. */
export function utcMicros(year: number, month = 1, day = 1, hour = 0, minute = 0, second = 0, ms = 0, us = 0): number {
  const d = new Date(0);
  d.setUTCFullYear(year, month - 1, day);
  d.setUTCHours(hour, minute, second, ms);
  return d.getTime() * 1000 + us;
}

/** `toIso8601String` of a UTC `DateTime`. */
export function toIso8601Utc(micros: number): string {
  const ms = Math.floor(micros / 1000);
  const us = micros - ms * 1000;
  const d = new Date(ms);
  const year = d.getUTCFullYear();
  const abs = Math.abs(year);
  const y =
    year >= -9999 && year <= 9999
      ? `${year < 0 ? '-' : ''}${pad(abs, 4)}`
      : // Stryker disable next-line EqualityOperator: beyond ±9999 the year is never 0
        `${year < 0 ? '-' : '+'}${pad(abs, 6)}`;
  return (
    `${y}-${pad(d.getUTCMonth() + 1, 2)}-${pad(d.getUTCDate(), 2)}T${pad(d.getUTCHours(), 2)}:` +
    `${pad(d.getUTCMinutes(), 2)}:${pad(d.getUTCSeconds(), 2)}.${pad(d.getUTCMilliseconds(), 3)}` +
    `${us === 0 ? '' : pad(us, 3)}Z`
  );
}

const DATE_FORMAT =
  /^([+-]?\d{4,6})-?(\d\d)-?(\d\d)(?:[ T](\d\d)(?::?(\d\d)(?::?(\d\d)(?:[.,](\d+))?)?)?( ?[zZ]| ?([-+])(\d\d)(?::?(\d\d))?)?)?$/;

/** `DateTime.tryParse` of Dart, as microseconds since 1970 (UTC); null for an invalid text or a time out of range.
 *  Without a time zone the text is local time, as in Dart. */
export function tryParseDartDate(s: string): number | null {
  const m = DATE_FORMAT.exec(s);
  if (m === null) return null;
  const n = (g: string | undefined) => (g === undefined ? 0 : Number(g));
  const fraction = (m[7] ?? '').padEnd(6, '0').slice(0, 6);
  const sub = Number(fraction);
  let minute = n(m[5]);
  // without an offset both groups are 0
  minute -= (m[9] === '-' ? -1 : 1) * (n(m[11]) + 60 * n(m[10]));
  const fields = [Number(m[1]), n(m[2]), n(m[3]), n(m[4]), minute, n(m[6]), Math.floor(sub / 1000)] as const;
  let micros: number;
  if (m[8] === undefined) {
    const d = new Date(2000, 0, 1);
    d.setFullYear(fields[0], fields[1] - 1, fields[2]);
    d.setHours(fields[3], fields[4], fields[5], fields[6]);
    micros = d.getTime() * 1000 + (sub % 1000);
  } else {
    micros = utcMicros(...fields, sub % 1000);
  }
  return Number.isNaN(micros) || Math.abs(micros) > MAX_MICROS ? null : micros;
}

/** Seconds between 1970-01-01 and 2001-01-01 (reference date of Foundation). */
const REFERENCE_EPOCH_SECONDS = 978307200;

/** Date of the former Swift app (seconds since 2001), counted in whole microseconds so that 784123456.789 comes back
 *  exactly. */
export function dateToSwift(micros: number): number {
  return (micros - REFERENCE_EPOCH_SECONDS * 1000000) / 1e6;
}

export function dateFromSwift(seconds: number): number {
  const micros = dartRound(seconds * 1e6) + REFERENCE_EPOCH_SECONDS * 1000000;
  if (!(Math.abs(micros) <= MAX_MICROS)) throw new RangeError(`date out of range: ${seconds}`);
  return micros;
}

/** `toIso8601String` of a local `DateTime` (no zone mark), as `DateTime.now()` gives one. */
export function toIso8601Local(d: Date): string {
  const year = d.getFullYear();
  const y =
    year >= -9999 && year <= 9999
      ? `${year < 0 ? '-' : ''}${pad(Math.abs(year), 4)}`
      : // Stryker disable next-line EqualityOperator: beyond ±9999 the year is never 0
        `${year < 0 ? '-' : '+'}${pad(Math.abs(year), 6)}`;
  return (
    `${y}-${pad(d.getMonth() + 1, 2)}-${pad(d.getDate(), 2)}T${pad(d.getHours(), 2)}:${pad(d.getMinutes(), 2)}:` +
    `${pad(d.getSeconds(), 2)}.${pad(d.getMilliseconds(), 3)}`
  );
}

/** `compareTo` of Dart numbers: -0.0 before 0.0, NaN after every other number. */
export function compareNum(a: number, b: number): number {
  if (a > b) return 1;
  // equal numbers other than zero are neither -0 nor +0, so they give 0 here too
  if (a === b) return Object.is(a, -0) ? (Object.is(b, -0) ? 0 : -1) : Object.is(b, -0) ? 1 : 0;
  if (Number.isNaN(a)) return Number.isNaN(b) ? 0 : 1;
  // a < b, or b is NaN
  return -1;
}

/** `JsonEncoder.withIndent('  ')` of Dart: as `JSON.stringify`, but a number that is not finite cannot be written. */
export function encodeJson(value: unknown, indent?: string): string {
  return JSON.stringify(
    value,
    (_, v: unknown) => {
      if (typeof v === 'number' && !Number.isFinite(v))
        throw new TypeError(`Converting object to an encodable object failed: ${v}`);
      return v;
    },
    indent,
  );
}

/** A periodic timer; tests give a fake that they fire themselves. */
export interface PeriodicTimer {
  cancel(): void;
}

/** Makes a periodic timer of `intervalMs` milliseconds. */
export type PeriodicTimerFactory = (intervalMs: number, onTick: (timer: PeriodicTimer) => void) => PeriodicTimer;

/** `Timer.periodic` of Dart (#202: here, so the player and the recordings share it). */
export const periodicTimer: PeriodicTimerFactory = (intervalMs, onTick) => {
  const timer: PeriodicTimer = { cancel: () => clearInterval(id) };
  const id = setInterval(() => onTick(timer), intervalMs);
  return timer;
};
