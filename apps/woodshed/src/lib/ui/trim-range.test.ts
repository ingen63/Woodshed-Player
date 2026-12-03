// #116 (#175): the bounds of the trim view, as app/test/trim_view_test.dart checks them through the view.
import { describe, expect, it } from 'vitest';
import { fullRange, nearerIsStart, typed, validRange, withEnd, withStart } from './trim-range.ts';

const d = 30;

describe('#116 bounds of the trim view', () => {
  it('#116/AK1 starts with the whole track, valid', () => {
    const r = fullRange(d);
    expect(r).toEqual({ start: 0, end: 30, startInvalid: false, endInvalid: false });
    expect(validRange(r)).toBe(true);
  });

  it('#116/AK7 at least 1 s remains, the end lies after the start', () => {
    let r = typed(fullRange(d), '00:10.0', 'end', d);
    expect(r.end).toBe(10);
    // a start 0.5 s before the end is refused and marked
    r = typed(r, '00:09.5', 'start', d);
    expect(r.startInvalid).toBe(true);
    expect(r.start).toBe(0);
    expect(validRange(r)).toBe(false);
    // exactly 1 s is taken and clears the mark
    r = typed(r, '00:09.0', 'start', d);
    expect(r).toEqual({ start: 9, end: 10, startInvalid: false, endInvalid: false });
    expect(validRange(r)).toBe(true);
    // an end before the start, nonsense and a time after the track are refused
    r = typed(withStart(r, 4), '00:03.0', 'end', d);
    expect(r.endInvalid).toBe(true);
    expect(validRange(r)).toBe(false);
    expect(typed(fullRange(d), 'abc', 'end', d).endInvalid).toBe(true);
    expect(typed(fullRange(d), '00:31.0', 'end', d).endInvalid).toBe(true);
    expect(typed(fullRange(d), '00:31.0', 'start', d).startInvalid).toBe(true);
    // the end exactly at the length and 1 s after the start are taken
    expect(typed(withStart(fullRange(d), 5), '00:30.0', 'end', d).end).toBe(30);
    expect(typed(withStart(fullRange(d), 5), '00:06.0', 'end', d).end).toBe(6);
  });

  it('#116/AK7 dragging keeps 1 s between the handles and stays within the track', () => {
    const r = { ...fullRange(d), start: 4, end: 20 };
    expect(withEnd(r, 1, d).end).toBe(5);
    expect(withEnd(r, 99, d).end).toBe(30);
    expect(withEnd(r, 12.5, d).end).toBe(12.5);
    expect(withStart(r, 25).start).toBe(19);
    expect(withStart(r, -3).start).toBe(0);
    expect(withStart(r, 7.25).start).toBe(7.25);
    // a mark goes away when the bound is moved
    expect(withStart({ ...r, startInvalid: true }, 5).startInvalid).toBe(false);
    expect(withEnd({ ...r, endInvalid: true }, 15, d).endInvalid).toBe(false);
    expect(withStart({ ...r, endInvalid: true }, 5).endInvalid).toBe(true);
  });

  it('a track shorter than 1 s keeps nothing: the bounds stay within it', () => {
    const r = fullRange(0.5);
    expect(withStart(r, 0.3).start).toBe(0);
    expect(withEnd(r, 0.1, 0.5).end).toBe(0.5);
    expect(validRange(r)).toBe(false);
  });

  it('a drag moves the nearer handle, the start on a tie', () => {
    const r = { ...fullRange(d), start: 4, end: 20 };
    expect(nearerIsStart(r, 3)).toBe(true);
    expect(nearerIsStart(r, 12)).toBe(true);
    expect(nearerIsStart(r, 12.1)).toBe(false);
    expect(nearerIsStart(r, 25)).toBe(false);
  });
});
