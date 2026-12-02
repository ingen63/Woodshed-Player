// Ported from the time format part of app/test/widget_test.dart (#19); the speed with a decimal comma (#43) is a text
// of the UI and follows with i18n (M7). Plus the rules of Dart's `double.tryParse` that parseTime relies on (#173).
import { describe, expect, it } from 'vitest';
import {
  dartTryParseDouble,
  fileStamp,
  formatTime,
  formatTimeField,
  formatTimePrecise,
  parseTime,
} from './time-format.ts';

describe('formatTime (mm:ss as the old app, #19)', () => {
  it('minutes and seconds with two digits', () => {
    expect(formatTime(0)).toBe('00:00');
    expect(formatTime(59.9)).toBe('00:59');
    expect(formatTime(61)).toBe('01:01');
    expect(formatTime(3599)).toBe('59:59');
  });
  it('from an hour with hours', () => {
    expect(formatTime(3661)).toBe('1:01:01');
    expect(formatTime(3600)).toBe('1:00:00');
    expect(formatTime(36000 + 59 * 60 + 59)).toBe('10:59:59');
  });
  it('invalid values give 00:00', () => {
    expect(formatTime(-3)).toBe('00:00');
    expect(formatTime(Number.NaN)).toBe('00:00');
    expect(formatTime(Number.POSITIVE_INFINITY)).toBe('00:00');
  });
  it('a time field with tenths only where needed', () => {
    expect(formatTimeField(83)).toBe('01:23');
    expect(formatTimeField(83.46)).toBe('01:23.5');
    expect(formatTimeField(83.04)).toBe('01:23');
    expect(formatTimeField(82.96)).toBe('01:23');
    expect(formatTimeField(83.06)).toBe('01:23.1');
  });
  it('tenths are rounded, a whole second carries over', () => {
    expect(formatTimePrecise(83.46)).toBe('01:23.5');
    expect(formatTimePrecise(59.96)).toBe('01:00.0');
    expect(formatTimePrecise(0.04)).toBe('00:00.0');
    expect(formatTimePrecise(0.05)).toBe('00:00.1');
    expect(formatTimePrecise(3661.2)).toBe('1:01:01.2');
  });
});

describe('parseTime', () => {
  it('valid inputs', () => {
    expect(parseTime('83')).toBe(83);
    expect(parseTime('1:23')).toBe(83);
    expect(parseTime('01:23.5')).toBe(83.5);
    expect(parseTime('01:23,5')).toBe(83.5);
    expect(parseTime('1:02:05')).toBe(3725);
    expect(parseTime(' 1:23 ')).toBe(83);
    expect(parseTime('1: 23')).toBe(83);
    expect(parseTime('0:59')).toBe(59);
  });
  it('invalid inputs give null', () => {
    for (const t of ['', 'abc', '1:60', '-3', '1:2:3:4', ' ', 'Infinity', '1:NaN', '0x10', '1:', ':5']) {
      expect(parseTime(t), t).toBeNull();
    }
  });
});

it('fileStamp without colons', () => {
  expect(fileStamp(new Date(2026, 0, 2, 3, 4, 5))).toBe('2026-01-02 03.04.05');
  expect(fileStamp(new Date(2026, 10, 16, 14, 5, 9))).toBe('2026-11-16 14.05.09');
});

describe('#173 double.tryParse of Dart', () => {
  it('reads what Dart reads', () => {
    expect(dartTryParseDouble('3.14')).toBe(3.14);
    expect(dartTryParseDouble('  3.14 \u0085')).toBe(3.14);
    expect(dartTryParseDouble('0.')).toBe(0);
    expect(dartTryParseDouble('.5')).toBe(0.5);
    expect(dartTryParseDouble('-1.e3')).toBe(-1000);
    expect(dartTryParseDouble('1234E+7')).toBe(1234e7);
    expect(dartTryParseDouble('+.12e-9')).toBe(0.12e-9);
    expect(dartTryParseDouble('Infinity')).toBe(Number.POSITIVE_INFINITY);
    expect(dartTryParseDouble('-Infinity')).toBe(Number.NEGATIVE_INFINITY);
    expect(dartTryParseDouble('NaN')).toBeNaN();
    expect(dartTryParseDouble('-NaN')).toBeNaN();
  });
  it('gives null for what Dart rejects', () => {
    for (const t of ['', ' ', '.', 'e5', '1e', '0x10', '1_000', '1.2.3', 'inf', 'nan', '1 2', '--1', 'a1', '1a']) {
      expect(dartTryParseDouble(t), t).toBeNull();
    }
  });
});
