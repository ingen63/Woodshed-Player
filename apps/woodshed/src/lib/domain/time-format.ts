// Times as text, ported from app/lib/time_format.dart (#173, M6) without a change of behaviour.
import { dartRound, dartTrim } from '@woodshed/storage';

const two = (v: number): string => String(v).padStart(2, '0');

/** A time as `mm:ss` (below an hour) or `h:mm:ss`, as in the old app. */
export function formatTime(seconds: number): string {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const h = Math.trunc(total / 3600);
  const m = Math.trunc((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`;
}

/** As [formatTime], with tenths of a second: `01:23.4`. */
export function formatTimePrecise(seconds: number): string {
  const tenths = Number.isFinite(seconds) ? Math.max(0, dartRound(seconds * 10)) : 0;
  return `${formatTime(Math.trunc(tenths / 10))}.${tenths % 10}`;
}

/** A time field: whole seconds without, others with tenths. */
export function formatTimeField(seconds: number): string {
  return Math.abs(seconds - dartRound(seconds)) < 0.05 ? formatTime(dartRound(seconds)) : formatTimePrecise(seconds);
}

/** `double.tryParse` of Dart: whitespace around, a sign, digits with an optional point and exponent, `NaN` or
 *  `Infinity`; null otherwise. */
export function dartTryParseDouble(source: string): number | null {
  const s = dartTrim(source);
  return /^[+-]?(?:NaN|Infinity|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)$/.test(s) ? Number(s) : null;
}

/** Reads `83`, `1:23`, `01:23.5`, `01:23,5` or `1:02:05`; null for an invalid input. */
export function parseTime(text: string): number | null {
  // an empty text is one empty part, which is no number (Dart checks it on its own; the result is the same)
  const cleaned = dartTrim(text).replaceAll(',', '.');
  const parts = cleaned.split(':');
  if (parts.length > 3) return null;
  let result = 0;
  for (const [i, part] of parts.entries()) {
    const v = dartTryParseDouble(part) ?? Number.NaN;
    if (v < 0 || !Number.isFinite(v)) return null;
    // only the first part may be above 59
    if (i > 0 && v >= 60) return null;
    result = result * 60 + v;
  }
  return result;
}

/** A time stamp for file names, e.g. `2026-11-16 14.05.09` (no colons), in local time. */
export function fileStamp(t: Date): string {
  return (
    `${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())} ` +
    `${two(t.getHours())}.${two(t.getMinutes())}.${two(t.getSeconds())}`
  );
}
