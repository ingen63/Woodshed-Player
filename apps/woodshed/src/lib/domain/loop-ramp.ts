// #29: ramp of the track speed after loop passes, ported from app/lib/metronome/loop_ramp.dart (#173, M6). Counts the
// passes on the current step; the settings (start, target, step, passes per step) are in PlaybackSettings and stored
// per track, the counter is not.
import type { PlaybackSettings } from '@woodshed/storage';

export class LoopRamp {
  #passes = 0;

  /** Passes on the current step. */
  get passes(): number {
    return this.#passes;
  }

  /** #29/AK5: loop bounds or speed changed by hand. */
  reset(): void {
    this.#passes = 0;
  }

  /** Is the target step reached (or the speed set above it by hand)? */
  static atTarget(s: PlaybackSettings): boolean {
    return s.speedPercent >= s.rampTarget;
  }

  /** `count` new passes. Gives the new speed when a step is reached, null otherwise.
   *  #29/AK3: after `rampPasses` passes one step higher, the counter starts at 0.
   *  #29/AK4: at the target step the speed stays, the counter goes on. */
  addPasses(count: number, s: PlaybackSettings): number | null {
    let percent = s.speedPercent;
    let changed = false;
    for (let i = 0; i < count; i++) {
      this.#passes++;
      if (percent >= s.rampTarget || this.#passes < s.rampPasses) continue;
      percent = Math.min(percent + s.rampStep, s.rampTarget);
      this.#passes = 0;
      changed = true;
    }
    return changed ? percent / 100 : null;
  }
}
