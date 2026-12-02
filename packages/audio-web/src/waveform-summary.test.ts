// #170/AK2: the waveform summary as app/test/waveform_summary_test.dart (#28).
import { describe, expect, it } from 'vitest';
import { WaveformSummary } from './waveform-summary.ts';

const f = (...v: number[]) => new Float32Array(v);

describe('#170/AK2 WaveformSummary', () => {
  it('binsFor: 200 per second, at least 1, at most 400000', () => {
    expect(WaveformSummary.binsFor(1)).toBe(200);
    expect(WaveformSummary.binsFor(1.001)).toBe(201);
    expect(WaveformSummary.binsFor(0)).toBe(1);
    expect(WaveformSummary.binsFor(-3)).toBe(1);
    expect(WaveformSummary.binsFor(2000)).toBe(400000);
    expect(WaveformSummary.binsFor(5000)).toBe(400000);
  });

  it('refuses mins and maxs of different length', () => {
    expect(() => new WaveformSummary(1, f(0), f(0, 1))).toThrow(new RangeError('mins and maxs differ in length'));
  });

  it('is null without data, sections or range', () => {
    expect(new WaveformSummary(1, f(), f()).query(0, 1, 4)).toBeNull();
    const s = new WaveformSummary(1, f(-1, -2), f(1, 2));
    expect(s.query(0, 1, 0)).toBeNull();
    expect(s.query(0, 1, -1)).toBeNull();
    expect(new WaveformSummary(0, f(-1), f(1)).query(0, 1, 1)).toBeNull();
    expect(new WaveformSummary(-1, f(-1), f(1)).query(0, 1, 1)).toBeNull();
    expect(s.query(0.5, 0.5, 1)).toBeNull();
    expect(s.query(0.6, 0.5, 1)).toBeNull();
    expect(s.query(2, 3, 1)).toBeNull(); // both after the end
  });

  it('combines the fine sections into the requested ones', () => {
    // 4 sections over 2 s
    const s = new WaveformSummary(2, f(-0.1, -0.4, -0.2, -0.3), f(0.1, 0.5, 0.2, 0.3));
    expect(s.length).toBe(4);
    const all = s.query(0, 2, 2)!;
    expect(Array.from(all.min)).toEqual([f(-0.4)[0], f(-0.3)[0]]);
    expect(Array.from(all.max)).toEqual([f(0.5)[0], f(0.3)[0]]);
    const one = s.query(0, 2, 1)!;
    expect(one.min[0]).toBeCloseTo(-0.4);
    expect(one.max[0]).toBeCloseTo(0.5);
  });

  it('takes at least one section and clamps the range to the title', () => {
    const s = new WaveformSummary(2, f(-0.1, -0.4, -0.2, -0.3), f(0.1, 0.5, 0.2, 0.3));
    // more sections than data: each takes the section it starts in
    const fine = s.query(0, 2, 8)!;
    expect(Array.from(fine.max).map((v) => Math.round(v * 10))).toEqual([1, 1, 5, 5, 2, 2, 3, 3]);
    // start before 0 and end after the title count as 0 and 2
    const clamped = s.query(-5, 9, 2)!;
    expect(Array.from(clamped.max).map((v) => Math.round(v * 10))).toEqual([5, 3]);
    // a range inside one section
    const inside = s.query(0.6, 0.9, 1)!;
    expect(Math.round(inside.max[0]! * 10)).toBe(5);
    expect(Math.round(inside.min[0]! * 10)).toBe(-4);
    // a range that starts later: its sections divide only the range
    const later = s.query(1, 2, 2)!;
    expect(Array.from(later.max).map((v) => Math.round(v * 10))).toEqual([2, 3]);
    expect(Array.from(later.min).map((v) => Math.round(v * 10))).toEqual([-2, -3]);
    // the last section of the title
    const last = s.query(1.9, 2, 1)!;
    expect(Math.round(last.max[0]! * 10)).toBe(3);
  });

  it('finds the extremes anywhere in a section, not only at its start', () => {
    const s = new WaveformSummary(1, f(0, -0.9, 0, 0), f(0, 0.9, 0, 0));
    const w = s.query(0, 1, 1)!;
    expect(w.min[0]).toBeCloseTo(-0.9);
    expect(w.max[0]).toBeCloseTo(0.9);
    const later = new WaveformSummary(1, f(-0.1, -0.2, -0.3, -0.05), f(0.1, 0.2, 0.3, 0.05)).query(0, 1, 1)!;
    expect(later.min[0]).toBeCloseTo(-0.3);
    expect(later.max[0]).toBeCloseTo(0.3);
  });
});
