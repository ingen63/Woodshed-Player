// #147, #156, #157 (#176, docs/UMBAUPLAN-TAURI.md, M9): the armed practice recording, ported from
// app/lib/app/practice_recording.dart. Switched on in the areas Practice and Metronome, it records the microphone by
// itself: each time the level rises above the threshold a new take starts (1 s before the sound), and it ends after the
// chosen pause (1 s after the last sound) or with the space bar. Each take goes to the library into
// `Recordings › <YYYY-MM-DD>`, named after the loaded track and the start time. The core detects sound and silence
// (sound_gate.cpp); this class arms the next take after each one (#156: only if set to stay on, otherwise the switch
// goes off) and holds the recording, so the record button stays off while it is on. Platform-independent, tested with
// a fake recorder.
import type { Translator } from '@woodshed/i18n';
import { ChangeNotifier, clamp } from '@woodshed/storage';
import type { AppController } from './app-controller.ts';
import type { RecordingController, RecordingOutcome } from './recording-controller.ts';
import {
  type ArmProblem,
  maxSilenceSeconds,
  maxThresholdDb,
  minSilenceSeconds,
  minThresholdDb,
  type PracticeRecordingPort,
  type RecordingError,
} from './recording-port.ts';

/** #147/AK7: top folder of the takes; the same name in every language, so every device finds it. */
export const recordingsFolder = 'Recordings';

const two = (v: number): string => String(v).padStart(2, '0');

/** #147/AK8: `HH:MM:SS`, 24 hours, the same in every language. */
export function clockStamp(t: Date): string {
  return `${two(t.getHours())}:${two(t.getMinutes())}:${two(t.getSeconds())}`;
}

/** #147/AK7: `YYYY-MM-DD`. */
export function dateStamp(t: Date): string {
  return `${String(t.getFullYear()).padStart(4, '0')}-${two(t.getMonth() + 1)}-${two(t.getDate())}`;
}

/** #147/AK7, AK8: title and folders of a take that began at `started`; `track` is the title loaded in the area
 *  Practice, null elsewhere. */
export function practiceTakeNaming(
  track: string | null,
  started: Date,
): { readonly title: string; readonly folders: readonly string[] } {
  const name = track?.trim() ?? '';
  const time = clockStamp(started);
  return { title: name === '' ? time : `${name} ${time}`, folders: [recordingsFolder, dateStamp(started)] };
}

/** #147/AK9: default threshold (dBFS) and pause (seconds). */
export const defaultThresholdDb = -30;
export const defaultSilenceSeconds = 5;
/** #147/AK3: kept after the last sound. */
export const practiceTailSeconds = 1;

export class PracticeRecording extends ChangeNotifier implements PracticeRecordingPort {
  readonly app: AppController;
  readonly recording: RecordingController;

  #on = false;
  /** A take of this switch was recording at the last change of the recording. */
  // Stryker disable next-line BooleanLiteral: the reservation of the first turnOn tells #changed before the switch is on
  #wasRunning = false;
  #texts: Translator | null = null;
  #problem: ArmProblem | null = null;
  readonly #onRecording = () => this.#changed();

  constructor(o: { app: AppController; recording: RecordingController }) {
    super();
    this.app = o.app;
    this.recording = o.recording;
    this.recording.addListener(this.#onRecording);
  }

  /** The switch is on. */
  get on(): boolean {
    return this.#on;
  }

  /** Why the switch went off by itself, until it is switched on again. */
  get problem(): ArmProblem | null {
    return this.#problem;
  }

  /** The error of the core behind `failed`. */
  get recordingError(): RecordingError | null {
    return this.recording.error;
  }

  /** A take of this switch runs or is armed in the core. */
  get #ours(): boolean {
    return this.recording.owner === this && this.recording.phase !== 'idle';
  }

  /** #147/AK10: a take is being recorded (otherwise, while on, it waits for sound). */
  get takeRunning(): boolean {
    return this.#ours && this.recording.phase === 'recording';
  }

  /** #147/AK10: peak level of the microphone, 0–1; 0 while no take is armed. */
  get level(): number {
    return this.#ours ? this.recording.level : 0;
  }

  /** #147/AK10: seconds of the running take. */
  get seconds(): number {
    return this.takeRunning ? this.recording.seconds : 0;
  }

  /** #147/AK9: the threshold chosen on this device. */
  get thresholdDb(): number {
    return clamp(this.app.library.armThresholdDb ?? defaultThresholdDb, minThresholdDb, maxThresholdDb);
  }

  /** #147/AK9: the pause chosen on this device. */
  get silenceSeconds(): number {
    return clamp(this.app.library.armSilenceSeconds ?? defaultSilenceSeconds, minSilenceSeconds, maxSilenceSeconds);
  }

  /** #156/AK1: the switch stays on after a take (otherwise it goes off), as chosen on this device. */
  get keepsOn(): boolean {
    return this.app.library.armKeepsOn;
  }

  /** #156/AK1, AK4: remembers on this device whether the switch stays on after a take; a running take follows the new
   *  choice when it ends. */
  setKeepsOn(keep: boolean): void {
    void this.app.library.setArmKeepsOn(keep);
    this.notifyListeners();
  }

  /** #147/AK9: remembers the threshold on this device; the next armed take uses it (`applySettings`). */
  setThresholdDb(db: number): void {
    void this.app.library.setArmSettings({ thresholdDb: clamp(db, minThresholdDb, maxThresholdDb) });
    this.notifyListeners();
  }

  /** #147/AK9: remembers the pause on this device. */
  setSilenceSeconds(seconds: number): void {
    void this.app.library.setArmSettings({ silenceSeconds: clamp(seconds, minSilenceSeconds, maxSilenceSeconds) });
    this.notifyListeners();
  }

  /** #147/AK9: the settings apply at once while waiting for sound (armed anew); a running take keeps its settings, the
   *  next one gets the new ones. */
  async applySettings(): Promise<void> {
    if (this.#ours && this.recording.phase === 'armed') await this.recording.stop();
  }

  /** #147/AK1, AK11, AK12: switches on and arms the first take. Returns why it could not, then the switch is off
   *  again. */
  async turnOn(l: Translator): Promise<ArmProblem | null> {
    if (this.#on) return null;
    this.#texts = l;
    if (!this.recording.reserve(this)) return this.#fail('busy');
    this.#on = true;
    this.#problem = null;
    this.notifyListeners();
    return this.#arm();
  }

  /** #147/AK6: switches off; a running take is stopped and saved, an armed one leaves nothing. */
  async turnOff(): Promise<void> {
    // Stryker disable next-line ConditionalExpression: off, the switch holds no reservation and no take of its own runs
    if (!this.#on) return;
    this.#on = false;
    // Releasing tells the listeners (#changed).
    this.recording.release(this);
    if (this.#ours) await this.recording.stop();
  }

  /** #147/AK4: the space bar ends a running take at once; the switch stays on. */
  async endTake(): Promise<void> {
    if (this.takeRunning) await this.recording.stop();
  }

  async #arm(): Promise<ArmProblem | null> {
    const l = this.#texts as Translator;
    // The start marks the recording busy at once, so a second call waits for the next end.
    if (!this.#on || this.recording.busy) return null;
    const refused = await this.recording.start(l, {
      source: 'microphone',
      arming: {
        thresholdDb: this.thresholdDb,
        silenceSeconds: this.silenceSeconds,
        tailSeconds: practiceTailSeconds,
      },
      owner: this,
      naming: (started) => this.#naming(started),
      select: false,
    });
    if (refused === null) {
      // Switched off while the start waited for the permission: nothing is kept.
      if (!this.#on) await this.recording.stop();
      return null;
    }
    await this.turnOff();
    return this.#fail(problemOf(refused));
  }

  #fail(p: ArmProblem): ArmProblem {
    this.#problem = p;
    this.notifyListeners();
    return p;
  }

  #naming(started: Date): { readonly title: string; readonly folders: readonly string[] } {
    const a = this.app;
    return practiceTakeNaming(a.area === 'practice' && a.player.hasTrack ? a.currentTitle : null, started);
  }

  /** #147/AK5: after each take the next one is armed while the switch is on. #156/AK2: unless it stays on (`keepsOn`),
   *  the switch goes off once a take has ended; the take is saved as before. */
  #changed(): void {
    const running = this.takeRunning;
    const idle = this.recording.phase === 'idle';
    const ended = this.#wasRunning && !running && idle;
    this.#wasRunning = running;
    // #157/AK7, AK8: the recorder ended the take (or the armed wait) by itself: off, with the reason
    const interrupted = this.recording.interruption;
    if (this.#on && interrupted !== null && idle) {
      void this.turnOff();
      this.#fail(interrupted);
      return;
    }
    if (this.#on && ended && !this.keepsOn) {
      void this.turnOff();
      return;
    }
    // #arm does nothing while the switch is off
    queueMicrotask(() => void this.#arm());
    this.notifyListeners();
  }

  override dispose(): void {
    this.recording.removeListener(this.#onRecording);
    this.recording.release(this);
    super.dispose();
  }
}

/** #147/AK12: why a start of «Armed» was refused. It cannot be busy: the switch holds the reservation and starts only
 *  when nothing runs. */
function problemOf(refused: RecordingOutcome): ArmProblem {
  return refused.kind === 'microphoneDenied' ? 'microphoneDenied' : 'failed';
}
