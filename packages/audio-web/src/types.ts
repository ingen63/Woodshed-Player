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
