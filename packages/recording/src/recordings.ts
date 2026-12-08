// #4, #113, #147, #157 (#176, docs/UMBAUPLAN-TAURI.md, M9): the recordings the views get from the boot code, for the
// recorder of the desktop (desktop-recording.ts) or of the browser (web-recording.ts).
// #202: the app says how the controller and the switch are made (`RecordingFactory`), so it can give its own.
import type { PracticeHost, RecordedTrack, RecordingHost } from './host.ts';
import { PracticeRecording } from './practice-recording.ts';
import { type Recorder, RecordingController, type RecordingControllerOptions } from './recording-controller.ts';

/** The recordings of the views: the record button and, with a microphone, the switch «Armed». */
export interface Recordings<
  C extends RecordingController<RecordedTrack> = RecordingController,
  P extends PracticeRecording = PracticeRecording,
> {
  readonly recording: C | null;
  readonly practiceRecording: P | null;
}

/** #202: how the app makes the controller of a recorder and the switch «Armed» of a controller. */
export interface RecordingFactory<
  C extends RecordingController<RecordedTrack> = RecordingController,
  P extends PracticeRecording = PracticeRecording,
> {
  controller(recorder: Recorder): C;
  practice(recording: C): P;
}

/** #202: the plain factory for `host` (record button) and `practice` («Armed»). */
export function recordingFactory<T extends RecordedTrack>(
  host: RecordingHost<T>,
  practice: PracticeHost,
  options: Partial<Omit<RecordingControllerOptions<T>, 'host'>> = {},
): RecordingFactory<RecordingController<T>, PracticeRecording> {
  return {
    controller: (recorder) => new RecordingController<T>({ ...options, host, recorder }),
    practice: (recording) => new PracticeRecording({ host: practice, recording }),
  };
}

/** The controller and the switch for `recorder`: no recording without a source, no «Armed» without a microphone. */
export function recordingsOf<C extends RecordingController<RecordedTrack>, P extends PracticeRecording>(
  make: RecordingFactory<C, P>,
  recorder: Recorder,
): Recordings<C, P> {
  const recording = make.controller(recorder);
  if (recording.sources.length === 0) return { recording: null, practiceRecording: null };
  const microphone = recording.sources.includes('microphone');
  return { recording, practiceRecording: microphone ? make.practice(recording) : null };
}
