// #4, #113, #140, #147, #157 (#175): what the views need of the recordings (recording_controller.dart,
// practice_recording.dart). #176 (M9): RecordingController and PracticeRecording implement them with the recorders of
// desktop-recording.ts and web-recording.ts.
import type { RecordingTexts } from './host.ts';

/** Something that tells listeners of changes. */
interface Listenable {
  addListener(listener: () => void): void;
  removeListener(listener: () => void): void;
}

/** System audio (#4, Mac) or the microphone (#113). */
export type RecSource = 'system' | 'microphone';

/** Idle, armed by the command line (#140) or recording. */
export type RecordingPhase = 'idle' | 'armed' | 'recording';

/** #157/AK7, AK8: why a recording ended by itself in the browser. */
export type RecordingInterruption = 'background' | 'storageFull' | 'failed';

/** An error of the recorder of the core (WpRecordingException): a WpRecCode and, on the Mac, an OSStatus. */
export interface RecordingError {
  readonly code: number;
  readonly osStatus: number;
}

/** The recording of the button in the header (RecordingController). */
export interface RecordingPort extends Listenable {
  /** #147/AK11: «Armed» holds the recording; the button only explains why. */
  readonly reserved: boolean;
  /** Armed or recording; the button stops it. */
  readonly busy: boolean;
  readonly phase: RecordingPhase;
  /** The source of the running recording; null while none runs. */
  readonly recordingSource: RecSource | null;
  /** The source chosen for the next recording. */
  readonly source: RecSource;
  /** The sources of this platform. */
  readonly sources: readonly RecSource[];
  readonly error: RecordingError | null;
  readonly interruption: RecordingInterruption | null;
  readonly microphoneDenied: boolean;
  /** The last recording held only silence. */
  readonly silent: boolean;
  /** Peak level 0–1 while recording. */
  readonly level: number;
  /** Length of the running recording. */
  readonly seconds: number;
  /** Starts a recording; what it gives back (the outcome of RecordingController) is not for the button. */
  start(l: RecordingTexts): Promise<unknown>;
  stop(): Promise<void>;
  choose(source: RecSource): void;
}

/** #147/AK11, AK12: why the switch «Armed» went off. */
export type ArmProblem = 'busy' | 'microphoneDenied' | 'background' | 'storageFull' | 'failed';

/** #147: the switch «Armed» (PracticeRecording): each time you play, the microphone records a take. */
export interface PracticeRecordingPort extends Listenable {
  readonly on: boolean;
  readonly takeRunning: boolean;
  readonly problem: ArmProblem | null;
  /** The error of the recorder behind `failed`. */
  readonly recordingError: RecordingError | null;
  readonly seconds: number;
  /** Peak level of the microphone 0–1. */
  readonly level: number;
  readonly thresholdDb: number;
  readonly silenceSeconds: number;
  /** #156/AK1: armed again after a take instead of off. */
  readonly keepsOn: boolean;
  turnOn(l: RecordingTexts): Promise<ArmProblem | null>;
  turnOff(): Promise<void>;
  setThresholdDb(db: number): void;
  setSilenceSeconds(seconds: number): void;
  /** Gives threshold and pause to the core once a slider is let go. */
  applySettings(): void;
  setKeepsOn(on: boolean): void;
}

/** Range of the threshold and of the pause that ends a take (PracticeRecording). */
export const minThresholdDb = -60;
export const maxThresholdDb = 0;
export const minSilenceSeconds = 1;
export const maxSilenceSeconds = 30;
