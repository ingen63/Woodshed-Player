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
