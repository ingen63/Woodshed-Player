// Tap tempo (#3), ported from app/lib/metronome/tap_tempo.dart (#173, M6): from 2 taps the tempo from the mean of the
// intervals of the last up to 5 taps; after a pause of more than 2 s the measurement starts anew.
import { dartRound } from '@woodshed/storage';
import { MetronomeSettings } from './metronome-settings.ts';

export class TapTempo {
  static readonly maxTaps = 5;
  /** Milliseconds. */
  static readonly resetAfter = 2000;

  readonly #clock: () => number;
  readonly #taps: number[] = [];

  /** `clock` gives the time in milliseconds. */
  constructor(o: { clock?: () => number } = {}) {
    this.#clock = o.clock ?? Date.now;
  }

  /** Registers a tap. Gives the new tempo, or null while there is only one tap. */
  tap(): number | null {
    const now = this.#clock();
    if (now - (this.#taps.at(-1) ?? now) > TapTempo.resetAfter) this.#taps.length = 0;
    this.#taps.push(now);
    if (this.#taps.length > TapTempo.maxTaps) this.#taps.shift();
    if (this.#taps.length < 2) return null;
    const spanMs = (this.#taps.at(-1) as number) - (this.#taps[0] as number);
    const avgMs = spanMs / (this.#taps.length - 1);
    if (avgMs <= 0) return null;
    return MetronomeSettings.clampBpm(dartRound(60000 / avgMs));
  }
}
