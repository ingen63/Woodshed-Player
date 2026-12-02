// #141/AK5–AK7: ported from app/test/export_test.dart (same cases, same expected values).
import { describe, expect, it } from 'vitest';
import { exportBaseName, uniqueExportName } from './export-name.ts';

describe('#141/AK5, AK6 exportBaseName', () => {
  it('title, artist and year', () => {
    expect(exportBaseName('Minor Swing', 'Trio', 1937)).toBe('Minor Swing - Trio - 1937');
  });
  it('a missing part drops out with its dash', () => {
    expect(exportBaseName('Minor Swing', null, 1937)).toBe('Minor Swing - 1937');
    expect(exportBaseName('Minor Swing', 'Trio', null)).toBe('Minor Swing - Trio');
    expect(exportBaseName('Minor Swing', null, null)).toBe('Minor Swing');
    expect(exportBaseName('Minor Swing', '  ', null)).toBe('Minor Swing');
  });
  it('characters a file name may not hold become a dash, spaces go', () => {
    expect(exportBaseName(' AC/DC: Live ', 'A\\B', null)).toBe('AC-DC- Live - A-B');
    expect(exportBaseName('Tab\there', 'Line\nbreak', 7)).toBe('Tab-here - Line-break - 0007');
    expect(exportBaseName('a\x00b\x1fc\x7fd\x20e', null, null)).toBe('a-b-c-d e');
  });
});

describe('#141/AK7 uniqueExportName', () => {
  it('free name, then (2), (3)', () => {
    expect(uniqueExportName('A', () => false)).toBe('A.mp3');
    const taken = new Set(['A.mp3', 'A (2).mp3']);
    expect(uniqueExportName('A', (n) => taken.has(n))).toBe('A (3).mp3');
    expect(uniqueExportName('A', (n) => n === 'A.mp3')).toBe('A (2).mp3');
    expect(uniqueExportName('A', () => false, 'wav')).toBe('A.wav');
  });
});
