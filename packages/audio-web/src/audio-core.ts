// #170 (docs/UMBAUPLAN-TAURI.md, M3, R-A2): what the player needs from the audio core, derived from
// app/lib/player/audio_core.dart. The browser has the WASM core in an AudioWorklet (web-audio-core.ts), the
// desktop app the native core over tauri-audio (M4); both fulfil this interface. Times in seconds of the
// original file.
import type { Waveform } from './types.ts';

export interface AudioCore {
  /** Starts loading in the background. `WpCode.ok` or an error code (< 0). */
  loadAsync(path: string): number;
  /** `WpCode.load*` or the error code (< 0) of the last load. */
  readonly loadState: number;
  /** Progress 0–1 of the running load. */
  readonly loadProgress: number;

  play(): void;
  pause(): void;
  readonly isPlaying: boolean;
  seek(seconds: number): void;
  setRate(rate: number): void;
  setLoop(a: number, b: number): void;
  clearLoop(): void;
  setVolume(volume: number): void;
  readonly position: number;
  readonly duration: number;
  /** Loop passes since the start (#29): jumps from the loop end to its start, not seeks. Only counts up. */
  readonly loopPasses: number;

  /** Waveform (#28) from `start` to `end` seconds in `count` sections; null while there is none. */
  waveform(start: number, end: number, count: number): Waveform | null;
}

/** The metronome of the core (#3), as MetronomeBackend in app/lib/metronome/metronome_controller.dart. */
export interface MetronomeBackend {
  start(): void;
  stop(): void;
  readonly running: boolean;
  bpm: number;
  setMeter(beats: number): void;
  setSubdivision(subdivision: number): void;
  setVolume(volume: number): void;
  /** #48: tempo ramp by bars. */
  ramp(r: { enabled: boolean; start: number; target: number; step: number; everyBars: number }): void;
  /** #48: tempo ramp over a time. */
  timedRamp(r: { enabled: boolean; start: number; target: number; seconds: number }): void;
}
