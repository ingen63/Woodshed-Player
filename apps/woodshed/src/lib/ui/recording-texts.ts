// #4, #44, #113, #147, #157, #162 (#175): the texts of the recording button and of the switch «Armed» (messages.dart,
// recording_button.dart, armed_switch.dart).
import type { Translator } from '@woodshed/i18n';
import {
  type ArmProblem,
  maxThresholdDb,
  minThresholdDb,
  type PracticeRecordingPort,
  type RecordingError,
  type RecordingPort,
  type RecSource,
} from '../app/recording-port.ts';

/** #162: where the microphone is allowed and chosen: the settings of macOS, Windows or Linux, or the site settings of
 *  the browser (#157). */
export type MicSystem = 'mac' | 'windows' | 'linux' | 'browser';

/** #113/AK4, #157/AK6, #162/AK3: the microphone was refused; the hint names the setting of this system. `armed`: the
 *  hint of the switch «Armed» (#147/AK12). */
export function microphoneDeniedMessage(l: Translator, mic: MicSystem, armed = false): string {
  switch (mic) {
    case 'mac':
      return armed ? l.t('armedMicrophoneDenied') : l.t('recordingMicrophoneDenied');
    case 'windows':
      return armed ? l.t('armedMicrophoneDeniedWindows') : l.t('recordingMicrophoneDeniedWindows');
    case 'linux':
      return armed ? l.t('armedMicrophoneDeniedLinux') : l.t('recordingMicrophoneDeniedLinux');
    case 'browser':
      return armed ? l.t('armedMicrophoneDeniedBrowser') : l.t('recordingMicrophoneDeniedBrowser');
  }
}

/** #113, #157, #162: only silence came from the microphone; the hint names the input setting. */
export function microphoneSilentMessage(l: Translator, mic: MicSystem): string {
  switch (mic) {
    case 'mac':
      return l.t('recordingMicrophoneSilent');
    case 'windows':
      return l.t('recordingMicrophoneSilentWindows');
    case 'linux':
      return l.t('recordingMicrophoneSilentLinux');
    case 'browser':
      return l.t('recordingMicrophoneSilentBrowser');
  }
}

/** #44/AK1: the message of a recording error of the core (WpRecCode); the OSStatus stays a plain number. */
export function recordingErrorMessage(l: Translator, e: RecordingError): string {
  const byCode: Readonly<Record<number, () => string>> = {
    [-1]: () => l.t('recordingErrorInvalidPath'),
    [-2]: () => l.t('recordingErrorUnsupported'),
    [-3]: () => l.t('recordingErrorTap'),
    [-4]: () => l.t('recordingErrorTapFormat'),
    [-5]: () => l.t('recordingErrorNoOutput'),
    [-6]: () => l.t('recordingErrorAggregate'),
    [-7]: () => l.t('recordingErrorOutOfMemory'),
    [-8]: () => l.t('recordingErrorFile'),
    [-9]: () => l.t('recordingErrorIoProc'),
    [-10]: () => l.t('recordingErrorStart'),
    [-11]: () => l.t('recordingErrorNoInput'),
    [-12]: () => l.t('recordingErrorInvalidArgument'),
    [-13]: () => l.t('recordingErrorAccessDenied'),
  };
  const text = byCode[e.code]?.() ?? l.t('recordingErrorUnknown', { code: e.code });
  return e.osStatus === 0 ? text : `${text} (OSStatus ${String(e.osStatus)})`;
}

/** #113/AK1: name of a source in the source menu. */
export function recordingSourceLabel(l: Translator, s: RecSource): string {
  return s === 'system' ? l.t('recordingSourceSystem') : l.t('recordingSourceMicrophone');
}

/** The problem the recording button shows (a warning beside it); null: none. */
export function recordingProblem(l: Translator, r: RecordingPort, mic: MicSystem): string | null {
  const running = !r.reserved && r.phase !== 'idle';
  const source = running ? (r.recordingSource ?? r.source) : r.source;
  if (r.error !== null) return l.t('recordingFailed', { detail: recordingErrorMessage(l, r.error) });
  // #157/AK7, AK8: ended by itself in the browser
  if (r.interruption === 'background') return l.t('recordingStoppedInBackground');
  if (r.interruption === 'storageFull') return l.t('recordingStorageFull');
  if (r.interruption === 'failed') return l.t('recordingFailed', { detail: l.t('recordingErrorFile') });
  // #157/AK6, #162/AK3: the setting of this system or the website's permission
  if (r.microphoneDenied) return microphoneDeniedMessage(l, mic);
  if (r.silent) return source === 'microphone' ? microphoneSilentMessage(l, mic) : l.t('recordingSilent');
  return null;
}

/** #147/AK11, AK12: why the switch «Armed» went off. */
export function armedProblemMessage(
  l: Translator,
  p: ArmProblem,
  practice: PracticeRecordingPort,
  mic: MicSystem,
): string {
  switch (p) {
    case 'busy':
      return l.t('armedBusy');
    case 'microphoneDenied':
      return microphoneDeniedMessage(l, mic, true);
    case 'background':
      return l.t('armedStoppedInBackground');
    case 'storageFull':
      return l.t('armedStorageFull');
    case 'failed':
      return practice.recordingError === null
        ? l.t('armedFailed')
        : l.t('recordingFailed', { detail: recordingErrorMessage(l, practice.recordingError) });
  }
}

/** #147/AK10: position of a peak `level` (0–1) on a meter from `minThresholdDb` to 0 dBFS, 0–1. */
export function meterPosition(level: number): number {
  // Stryker disable next-line EqualityOperator: a level of 0 gives -Infinity dB below, which is clamped to 0 as well
  if (level <= 0) return 0;
  const db = (20 * Math.log(level)) / Math.LN10;
  return Math.min(Math.max((db - minThresholdDb) / (maxThresholdDb - minThresholdDb), 0), 1);
}

/** The system whose microphone setting the hints name: the browser for the web app, else the desktop system. */
export function micSystem(browser: boolean, platform: string): MicSystem {
  if (browser) return 'browser';
  return platform === 'windows' ? 'windows' : platform === 'linux' ? 'linux' : 'mac';
}

/** #30/AK10, #157/AK1: recording is offered in the browser (also on iPhone, iPad and Android) and on the desktop. */
export function recordingShown(browser: boolean, platform: string): boolean {
  return browser || platform === 'mac' || platform === 'windows' || platform === 'linux';
}
