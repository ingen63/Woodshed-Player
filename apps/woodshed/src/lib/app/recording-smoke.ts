// #162/AK4, AK6 (#179): smoke test of the recording in the built desktop app (WP_SMOKE=record, tools/smoke_app.sh) on
// machines without a microphone (the CI runners of Windows and Linux), as app/lib/app/recording_smoke.dart: the core's
// artificial input (WP_REC_INPUT_*, wp_rec_set_input) takes the place of the microphone. The flow runs the real app with
// its recording and its «Armed» switch: one recording as with the record button, «Armed» with three play phases (three
// takes in `Recordings › <YYYY-MM-DD>`), and a microphone the system refuses. Each recording is checked as FLAC with
// 24 bit. A real microphone stays unchecked here.
import type { Translator } from '@woodshed/i18n';
import type { Track } from '@woodshed/storage';
import type { AppController } from './app-controller.ts';
import { dateStamp, type PracticeRecording, recordingsFolder } from './practice-recording.ts';
import type { RecordingController } from './recording-controller.ts';
import { minSilenceSeconds } from './recording-port.ts';
import { waitFor } from './smoke.ts';

/** The inputs of the microphone source (WP_REC_INPUT_* of wp_core.h). */
export const RecInput = { device: 0, silence: 1, tone: 2, denied: 3 } as const;
export type RecInput = (typeof RecInput)[keyof typeof RecInput];

/** Bits per sample of a FLAC file (STREAMINFO), null if `b` is no FLAC file. */
export function flacBits(b: Uint8Array): number | null {
  if (b.length < 22 || String.fromCharCode(b[0]!, b[1]!, b[2]!, b[3]!) !== 'fLaC' || (b[4]! & 0x7f) !== 0) return null;
  return (((b[20]! & 1) << 4) | (b[21]! >> 4)) + 1;
}

/** What the flow needs besides the app. */
export interface RecordingSmokeOptions {
  readonly recording: RecordingController;
  readonly practice: PracticeRecording;
  /** Chooses the core's input; false if the core refused it. */
  readonly setInput: (input: RecInput) => Promise<boolean>;
  readonly l: Translator;
  /** Protection against a hang, not a waiting time. */
  readonly guardMs?: number;
  /** Waits between the steps (real time: the artificial input runs in real time). */
  readonly pause?: (seconds: number) => Promise<void>;
  readonly now?: () => Date;
}

/** The smoke flow of the recording. Null when every step worked, otherwise the step that failed. */
export async function smokeRecording(c: AppController, o: RecordingSmokeOptions): Promise<string | null> {
  const { recording, practice, setInput, l } = o;
  const guard = o.guardMs ?? 30_000;
  // Stryker disable next-line ArrowFunction,ArithmeticOperator: the pause in real time of the app; the tests pass their own
  const pause = o.pause ?? ((s: number) => new Promise<void>((r) => setTimeout(r, s * 1000)));
  const notFlac24 = async (t: Track): Promise<string | null> => {
    const bytes = await c.library.readAudio(t);
    // Stryker disable next-line ConditionalExpression: a saved title has its file; null only if it vanished meanwhile
    const bits = bytes === null ? null : flacBits(bytes);
    return bits === 24 ? null : `«${t.title}» is not FLAC with 24 bit (${String(bits)})`;
  };

  // #162/AK1: with an input there is the microphone
  if (!(await setInput(RecInput.silence))) return 'no artificial input';
  if (!recording.sources.includes('microphone')) return 'no microphone source';

  // #162/AK2: one recording, as with the record button
  if (!(await setInput(RecInput.tone))) return 'no tone';
  const refused = await recording.start(l, { source: 'microphone' });
  if (refused !== null) return `recording did not start: ${refused.kind} ${recording.error?.message ?? ''}`;
  await pause(1.5);
  if (recording.silent) return 'the tone came in as silence';
  const done = recording.done;
  await recording.stop();
  const outcome = await done;
  // Stryker disable next-line ConditionalExpression,LogicalOperator,OptionalChaining: a started recording of the record button ends saved
  if (outcome?.kind !== 'saved' || outcome.track === null) return `recording not saved: ${String(outcome?.kind)}`;
  if (outcome.seconds < 1) return `recording only ${String(outcome.seconds)} s`;
  const first = await notFlac24(outcome.track);
  if (first !== null) return first;

  // #162/AK6 (replaced by this test): «Armed» with three play phases
  if (!(await setInput(RecInput.silence))) return 'no silence';
  practice.setKeepsOn(true);
  practice.setSilenceSeconds(minSilenceSeconds);
  // Stryker disable next-line LogicalOperator,ArrowFunction: the clock of the app; the tests pass their own
  const day = dateStamp((o.now ?? (() => new Date()))());
  const armedProblem = await practice.turnOn(l);
  if (armedProblem !== null) return `«Armed» did not switch on: ${armedProblem}`;
  const takes = (): Track[] => {
    const folder = c.library.folderPath([recordingsFolder, day]);
    // Stryker disable next-line ConditionalExpression,ArrayDeclaration: before the first take there is no folder; a wrong list only lets a wait pass earlier, the count at the end catches it
    return folder === null ? [] : c.library.tracks.filter((t) => t.folderId === folder);
  };
  for (let phase = 1; phase <= 3; phase++) {
    if (!(await waitFor(recording, () => recording.phase === 'armed', guard)))
      return `phase ${String(phase)}: not armed`;
    await pause(0.5);
    await setInput(RecInput.tone); // playing
    if (!(await waitFor(practice, () => practice.takeRunning, guard))) return `phase ${String(phase)}: no take started`;
    await pause(1.0);
    await setInput(RecInput.silence); // the pause after the phase ends the take
    if (!(await waitFor(c.library, () => takes().length >= phase, guard))) {
      return `phase ${String(phase)}: take not in ${recordingsFolder} › ${day}`;
    }
  }
  await practice.turnOff();
  const armed = takes();
  if (armed.length !== 3) return `${String(armed.length)} takes instead of 3`;
  for (const t of armed) {
    const e = await notFlac24(t);
    if (e !== null) return e;
  }

  // #162/AK3: the system refuses the microphone: nothing starts, the hint of the setting
  const before = c.library.tracks.length;
  await setInput(RecInput.denied);
  const denied = await recording.start(l, { source: 'microphone' });
  // Stryker disable next-line ConditionalExpression,LogicalOperator: RecordingController sets both together
  if (denied?.kind !== 'microphoneDenied' || !recording.microphoneDenied) {
    return `refused microphone: ${String(denied?.kind)}`;
  }
  if ((await practice.turnOn(l)) !== 'microphoneDenied') return 'refused microphone: «Armed» did not report it';
  // Stryker disable all: the second try of the switch may or may not be in flight; the wait and the checks after it
  // depend on that timing only
  // a second try of the switch (queued while it was on) is refused as well and ends by itself
  if (!(await waitFor(recording, () => !recording.busy, guard)) || practice.on) {
    return 'refused microphone: something started';
  }
  if (c.library.tracks.length !== before) return 'refused microphone: a recording was saved';
  // Stryker restore all
  await setInput(RecInput.device);
  return null;
}
