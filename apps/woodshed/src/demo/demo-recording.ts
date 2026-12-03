// #175: stand-ins for the recordings in the demo (screenshots, Playwright) until M9 brings the recorders: they change
// state as the real ones do, but record nothing.
import { ChangeNotifier } from '@woodshed/storage';
import {
  type ArmProblem,
  type PracticeRecordingPort,
  type RecordingError,
  type RecordingInterruption,
  type RecordingPhase,
  type RecordingPort,
  type RecSource,
} from '../lib/app/recording-port.ts';

export class DemoRecording extends ChangeNotifier implements RecordingPort {
  reserved = false;
  phase: RecordingPhase = 'idle';
  recordingSource: RecSource | null = null;
  source: RecSource = 'system';
  readonly sources: readonly RecSource[];
  error: RecordingError | null = null;
  interruption: RecordingInterruption | null = null;
  microphoneDenied = false;
  silent = false;
  level = 0;
  seconds = 0;

  constructor(sources: readonly RecSource[] = ['system', 'microphone']) {
    super();
    this.sources = sources;
    this.source = sources[0] ?? 'microphone';
  }

  get busy(): boolean {
    return this.phase !== 'idle';
  }

  start(): Promise<void> {
    this.phase = 'recording';
    this.recordingSource = this.source;
    this.level = 0.4;
    this.notifyListeners();
    return Promise.resolve();
  }

  stop(): Promise<void> {
    this.phase = 'idle';
    this.recordingSource = null;
    this.level = 0;
    this.seconds = 0;
    this.notifyListeners();
    return Promise.resolve();
  }

  choose(source: RecSource): void {
    this.source = source;
    this.notifyListeners();
  }
}

export class DemoPracticeRecording extends ChangeNotifier implements PracticeRecordingPort {
  on = false;
  takeRunning = false;
  problem: ArmProblem | null = null;
  recordingError: RecordingError | null = null;
  seconds = 0;
  level = 0;
  thresholdDb = -30;
  silenceSeconds = 5;
  keepsOn = false;

  turnOn(): Promise<ArmProblem | null> {
    this.on = true;
    this.level = 0.05;
    this.notifyListeners();
    return Promise.resolve(null);
  }

  turnOff(): Promise<void> {
    this.on = false;
    this.takeRunning = false;
    this.level = 0;
    this.notifyListeners();
    return Promise.resolve();
  }

  setThresholdDb(db: number): void {
    this.thresholdDb = db;
    this.notifyListeners();
  }

  setSilenceSeconds(seconds: number): void {
    this.silenceSeconds = seconds;
    this.notifyListeners();
  }

  applySettings(): void {}

  setKeepsOn(on: boolean): void {
    this.keepsOn = on;
    this.notifyListeners();
  }
}
