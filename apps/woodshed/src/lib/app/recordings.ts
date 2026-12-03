// #4, #113, #147, #157 (#176, docs/UMBAUPLAN-TAURI.md, M9): the recordings the views get from the boot code, for the
// recorder of the desktop (desktop-recording.ts) or of the browser (web-recording.ts).
import type { AppController } from './app-controller.ts';
import { PracticeRecording } from './practice-recording.ts';
import { type Recorder, RecordingController, type RecordingControllerOptions } from './recording-controller.ts';

/** The recordings of the views: the record button and, with a microphone, the switch «Armed». */
export interface Recordings {
  readonly recording: RecordingController | null;
  readonly practiceRecording: PracticeRecording | null;
}

/** The controller and the switch for `recorder`: no recording without a source, no «Armed» without a microphone. */
export function recordingsOf(
  app: AppController,
  recorder: Recorder,
  options: Partial<RecordingControllerOptions> = {},
): Recordings {
  const recording = new RecordingController({ ...options, app, recorder });
  if (recording.sources.length === 0) return { recording: null, practiceRecording: null };
  const microphone = recording.sources.includes('microphone');
  return { recording, practiceRecording: microphone ? new PracticeRecording({ app, recording }) : null };
}
