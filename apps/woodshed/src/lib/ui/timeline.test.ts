// #175: the arithmetic of the timeline (timeline.dart, #28) and of the ramp ladder (player_view.dart, #29).
import { describe, expect, it } from 'vitest';
import { PlaybackSettings } from '@woodshed/storage';
import {
  axisTimes,
  ladderBar,
  ladderLabelEvery,
  rampLadder,
  rampNow,
  timeAt,
  timelineWindow,
  waveBars,
  xOf,
} from './timeline.ts';

describe('#28 the window of the detailed waveform', () => {
  it('around the loop: a quarter of its length on both sides, at least 1 s, within the track', () => {
    expect(timelineWindow(0, 228, [42, 58.5])).toEqual([37.875, 62.625]);
    expect(timelineWindow(0, 228, [10, 12])).toEqual([9, 13]);
    expect(timelineWindow(0, 228, [0.5, 2])).toEqual([0, 3]);
    expect(timelineWindow(0, 60, [50, 59.5])).toEqual([47.625, 60]);
  });

  it('without a loop the 30-second page of the position; the last page ends with the track', () => {
    expect(timelineWindow(0, 228, null)).toEqual([0, 30]);
    expect(timelineWindow(51.3, 228, null)).toEqual([30, 60]);
    expect(timelineWindow(60, 228, null)).toEqual([60, 90]);
    expect(timelineWindow(220, 228, null)).toEqual([198, 228]);
    expect(timelineWindow(10, 20, null)).toEqual([0, 20]);
  });
});

describe('#28 places and times on a lane', () => {
  it('x of a time and the time at x, both clamped', () => {
    expect(xOf(45, [30, 60], 300)).toBe(150);
    expect(xOf(10, [30, 60], 300)).toBe(0);
    expect(xOf(90, [30, 60], 300)).toBe(300);
    expect(xOf(45, [30, 30], 300)).toBe(0);
    expect(timeAt(150, [30, 60], 300)).toBe(45);
    expect(timeAt(-5, [30, 60], 300)).toBe(30);
    expect(timeAt(400, [30, 60], 300)).toBe(60);
    expect(timeAt(150, [30, 60], 0)).toBe(30);
  });

  it('six labels evenly over the window', () => {
    expect(axisTimes([30, 55])).toEqual([30, 35, 40, 45, 50, 55]);
  });
});

describe('#28 the bars of a waveform', () => {
  it('one per section, as high as the loudest sample, at least 2 px; those in the loop marked', () => {
    const wave = { min: new Float32Array([-0.5, -0.1, 0, -2]), max: new Float32Array([0.25, 0.75, 0, 0.5]) };
    const bars = waveBars(wave, [0, 4], [1, 3], 40, 20);
    expect(bars.map((b) => [b.x, b.w, b.h, b.y, b.inLoop])).toEqual([
      [0, 9, 10, 5, false],
      [10, 9, 15, 2.5, true],
      [20, 9, 2, 9, true],
      [30, 9, 20, 0, false],
    ]);
    expect(waveBars(wave, [0, 4], null, 40, 20).some((b) => b.inLoop)).toBe(false);
    expect(waveBars(wave, [0, 4], null, 2, 20, 1).map((b) => b.w)).toEqual([1, 1, 1, 1]);
    expect(waveBars(wave, [0, 4], null, 40, 20, 0).map((b) => b.w)).toEqual([10, 10, 10, 10]);
  });
});

describe('#29 the ramp ladder', () => {
  const s = new PlaybackSettings().copyWith({ rampStart: 60, rampTarget: 100, rampStep: 5 });

  it('the steps from start to target, the target always last', () => {
    expect(rampLadder(s)).toEqual([60, 65, 70, 75, 80, 85, 90, 95, 100]);
    expect(rampLadder(s.copyWith({ rampStep: 20, rampStart: 70 }))).toEqual([70, 90, 100]);
    expect(rampLadder(s.copyWith({ rampStart: 100 }))).toEqual([100]);
  });

  it('the step reached at a speed: the highest at or below it', () => {
    const ladder = rampLadder(s);
    expect(rampNow(ladder, 0.75)).toBe(75);
    expect(rampNow(ladder, 0.774)).toBe(75);
    expect(rampNow(ladder, 0.796)).toBe(80);
    expect(rampNow(ladder, 0.5)).toBeNull();
  });

  it('the bars rise to at most 9 steps of height; labels on at most 9 of them', () => {
    expect(ladderBar(0, 9)).toBe(24);
    expect(ladderBar(8, 9)).toBe(24 + 81);
    expect(ladderBar(0, 1)).toBe(33);
    expect(ladderBar(20, 21)).toBe(24 + 81);
    expect(ladderLabelEvery(9)).toBe(1);
    expect(ladderLabelEvery(10)).toBe(2);
    expect(ladderLabelEvery(21)).toBe(3);
    expect(ladderLabelEvery(0)).toBe(1);
  });
});
