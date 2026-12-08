// #173: the Dart behaviour the ported modules rely on, checked against the Dart VM (values printed by `dart run`).
import { describe, expect, it, vi } from 'vitest';
import { FormatError, dartDoubleString, dartTrim, parseDartInt, periodicTimer, type PeriodicTimer } from './dart.ts';

describe('#173 Dart core behaviour', () => {
  it('trim also takes NEL, as Dart', () => {
    expect(dartTrim('  x\u0085﻿')).toBe('x');
    expect(dartTrim('\u0085a b\u0085')).toBe('a b');
    expect(dartTrim('')).toBe('');
  });

  it('#200/AK2 trim stays linear and keeps inner whitespace', () => {
    expect(dartTrim(' \t\u0085 ')).toBe('');
    expect(dartTrim('a \u0085 b')).toBe('a \u0085 b');
    expect(dartTrim('\u00a0\u2028x\u3000')).toBe('x');
    const long = `${' '.repeat(100_000)}x${' '.repeat(100_000)}y`;
    const t0 = performance.now();
    expect(dartTrim(long)).toBe(long.trimStart());
    expect(performance.now() - t0).toBeLessThan(200);
  });

  it('int.parse: whitespace, sign, hex; nothing else', () => {
    expect(parseDartInt(' 12')).toBe(12);
    expect(parseDartInt('12 ')).toBe(12);
    expect(parseDartInt(' 12')).toBe(12);
    expect(parseDartInt('+5')).toBe(5);
    expect(parseDartInt('-7')).toBe(-7);
    expect(parseDartInt('0x1F')).toBe(31);
    expect(parseDartInt('0X10')).toBe(16);
    expect(parseDartInt('-0x10')).toBe(-16);
    for (const s of ['1_0', '0b1', '', '1.0', '1e3', 'x', '0x', '--1', '1 2']) {
      expect(() => parseDartInt(s), s).toThrow(FormatError);
    }
  });

  it('double.toString of the VM', () => {
    expect(dartDoubleString(47)).toBe('47.0');
    expect(dartDoubleString(-0)).toBe('-0.0');
    expect(dartDoubleString(0)).toBe('0.0');
    expect(dartDoubleString(0.8)).toBe('0.8');
    expect(dartDoubleString(1e21)).toBe('1e+21');
    expect(dartDoubleString(1e-7)).toBe('1e-7');
    expect(dartDoubleString(123456789012345680000)).toBe('123456789012345680000.0');
    expect(new FormatError('x').name).toBe('FormatError');
  });
});

describe('#202 periodicTimer, as Timer.periodic of Dart', () => {
  it('ticks every interval with itself until cancelled', () => {
    vi.useFakeTimers();
    try {
      const ticks: PeriodicTimer[] = [];
      const timer = periodicTimer(50, (t) => ticks.push(t));
      vi.advanceTimersByTime(49);
      expect(ticks).toHaveLength(0);
      vi.advanceTimersByTime(51);
      expect(ticks).toEqual([timer, timer]);
      timer.cancel();
      vi.advanceTimersByTime(500);
      expect(ticks).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
