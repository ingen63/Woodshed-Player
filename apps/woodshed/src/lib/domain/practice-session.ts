// #3/AK20, ported from app/lib/metronome/practice_session.dart (#173, M6): the track and the metronome never play at
// the same time. Starting the metronome pauses the track; starting the track stops the metronome.
import type { MetronomeController } from './metronome-controller.ts';

/** Playback of the track, as far as the practice session needs it. */
export interface TitleTransport {
  readonly isPlaying: boolean;
  play(): void;
  pause(): void;
}

export class PracticeSession {
  constructor(
    readonly title: TitleTransport,
    readonly metronome: MetronomeController,
  ) {
    metronome.beforeStart = () => {
      if (title.isPlaying) title.pause();
    };
  }

  playTitle(): void {
    if (this.metronome.running) this.metronome.stop();
    this.title.play();
  }

  toggleTitle(): void {
    if (this.title.isPlaying) this.title.pause();
    else this.playTitle();
  }
}
