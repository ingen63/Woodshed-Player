// #202: what the recordings need of the app that uses them. Woodshed Player gives its AppController through a small
// adapter (apps/woodshed/src/lib/app/recording.ts); other apps (BackingTrack Anything) give their own.
import type { RecSource } from './recording-port.ts';

/** The texts a recording needs: the default file name «Recording <stamp>» in the language of the app. Translator of
 *  @woodshed/i18n is one. */
export interface RecordingTexts {
  /** The language code, or `pseudo`. */
  readonly locale: string;
  t(key: 'recordingFileName', args: { stamp: string }): string;
}

/** A recording the app took over; `duration` in seconds. */
export interface RecordedTrack {
  readonly duration: number;
}

/** What the app sets for a recording it takes over (#4, #140, #147). */
export interface AddRecording {
  readonly title?: string;
  readonly artist?: string;
  readonly year?: number;
  readonly folders?: readonly string[];
  readonly select?: boolean;
}

/** The app as RecordingController needs it. */
export interface RecordingHost<T extends RecordedTrack = RecordedTrack> {
  /** #113/AK4: asks for the microphone (macOS the first time); false if refused. */
  microphoneAccess(): Promise<boolean>;
  /** Folder of new recordings; null if there is none. */
  recordingsDir(): Promise<string | null>;
  /** #113/AK1: the source last chosen on this device (null: none yet). */
  readonly recordingSource: string | null;
  setRecordingSource(source: RecSource): unknown;
  /** Takes the finished recording at `path` over (Woodshed Player: into the library, #4). */
  addRecording(path: string, o: AddRecording): Promise<T | null>;
}

/** The app as PracticeRecording («Armed», #147, #156) needs it: the settings of this device and the title of the
 *  takes. */
export interface PracticeHost {
  readonly armThresholdDb: number | null;
  readonly armSilenceSeconds: number | null;
  readonly armKeepsOn: boolean;
  setArmKeepsOn(keep: boolean): unknown;
  setArmSettings(o: { thresholdDb?: number; silenceSeconds?: number }): unknown;
  /** #147/AK8: the title a take is named after, null for the time only. */
  takeTitle(): string | null;
}

const two = (v: number): string => String(v).padStart(2, '0');

/** A time stamp for file names, e.g. `2026-11-16 14.05.09` (no colons), in local time. */
export function fileStamp(t: Date): string {
  return (
    `${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())} ` +
    `${two(t.getHours())}.${two(t.getMinutes())}.${two(t.getSeconds())}`
  );
}
