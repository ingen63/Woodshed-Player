// #170/AK2: the codes of the TypeScript layer are those of the C API (wp_core.h).
import { describe, expect, it } from 'vitest';
import { setAudioSessionType } from './audio-session.ts';
import { TRIM_MIN_SECONDS, WpCode, WpRecArming, WpRecCode, WpRecGate, WpRecSource, WpSampleRate } from './types.ts';
import header from '../../audio-core/include/wp_core.h?raw';

function define(name: string): number {
  const m = new RegExp(`#define ${name} (-?[0-9.]+)`).exec(header);
  if (!m) throw new Error(`${name} missing in wp_core.h`);
  return Number(m[1]);
}

describe('#170/AK2 codes as in wp_core.h', () => {
  const codes: [keyof typeof WpCode, string][] = [
    ['ok', 'WP_OK'],
    ['invalidArgument', 'WP_ERR_INVALID_ARGUMENT'],
    ['fileNotFound', 'WP_ERR_FILE_NOT_FOUND'],
    ['unsupportedFormat', 'WP_ERR_UNSUPPORTED_FORMAT'],
    ['deviceUnavailable', 'WP_ERR_DEVICE_UNAVAILABLE'],
    ['outOfMemory', 'WP_ERR_OUT_OF_MEMORY'],
    ['fileUnreadable', 'WP_ERR_FILE_UNREADABLE'],
    ['cancelled', 'WP_ERR_CANCELLED'],
    ['busy', 'WP_ERR_BUSY'],
    ['unsupportedSampleRate', 'WP_ERR_UNSUPPORTED_SAMPLE_RATE'],
    ['multipleTracks', 'WP_ERR_MULTIPLE_TRACKS'],
    ['fragmented', 'WP_ERR_FRAGMENTED'],
    ['encoderUnavailable', 'WP_ERR_ENCODER_UNAVAILABLE'],
    ['fileUnwritable', 'WP_ERR_FILE_UNWRITABLE'],
    ['loadIdle', 'WP_LOAD_IDLE'],
    ['loadRunning', 'WP_LOAD_RUNNING'],
    ['loadReady', 'WP_LOAD_READY'],
  ];
  it.each(codes)('%s is %s', (key, name) => {
    expect(WpCode[key]).toBe(define(name));
  });

  it('sample rates and the shortest trim', () => {
    expect(WpSampleRate.min).toBe(define('WP_MIN_SAMPLE_RATE'));
    expect(WpSampleRate.max).toBe(define('WP_MAX_SAMPLE_RATE'));
    expect(TRIM_MIN_SECONDS).toBe(define('WP_TRIM_MIN_SECONDS'));
  });
});

describe('#44 #113 #140 recording codes as in wp_core.h', () => {
  const recCodes: [keyof typeof WpRecCode, string][] = [
    ['invalidPath', 'WP_REC_ERR_INVALID_PATH'],
    ['unsupported', 'WP_REC_ERR_UNSUPPORTED'],
    ['tap', 'WP_REC_ERR_TAP'],
    ['tapFormat', 'WP_REC_ERR_TAP_FORMAT'],
    ['noOutput', 'WP_REC_ERR_NO_OUTPUT'],
    ['aggregate', 'WP_REC_ERR_AGGREGATE'],
    ['outOfMemory', 'WP_REC_ERR_OUT_OF_MEMORY'],
    ['file', 'WP_REC_ERR_FILE'],
    ['ioProc', 'WP_REC_ERR_IO_PROC'],
    ['start', 'WP_REC_ERR_START'],
    ['noInput', 'WP_REC_ERR_NO_INPUT'],
    ['invalidArgument', 'WP_REC_ERR_INVALID_ARGUMENT'],
    ['accessDenied', 'WP_REC_ERR_ACCESS_DENIED'],
  ];
  it.each(recCodes)('%s is %s', (key, name) => {
    expect(WpRecCode[key]).toBe(define(name));
  });

  it('gates and sources', () => {
    expect(WpRecGate).toEqual({
      off: define('WP_REC_GATE_OFF'),
      armed: define('WP_REC_GATE_ARMED'),
      recording: define('WP_REC_GATE_RECORDING'),
      done: define('WP_REC_GATE_DONE'),
    });
    expect(WpRecSource).toEqual({ system: define('WP_REC_SOURCE_SYSTEM'), microphone: define('WP_REC_SOURCE_MIC') });
  });

  it('#140 #147 the defaults of an armed recording are those of sound_gate.hpp and wp_types.dart', () => {
    expect(WpRecArming).toEqual({ defaultThresholdDb: -50, defaultSilenceSeconds: 5, defaultTailSeconds: 2 });
  });
});

describe('#97/AK6 output rate', () => {
  it('keeps rates up to the maximum and limits faster ones', () => {
    expect(WpSampleRate.output(48000)).toBe(48000);
    expect(WpSampleRate.output(192000)).toBe(192000);
    expect(WpSampleRate.output(192001)).toBe(192000);
    expect(WpSampleRate.output(384000)).toBe(192000);
  });
});

describe('#158 audio session', () => {
  it('sets the type where the browser has the Audio Session API', () => {
    const nav = { audioSession: { type: 'auto' } };
    expect(setAudioSessionType('playback', nav)).toBe(true);
    expect(nav.audioSession.type).toBe('playback');
    expect(setAudioSessionType('play-and-record', nav)).toBe(true);
    expect(nav.audioSession.type).toBe('play-and-record');
  });

  it('is false without the API or when the browser refuses the value', () => {
    expect(setAudioSessionType('playback', {})).toBe(false);
    expect(setAudioSessionType('playback', { audioSession: null })).toBe(false);
    expect(setAudioSessionType('playback', { audioSession: 'x' })).toBe(false);
    const readOnly = {
      audioSession: Object.defineProperty({}, 'type', {
        set() {
          throw new TypeError('read-only');
        },
      }),
    };
    expect(setAudioSessionType('playback', readOnly)).toBe(false);
  });

  it('uses the navigator of the page by default', () => {
    const nav = globalThis.navigator as unknown as { audioSession?: unknown };
    const before = nav.audioSession;
    try {
      Object.defineProperty(globalThis.navigator, 'audioSession', { value: { type: 'auto' }, configurable: true });
      expect(setAudioSessionType('playback')).toBe(true);
      expect((globalThis.navigator as unknown as { audioSession: { type: string } }).audioSession.type).toBe(
        'playback',
      );
    } finally {
      Object.defineProperty(globalThis.navigator, 'audioSession', { value: before, configurable: true });
    }
  });
});
