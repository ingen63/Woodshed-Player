// #4, #44, #113, #147, #157, #162 (#175): the texts of the recording button and of the switch «Armed», as
// app/test/recording_messages_test.dart and app/test/armed_switch_test.dart check them.
import { translator } from '@woodshed/i18n';
import { describe, expect, it } from 'vitest';
import { DemoPracticeRecording, DemoRecording } from '../../demo/demo-recording.ts';
import {
  armedProblemMessage,
  meterPosition,
  micSystem,
  microphoneDeniedMessage,
  microphoneSilentMessage,
  recordingErrorMessage,
  recordingProblem,
  recordingShown,
  recordingSourceLabel,
} from './recording-texts.ts';

const de = translator('de');
const en = translator('en');
const codes = [-1, -2, -3, -4, -5, -6, -7, -8, -9, -10, -11, -12, -13];
const msg = (l: typeof en, code: number, osStatus = 0): string => recordingErrorMessage(l, { code, osStatus });

describe('#44 recording errors in the language of the UI', () => {
  it('#44/AK4 every recording error code has its own text in German and English', () => {
    for (const l of [de, en]) {
      const texts = new Set(codes.map((c) => msg(l, c)));
      expect(texts.size).toBe(codes.length);
      expect(texts).not.toContain(msg(l, -99));
    }
    for (const c of codes) expect(msg(de, c)).not.toBe(msg(en, c));
    expect(msg(en, -99)).toBe(en.t('recordingErrorUnknown', { code: -99 }));
  });

  it('#44/AK2 the OSStatus stays a plain number, only when there is one', () => {
    for (const c of [...codes, -99]) {
      expect(msg(en, c, -50)).toBe(`${msg(en, c)} (OSStatus -50)`);
      expect(msg(de, c, -50)).toContain('OSStatus -50');
    }
    expect(msg(en, -5)).not.toContain('OSStatus');
  });
});

describe('#113 #157 #162 microphone hints per system', () => {
  it('#162/AK3 #157/AK6 the hint names the setting of the system; «Armed» has its own', () => {
    expect(['mac', 'windows', 'linux', 'browser'].map((m) => microphoneDeniedMessage(en, m as 'mac'))).toEqual([
      en.t('recordingMicrophoneDenied'),
      en.t('recordingMicrophoneDeniedWindows'),
      en.t('recordingMicrophoneDeniedLinux'),
      en.t('recordingMicrophoneDeniedBrowser'),
    ]);
    expect(['mac', 'windows', 'linux', 'browser'].map((m) => microphoneDeniedMessage(en, m as 'mac', true))).toEqual([
      en.t('armedMicrophoneDenied'),
      en.t('armedMicrophoneDeniedWindows'),
      en.t('armedMicrophoneDeniedLinux'),
      en.t('armedMicrophoneDeniedBrowser'),
    ]);
    expect(['mac', 'windows', 'linux', 'browser'].map((m) => microphoneSilentMessage(de, m as 'mac'))).toEqual([
      de.t('recordingMicrophoneSilent'),
      de.t('recordingMicrophoneSilentWindows'),
      de.t('recordingMicrophoneSilentLinux'),
      de.t('recordingMicrophoneSilentBrowser'),
    ]);
  });

  it('the system follows the browser first, then the platform', () => {
    expect(micSystem(true, 'windows')).toBe('browser');
    expect(micSystem(false, 'windows')).toBe('windows');
    expect(micSystem(false, 'linux')).toBe('linux');
    expect(micSystem(false, 'mac')).toBe('mac');
  });

  it('#30/AK10 #157/AK1 recording is offered in the browser and on the desktop', () => {
    expect(['mac', 'windows', 'linux', 'ios', 'android'].map((p) => recordingShown(false, p))).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
    expect(recordingShown(true, 'ios')).toBe(true);
  });

  it('#113/AK1 the sources have their names', () => {
    expect(recordingSourceLabel(en, 'system')).toBe(en.t('recordingSourceSystem'));
    expect(recordingSourceLabel(en, 'microphone')).toBe(en.t('recordingSourceMicrophone'));
  });
});

describe('#4 #157 the problem beside the recording button', () => {
  it('an error first, then the interruptions, the refused microphone and silence', () => {
    const r = new DemoRecording();
    expect(recordingProblem(en, r, 'mac')).toBeNull();
    r.silent = true;
    expect(recordingProblem(en, r, 'mac')).toBe(en.t('recordingSilent'));
    r.source = 'microphone';
    expect(recordingProblem(en, r, 'windows')).toBe(en.t('recordingMicrophoneSilentWindows'));
    // a running recording names the silence of its own source
    r.phase = 'recording';
    r.recordingSource = 'system';
    expect(recordingProblem(en, r, 'windows')).toBe(en.t('recordingSilent'));
    r.recordingSource = null;
    expect(recordingProblem(en, r, 'windows')).toBe(en.t('recordingMicrophoneSilentWindows'));
    r.reserved = true;
    expect(recordingProblem(en, r, 'windows')).toBe(en.t('recordingMicrophoneSilentWindows'));
    r.microphoneDenied = true;
    expect(recordingProblem(en, r, 'browser')).toBe(en.t('recordingMicrophoneDeniedBrowser'));
    r.interruption = 'failed';
    expect(recordingProblem(en, r, 'mac')).toBe(en.t('recordingFailed', { detail: en.t('recordingErrorFile') }));
    r.interruption = 'storageFull';
    expect(recordingProblem(en, r, 'mac')).toBe(en.t('recordingStorageFull'));
    r.interruption = 'background';
    expect(recordingProblem(en, r, 'mac')).toBe(en.t('recordingStoppedInBackground'));
    r.error = { code: -11, osStatus: 0 };
    expect(recordingProblem(en, r, 'mac')).toBe(en.t('recordingFailed', { detail: en.t('recordingErrorNoInput') }));
  });
});

describe('#147 the switch «Armed»', () => {
  it('#147/AK10 the meter runs from -60 to 0 dBFS', () => {
    expect(meterPosition(0)).toBe(0);
    expect(meterPosition(-1)).toBe(0);
    expect(meterPosition(1)).toBe(1);
    expect(meterPosition(2)).toBe(1);
    expect(meterPosition(0.001)).toBeCloseTo(0, 9); // -60 dBFS
    expect(meterPosition(0.0001)).toBe(0);
    expect(meterPosition(0.0316228)).toBeCloseTo(0.5, 4); // -30 dBFS
  });

  it('#147/AK11 #147/AK12 #157/AK7 every problem has its own text; the failure of the core is named', () => {
    const p = new DemoPracticeRecording();
    expect(armedProblemMessage(de, 'failed', p, 'mac')).toBe(de.t('armedFailed'));
    expect(armedProblemMessage(de, 'busy', p, 'mac')).toBe(de.t('armedBusy'));
    expect(armedProblemMessage(de, 'background', p, 'browser')).toBe(de.t('armedStoppedInBackground'));
    expect(armedProblemMessage(de, 'storageFull', p, 'browser')).toBe(de.t('armedStorageFull'));
    expect(armedProblemMessage(de, 'microphoneDenied', p, 'linux')).toBe(de.t('armedMicrophoneDeniedLinux'));
    p.recordingError = { code: -11, osStatus: 0 };
    expect(armedProblemMessage(de, 'failed', p, 'mac')).toBe(
      de.t('recordingFailed', { detail: de.t('recordingErrorNoInput') }),
    );
  });
});

describe('#44 #4 recording texts in detail', () => {
  it('#44/AK1 each code of the core has the text of its own error', () => {
    const keys = [
      'recordingErrorInvalidPath',
      'recordingErrorUnsupported',
      'recordingErrorTap',
      'recordingErrorTapFormat',
      'recordingErrorNoOutput',
      'recordingErrorAggregate',
      'recordingErrorOutOfMemory',
      'recordingErrorFile',
      'recordingErrorIoProc',
      'recordingErrorStart',
      'recordingErrorNoInput',
      'recordingErrorInvalidArgument',
      'recordingErrorAccessDenied',
    ] as const;
    expect(codes.map((c) => msg(en, c))).toEqual(keys.map((k) => en.t(k)));
    for (const c of codes) expect(msg(en, -c)).toBe(en.t('recordingErrorUnknown', { code: -c }));
  });

  it('the silence is that of the source being recorded only while a recording runs and is not reserved', () => {
    const r = new DemoRecording();
    r.silent = true;
    r.source = 'microphone';
    r.recordingSource = 'system';
    const mic = en.t('recordingMicrophoneSilentWindows');
    expect(recordingProblem(en, r, 'windows')).toBe(mic);
    r.reserved = true;
    expect(recordingProblem(en, r, 'windows')).toBe(mic);
    r.phase = 'recording';
    expect(recordingProblem(en, r, 'windows')).toBe(mic);
    r.reserved = false;
    expect(recordingProblem(en, r, 'windows')).toBe(en.t('recordingSilent'));
  });
});
