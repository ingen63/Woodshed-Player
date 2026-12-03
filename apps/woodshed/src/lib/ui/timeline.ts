// #175: the arithmetic of the timeline (timeline.dart) and of the ramp ladder (player_view.dart): which part of the
// track the detailed waveform shows, positions and times on a lane, the bars of a waveform and the steps of the ramp.
import type { Waveform } from '@woodshed/audio-web';
import type { PlaybackSettings } from '@woodshed/storage';

export type Span = readonly [number, number];

/** #28: the window of the detailed waveform: around the loop (a quarter of its length, at least 1 s, on both
 *  sides), else the 30-second page holding the position (the last page ends with the track). */
export function timelineWindow(position: number, duration: number, loop: Span | null): Span {
  if (loop !== null) {
    const pad = Math.max(1, (loop[1] - loop[0]) * 0.25);
    return [Math.max(0, loop[0] - pad), Math.min(duration, loop[1] + pad)];
  }
  const span = Math.min(duration, 30);
  let a = Math.floor(position / span) * span;
  // Stryker disable next-line EqualityOperator: at a + span = duration the window stays where it is either way
  if (a + span > duration) a = Math.max(0, duration - span);
  return [a, a + span];
}

/** x of time `t` on a lane `width` wide showing `win` (clamped to the lane). */
export function xOf(t: number, win: Span, width: number): number {
  const span = win[1] - win[0];
  return span > 0 ? width * Math.min(1, Math.max(0, (t - win[0]) / span)) : 0;
}

/** Time at `x` on a lane `width` wide showing `win` (clamped to the window). */
export function timeAt(x: number, win: Span, width: number): number {
  return win[0] + (width <= 0 ? 0 : Math.min(1, Math.max(0, x / width))) * (win[1] - win[0]);
}

/** Labels of the time axis: six times evenly over the window. */
export function axisTimes(win: Span): number[] {
  return [0, 1, 2, 3, 4, 5].map((i) => win[0] + ((win[1] - win[0]) * i) / 5);
}

export interface Bar {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** In the loop: drawn in amber. */
  readonly inLoop: boolean;
}

/** #28: the bars of a waveform (WavePainter): one per section, as high as its loudest sample (at least 2 px), with
 *  `gap` between them; those whose middle lies in the loop are marked. */
export function waveBars(wave: Waveform, win: Span, loop: Span | null, width: number, height: number, gap = 1): Bar[] {
  const n = wave.min.length;
  const bw = width / n;
  const mid = height / 2;
  const bars: Bar[] = [];
  for (let i = 0; i < n; i++) {
    const amp = Math.min(1, Math.max(Math.abs(wave.max[i] as number), Math.abs(wave.min[i] as number)));
    const h = Math.max(2, amp * height);
    const t = win[0] + ((win[1] - win[0]) * (i + 0.5)) / n;
    bars.push({
      x: i * bw,
      y: mid - h / 2,
      w: Math.max(1, bw - gap),
      h,
      inLoop: loop !== null && t >= loop[0] && t < loop[1],
    });
  }
  return bars;
}

/** #29: the steps of the ramp from start to target (the target always last). */
export function rampLadder(r: PlaybackSettings): number[] {
  const out: number[] = [];
  for (let p = r.rampStart; p < r.rampTarget; p += r.rampStep) out.push(p);
  out.push(r.rampTarget);
  return out;
}

/** The step reached at `speed` (the highest one at or below it), null below the first. */
export function rampNow(ladder: readonly number[], speed: number): number | null {
  const percent = Math.round(speed * 100);
  return ladder.filter((p) => p <= percent).at(-1) ?? null;
}

/** Height of the bar of step `i` of `n` (the ladder rises), and every how many steps a label shows (at most 9). */
export function ladderBar(i: number, n: number): number {
  return 24 + 9 * Math.min(n, 9) * (n === 1 ? 1 : i / (n - 1));
}
export function ladderLabelEvery(n: number): number {
  return Math.max(1, Math.ceil(n / 9));
}
