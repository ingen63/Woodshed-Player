// #170 (docs/UMBAUPLAN-TAURI.md, M3): codes and values of the audio core as in wp_core.h, mirrored from
// app/packages/wp_core/lib/wp_types.dart.

/** Result and error codes of the core (`WP_OK`, `WP_ERR_*`), and the states of a load. */
export const WpCode = {
  ok: 0,
  invalidArgument: -1,
  fileNotFound: -2,
  unsupportedFormat: -3,
  deviceUnavailable: -4,
  outOfMemory: -5,
  fileUnreadable: -6,
  cancelled: -7,
  busy: -8,
  unsupportedSampleRate: -9,
  /** #120: trimming an MP4 with several audio tracks. */
  multipleTracks: -10,
  /** #120: trimming a fragmented MP4. */
  fragmented: -11,
  /** #141: MP3 export without its encoder library (LAME). */
  encoderUnavailable: -12,
  /** #141: the exported file cannot be written. */
  fileUnwritable: -13,
  /** #188: sequencer: sample id unknown or removed. */
  unknownSample: -14,
  /** #188: sequencer: event in the past. */
  inPast: -15,
  /** #188: sequencer: started without events. */
  emptyPlan: -16,
  /** #188: sequencer: sample still planned. */
  sampleInUse: -17,

  loadIdle: 0,
  loadRunning: 1,
  loadReady: 2,
} as const;

/** Range of sample rates the core accepts (`WP_MIN_SAMPLE_RATE`, `WP_MAX_SAMPLE_RATE`, #76, #97). */
export const WpSampleRate = {
  min: 8000,
  max: 192000,
  /**
   * Rate to run an output at whose own rate is `deviceRate`: its own rate up to `max`, `max` above it; the
   * platform converts to the hardware rate (#97/AK6, as `wp::outputRate` in the core).
   */
  output(deviceRate: number): number {
    return Math.min(deviceRate, WpSampleRate.max);
  },
};

/** Waveform (#28): lowest and highest sample per section. */
export interface Waveform {
  readonly min: Float32Array;
  readonly max: Float32Array;
}

/**
 * #116: a file trimmed by the core: its bytes and where it starts and ends in the old file (seconds), or the
 * error code (`WpCode`, < 0) with no bytes.
 */
export interface Trimmed {
  readonly code: number;
  readonly bytes: Uint8Array | null;
  readonly start: number;
  readonly end: number;
}

/** Shortest part a trim may leave (WP_TRIM_MIN_SECONDS). */
export const TRIM_MIN_SECONDS = 1;

/** #44: error codes of `wp_rec_start*` (`WP_REC_ERR_*`), as WpRecCode of wp_types.dart. */
export const WpRecCode = {
  invalidPath: -1,
  unsupported: -2,
  tap: -3,
  tapFormat: -4,
  noOutput: -5,
  aggregate: -6,
  outOfMemory: -7,
  file: -8,
  ioProc: -9,
  start: -10,
  /** #113: no input device (microphone) or it could not be opened. */
  noInput: -11,
  /** #140: threshold or pause of an armed recording out of range. */
  invalidArgument: -12,
  /** #162: the system refuses access to the microphone (the privacy setting of Windows). */
  accessDenied: -13,
} as const;

/** #140: states of an armed recording (`WP_REC_GATE_*`). */
export const WpRecGate = {
  /** No recording, or one started without arming. */
  off: 0,
  /** Recording the source, nothing written until the first sound. */
  armed: 1,
  /** Sound came: written from 1 s before the first sound. */
  recording: 2,
  /** Silence long enough: the file ends the tail after the last sound; stop the recording. */
  done: 3,
} as const;

/** #113: sources of a recording (`WP_REC_SOURCE_*`). */
export const WpRecSource = {
  /** System audio without Woodshed Player's own sound (#4, #118). */
  system: 0,
  /** Default input device of the system (#113). */
  microphone: 1,
} as const;

/** #140, #147: settings of an armed recording and their defaults, as in sound_gate.hpp. */
export const WpRecArming = {
  defaultThresholdDb: -50,
  defaultSilenceSeconds: 5,
  /** Kept after the last sound unless another tail is given (the command line). */
  defaultTailSeconds: 2,
} as const;

/** #188, #193: limits of the sample sequencer (`WP_SEQ_*`). Beats count from 1. */
export const WpSeq = {
  tracks: 16,
  maxSamples: 256,
  maxEvents: 65536,
  maxVoices: 128,
  minBpm: 20,
  maxBpm: 300,
  /** Bytes of one `wp_seq_event`. */
  eventBytes: 32,
  /** #204: limits of the envelope per track (seconds). */
  maxAttackSeconds: 0.1,
  minReleaseSeconds: 0.001,
  maxReleaseSeconds: 0.5,
} as const;

/** #204: curves of the envelope per track (`WP_SEQ_CURVE_*`); x runs from 0 to 1 over the release time, fading in
 *  follows the same curve mirrored in time. */
export const WpSeqCurve = {
  /** 1 − x */
  linear: 0,
  /** (1 − x)², like a natural decay */
  parabola: 1,
  /** ½·(1 + cos πx), without a kink */
  sCurve: 2,
} as const;
export type WpSeqCurve = (typeof WpSeqCurve)[keyof typeof WpSeqCurve];

/** #193: one planned sample of the sequencer, as `wp_seq_event` (and SeqEvent of tauri-audio). */
export interface SeqEvent {
  /** Start in beats, from 1 (fractions allowed). */
  readonly beat: number;
  /** Sample id from loading. */
  readonly sample: number;
  /** 0–1, default 1. */
  readonly volume?: number;
  /** -1 left only, 0 unchanged (default), 1 right only. */
  readonly pan?: number;
  /** In beats, then damped; 0 (default) is the whole sample. */
  readonly length?: number;
  /** 0 … WpSeq.tracks − 1, default 0. */
  readonly track?: number;
}

/** #203: a beat of the sequencer and the time it is due (as SeqTiming of tauri-audio): in the browser seconds of the
 *  AudioContext, natively seconds of the core's monotonic clock; null before the first block. */
export interface SeqTiming {
  readonly beat: number;
  readonly time: number | null;
}

/** #193: tempo increase of the sequencer per loop pass (as SeqRamp of tauri-audio). */
export interface SeqRamp {
  readonly enabled: boolean;
  readonly start: number;
  readonly target: number;
  readonly step: number;
  readonly everyPasses: number;
}

/** #193: `events` as the bytes of `wp_seq_event[]` (little endian), as the worklet takes them. */
export function packSeqEvents(events: readonly SeqEvent[]): ArrayBuffer {
  const buffer = new ArrayBuffer(events.length * WpSeq.eventBytes);
  const view = new DataView(buffer);
  events.forEach((e, i) => {
    const o = i * WpSeq.eventBytes;
    view.setFloat64(o, e.beat, true);
    view.setFloat64(o + 8, e.length ?? 0, true);
    view.setFloat32(o + 16, e.volume ?? 1, true);
    view.setFloat32(o + 20, e.pan ?? 0, true);
    view.setInt32(o + 24, e.sample, true);
    view.setInt32(o + 28, e.track ?? 0, true);
  });
  return buffer;
}
