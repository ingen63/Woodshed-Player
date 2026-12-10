// #170 (docs/UMBAUPLAN-TAURI.md, M3, R-A2): what the player needs from the audio core, derived from
// app/lib/player/audio_core.dart. The browser has the WASM core in an AudioWorklet (web-audio-core.ts), the
// desktop app the native core over tauri-audio (M4); both fulfil this interface. Times in seconds of the
// original file.
import type { SeqEvent, SeqRamp, SeqTiming, Waveform, WpSeqCurve } from './types.ts';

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

  /**
   * #193: the sample sequencer of the same core (#188), where the platform offers it: the browser now, the
   * desktop app with #191.
   */
  readonly sequencer?: SequencerBackend;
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

/**
 * #193: the sample sequencer of the core (#188), with the meaning of the `seq_*` commands of tauri-audio and
 * `wp_seq_*` in wp_core.h. Beats count from 1. Loading resolves with the sample id (> 0) or the error code (< 0),
 * the plan and start with `WpCode.ok` or the error code; an error leaves the plan as it was. The getters read the
 * last reported state.
 */
export interface SequencerBackend {
  /** A sample from the audio file `path` of the library. */
  loadSample(path: string): Promise<number>;
  /** A sample from the bytes of an audio file. */
  loadSampleBytes(bytes: Uint8Array): Promise<number>;
  /** A sample from decoded PCM, one array per channel, any rate. */
  loadSamplePcm(channels: readonly Float32Array[], sampleRate: number): Promise<number>;
  /** Removes a sample; `WpCode.sampleInUse` while events still use it. */
  freeSample(sample: number): Promise<number>;
  /** Replaces every planned event from `fromBeat` on by `events` (any order). */
  schedule(fromBeat: number, events: readonly SeqEvent[]): Promise<number>;
  /** Removes every event from `fromBeat` on. */
  clearFrom(fromBeat: number): Promise<number>;
  /** Starts at `beat` (default 1); `WpCode.emptyPlan` without events. */
  start(beat?: number): Promise<number>;
  /** Stops; sounding samples fade out, the position stays. */
  stop(): void;
  readonly running: boolean;
  /** Tempo, clamped to WpSeq.minBpm–maxBpm; while running it applies from the next whole beat. */
  bpm: number;
  /** Repeats the beats [a, b); b < a + 1 or a < 1 switches the loop off. */
  setLoop(a: number, b: number): void;
  /** Loop passes; only the difference of two readings counts. */
  readonly loopPasses: number;
  setRamp(ramp: SeqRamp): void;
  /** Volume 0–1 of a track (0 … WpSeq.tracks − 1), gliding. */
  setTrackVolume(track: number, volume: number): void;
  setTrackMute(track: number, muted: boolean): void;
  /** #204: attack and release in seconds (clamped to WpSeq limits) of a track in a curve; applies from the next onset
   *  or damping. WpCode.ok, or WpCode.invalidArgument for an unknown track or curve or a time that is not a number. */
  setTrackEnvelope(track: number, attack: number, release: number, curve: WpSeqCurve): Promise<number>;
  /** Beat at the end of the last rendered block. 1 before the first start. */
  readonly positionBeats: number;
  /** #203: `positionBeats` with the time it is due, from the same block (last reported state). */
  readonly timing: SeqTiming;
}
