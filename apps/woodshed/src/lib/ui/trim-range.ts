// #116 (#175): the bounds of the trim view (_TrimViewState of trim_view.dart) without a view: dragged or typed start
// and end, at least TRIM_MIN_SECONDS apart and within the track.
import { TRIM_MIN_SECONDS } from '@woodshed/storage';
import { parseTime } from '../domain/index.ts';

export interface TrimRange {
  readonly start: number;
  readonly end: number;
  /** A typed time that was not taken; the field is marked. */
  readonly startInvalid: boolean;
  readonly endInvalid: boolean;
}

/** The whole track. */
export function fullRange(duration: number): TrimRange {
  return { start: 0, end: duration, startInvalid: false, endInvalid: false };
}

/** #116/AK7: at least 1 s remains and no field is marked. */
export function validRange(r: TrimRange): boolean {
  return r.end - r.start >= TRIM_MIN_SECONDS && !r.startInvalid && !r.endInvalid;
}

/** Moves the start: at least 1 s before the end and not before 0 (with less than 1 s nothing can be kept). */
export function withStart(r: TrimRange, start: number): TrimRange {
  return { ...r, start: Math.min(Math.max(start, 0), Math.max(0, r.end - TRIM_MIN_SECONDS)), startInvalid: false };
}

/** Moves the end: at least 1 s after the start and not after the track. */
export function withEnd(r: TrimRange, end: number, duration: number): TrimRange {
  return {
    ...r,
    end: Math.min(Math.max(end, Math.min(duration, r.start + TRIM_MIN_SECONDS)), duration),
    endInvalid: false,
  };
}

/** A typed time: taken if it is a time within the track that leaves 1 s, else the field is marked. */
export function typed(r: TrimRange, text: string, which: 'start' | 'end', duration: number): TrimRange {
  const t = parseTime(text);
  const ok =
    // Stryker disable next-line ConditionalExpression: a null time is refused below in any case
    t !== null &&
    t <= duration &&
    (which === 'start' ? r.end - t >= TRIM_MIN_SECONDS : t - r.start >= TRIM_MIN_SECONDS);
  // Stryker disable next-line ConditionalExpression: without a time `ok` is false, so `!ok` decides alone
  if (t === null || !ok) return which === 'start' ? { ...r, startInvalid: true } : { ...r, endInvalid: true };
  return which === 'start' ? withStart(r, t) : withEnd(r, t, duration);
}

/** A drag or tap at `t` moves the nearer handle (the start on a tie); `start` says which one a drag began with. */
export function nearerIsStart(r: TrimRange, t: number): boolean {
  return Math.abs(t - r.start) <= Math.abs(t - r.end);
}
