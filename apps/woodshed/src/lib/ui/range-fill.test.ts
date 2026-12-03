import { describe, expect, it } from 'vitest';
import { fillPercent } from './range-fill.ts';

describe('#175 the filled part of a slider', () => {
  it('share of the value between min and max, clamped', () => {
    expect(fillPercent(0.75, 0.1, 2)).toBeCloseTo((0.65 / 1.9) * 100, 9);
    expect(fillPercent(0, 0, 1)).toBe(0);
    expect(fillPercent(1, 0, 1)).toBe(100);
    expect(fillPercent(-1, 0, 1)).toBe(0);
    expect(fillPercent(2, 0, 1)).toBe(100);
    expect(fillPercent(5, 5, 5)).toBe(0);
    expect(fillPercent(5, 6, 5)).toBe(0);
  });
});
