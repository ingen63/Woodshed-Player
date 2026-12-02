// #170: the waveform of a whole title in fine sections, computed once while loading; views ask it for any
// range. As app/lib/player/waveform_summary.dart (#28).
import type { Waveform } from './types.ts';

export class WaveformSummary {
  /** Sections per second the loader computes, and at most (#28). */
  static readonly binsPerSecond = 200;
  static readonly maxBins = 400000;

  /** Sections for a title of `duration` seconds. */
  static binsFor(duration: number): number {
    return Math.min(Math.max(Math.ceil(duration * WaveformSummary.binsPerSecond), 1), WaveformSummary.maxBins);
  }

  constructor(
    readonly duration: number,
    readonly mins: Float32Array,
    readonly maxs: Float32Array,
  ) {
    if (mins.length !== maxs.length) throw new RangeError('mins and maxs differ in length');
  }

  get length(): number {
    return this.mins.length;
  }

  /** `count` sections from `start` to `end` seconds; null without data or for an empty range. */
  query(start: number, end: number, count: number): Waveform | null {
    const n = this.length;
    if (n === 0 || count <= 0) return null;
    const a = clamp(start, 0, this.duration);
    const b = clamp(end, 0, this.duration);
    if (b <= a) return null; // also for a duration of 0
    const perSecond = n / this.duration;
    const min = new Float32Array(count);
    const max = new Float32Array(count);
    const step = (b - a) / count;
    min.forEach((_, i) => {
      // a + step * i < b <= duration, so `from` < n; `to` may be <= from for sections finer than the data.
      const from = Math.floor((a + step * i) * perSecond);
      const to = Math.min(Math.ceil((a + step * (i + 1)) * perSecond), n);
      let lo = this.mins[from]!;
      let hi = this.maxs[from]!;
      for (let j = from + 1; j < to; j++) {
        lo = Math.min(lo, this.mins[j]!);
        hi = Math.max(hi, this.maxs[j]!);
      }
      min[i] = lo;
      max[i] = hi;
    });
    return { min, max };
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), hi);
}
