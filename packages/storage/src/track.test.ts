// Ported from app/test/track_rules_test.dart, the model groups of app/test/year_test.dart (#141/AK1),
// app/test/subfolders_model_test.dart (#146/AK7) and app/test/trim_test.dart (#116/AK6, #136/AK2) — same cases, same
// expected values.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { utcMicros } from './dart.ts';
import { PlaybackSettings } from './playback-settings.ts';
import type { Json } from './stamps.ts';
import { LoopRange, Track, TrackFolder, secureRandom } from './track.ts';

const HASH = '0000000000000000000000000000000000000000000000000000000000000001';
const map = (o: Record<string, Json>) => new Map(Object.entries(o));
const loops = (o: Record<string, LoopRange | null>) => new Map(Object.entries(o));
const range = (s: number, e: number) => new LoopRange(s, e);

const track = (loopId: string | null = null, l: Map<string, LoopRange | null> = new Map()) =>
  new Track({
    id: HASH,
    fileName: `${HASH}.mp3`,
    originalFileName: 'a.mp3',
    title: 'A',
    duration: 60,
    hasArtwork: false,
    dateAdded: utcMicros(2026),
    customOrder: 0,
    loopId,
    loops: l,
  });

describe('#37/AK4 loops of a track', () => {
  it('moving the bounds of the active loop keeps its ID', () => {
    const t = track('0', loops({ 0: range(1, 5) }));
    const n = t.withSettings(new PlaybackSettings({ loopEnabled: true, loopStart: 2, loopEnd: 8 }), () => 'neu');
    expect(n.loopId).toBe('0');
    expect([...n.loops.keys()]).toEqual(['0']);
  });

  it('setting a loop where there was none creates one with a new ID', () => {
    const n = track().withSettings(new PlaybackSettings({ loopEnabled: true, loopStart: 2, loopEnd: 8 }), () => 'neu');
    expect(n.loopId).toBe('neu');
    expect(n.loops).toEqual(loops({ neu: range(2, 8) }));
  });

  it('a loop range needs a number for start and for end', () => {
    expect(LoopRange.fromJson({ start: 1, end: 2 })).toEqual(range(1, 2));
    expect(LoopRange.fromJson({ start: 1, end: 'x' })).toBeNull();
    expect(LoopRange.fromJson({ start: 'x', end: 2 })).toBeNull();
    expect(LoopRange.fromJson(null)).toBeNull();
  });

  it('#173 clearing the loop deletes the active one; a loop range equals one with the same bounds', () => {
    const t = track('0', loops({ 0: range(1, 5) }));
    const n = t.withSettings(new PlaybackSettings({ loopEnabled: true, loopStart: 0, loopEnd: 0 }), () => 'neu');
    expect(n.loopId).toBeNull();
    expect(n.loops).toEqual(loops({ 0: null }));
    expect(range(1, 2).equals(range(1, 2))).toBe(true);
    expect(range(1, 2).equals(range(1, 3))).toBe(false);
    expect(range(1, 2).equals(range(0, 2))).toBe(false);
    expect(range(1, 2).equals({ start: 1, end: 2 })).toBe(false);
  });
});

describe('#36/AK3 entries of the former library.json', () => {
  const legacy = (extra: Record<string, Json> = {}) => ({ id: 'a1b2', fileName: 'x.mp3', title: 'Alt', ...extra });

  it('without hasArtwork there is no artwork', () => {
    expect(Track.fromLegacyJson(legacy()).hasArtwork).toBe(false);
    expect(Track.fromLegacyJson(legacy({ hasArtwork: true })).hasArtwork).toBe(true);
  });

  it('a track without loop (end 0) gets no loop ID', () => {
    const t = Track.fromLegacyJson(legacy({ settings: { loopStart: 0, loopEnd: 0 } }));
    expect(t.loopId).toBeNull();
    expect(t.loops.size).toBe(0);
  });
});

describe('#36/AK1 shared fields: defaults when a field is missing', () => {
  it("artwork, loop, tempo and «don't upload» are off", () => {
    const t = Track.fromShared(HASH, map({ fileName: `${HASH}.mp3` }));
    expect(t.hasArtwork).toBe(false);
    expect(t.settings.loopEnabled).toBe(false);
    expect(t.settings.speedEnabled).toBe(false);
    expect(t.noUpload).toBe(false);
  });

  it('the set values are read', () => {
    const t = Track.fromShared(
      HASH,
      map({ fileName: `${HASH}.mp3`, hasArtwork: true, loopEnabled: true, speedEnabled: true }),
    );
    expect(t.hasArtwork).toBe(true);
    expect(t.settings.loopEnabled).toBe(true);
    expect(t.settings.speedEnabled).toBe(true);
  });

  it('a loop of the format before #37 without «enabled» is off', () => {
    const t = Track.fromShared(HASH, map({ fileName: `${HASH}.mp3`, loopEnabled: true, loop: { start: 1, end: 4 } }));
    expect(t.settings.loopEnabled).toBe(false);
    expect(t.loopId).toBe('0');
    expect(t.settings.loopEnd).toBe(4);
  });
});

describe('#141/AK1 year of a track', () => {
  const yearTrack = (year: number | null = null) =>
    new Track({
      id: 'a'.repeat(64),
      fileName: `${'a'.repeat(64)}.mp3`,
      originalFileName: 'x.mp3',
      title: 'T',
      year,
      duration: 1,
      hasArtwork: false,
      dateAdded: utcMicros(2026),
      customOrder: 0,
    });

  it('is shared and read back', () => {
    const t = yearTrack(1937);
    expect(t.toShared().get('year')).toBe(1937);
    expect(Track.fromShared(t.id, t.toShared()).year).toBe(1937);
  });
  it('an unknown year is not a shared field (no stamp that wins over another device)', () => {
    expect(yearTrack().toShared().has('year')).toBe(false);
    expect(Track.fromShared('a'.repeat(64), yearTrack().toShared()).year).toBeNull();
  });
  it('an older record without year or with a wrong value', () => {
    const shared = yearTrack().toShared();
    const withYear = (y: Json) => Track.fromShared('a'.repeat(64), new Map([...shared, ['year', y]])).year;
    expect(withYear('1937')).toBeNull();
    expect(withYear(0)).toBeNull();
    expect(withYear(10000)).toBeNull();
    expect(withYear(9999)).toBe(9999);
  });
  it('copyWith keeps, sets and clears the year', () => {
    const t = yearTrack(1937);
    expect(t.copyWith({ title: 'U' }).year).toBe(1937);
    expect(t.copyWith({ year: 1940 }).year).toBe(1940);
    expect(t.copyWith({ year: null }).year).toBeNull();
  });
  it('a trimmed track keeps its year', () => {
    const t = yearTrack(1937).trimmed({
      id: 'b'.repeat(64),
      fileName: 'b.mp3',
      start: 0,
      duration: 1,
      hasArtwork: false,
    });
    expect(t.year).toBe(1937);
  });
});

describe('#146/AK7 shared fields of a folder', () => {
  it('a folder on the top level is written as before, a subfolder with its parent', () => {
    const top = new TrackFolder({ id: 'a', name: 'A' });
    expect(top.toShared()).toEqual(map({ name: 'A', sync: true }));
    const sub = new TrackFolder({ id: 'b', name: 'B', sync: false, parentId: 'a' });
    expect(sub.toShared()).toEqual(map({ name: 'B', sync: false, parent: 'a' }));
    expect(TrackFolder.parentField).toBe('parent');
  });

  it('read back: without the field on the top level, with it inside', () => {
    const old = TrackFolder.fromShared('a', map({ name: 'A', sync: true }));
    expect(old.parentId).toBeNull();
    expect(old.name).toBe('A');
    const sub = TrackFolder.fromShared('b', map({ name: 'B', sync: false, parent: 'a' }));
    expect([sub.id, sub.name, sub.sync, sub.parentId]).toEqual(['b', 'B', false, 'a']);
    const none = TrackFolder.fromShared('c', map({ name: 'C', parent: null }));
    expect(none.parentId).toBeNull();
  });

  it('a parent that is not text makes the record unreadable', () => {
    expect(() => TrackFolder.fromShared('x', map({ name: 'x', parent: 7 }))).toThrow(TypeError);
  });

  it('copyWith keeps or changes the parent', () => {
    const f = new TrackFolder({ id: 'b', name: 'B', sync: false, parentId: 'a' });
    const renamed = f.copyWith({ name: 'C' });
    expect([renamed.name, renamed.sync, renamed.parentId]).toEqual(['C', false, 'a']);
    expect(f.copyWith({ parentId: null }).parentId).toBeNull();
    expect(f.copyWith({ parentId: 'z' }).parentId).toBe('z');
    expect(f.copyWith({ sync: true }).parentId).toBe('a');
  });

  it('a folder of the former format 1 lies on the top level', () => {
    const f = TrackFolder.fromLegacyJson({ id: 'ab', name: 'X' });
    expect([f.id, f.name, f.parentId]).toEqual(['AB', 'X', null]);
  });
});

describe('#116/AK6 loops in the trimmed file', () => {
  it('a loop moves by the part cut off at the start', () => {
    // cut [2, 8]: the loop 3–5 s now lies at 1–3 s
    expect(range(3, 5).trimmed(2, 6)).toEqual(range(1, 3));
  });
  it('a loop reaching outside is clamped to the new range', () => {
    // 1–4 s with the start cut at 2 s: 0–2 s; 5–9 s with the end at 8 s (length 6): 3–6 s
    expect(range(1, 4).trimmed(2, 6)).toEqual(range(0, 2));
    expect(range(5, 9).trimmed(2, 6)).toEqual(range(3, 6));
    expect(range(1, 9).trimmed(2, 6)).toEqual(range(0, 6));
  });
  it('a loop entirely outside is dropped, touching a bound counts as outside', () => {
    expect(range(0, 1.5).trimmed(2, 6)).toBeNull();
    expect(range(0, 2).trimmed(2, 6)).toBeNull();
    expect(range(8, 9).trimmed(2, 6)).toBeNull();
    expect(range(8.5, 9).trimmed(2, 6)).toBeNull();
  });
  it('#136/AK2 an invalid loop (start at or after its end) is dropped', () => {
    expect(range(5, 3).trimmed(2, 6)).toBeNull();
    expect(range(4, 4).trimmed(2, 6)).toBeNull();
    expect(range(Number.NaN, 4).trimmed(2, 6)).toBeNull();
  });
});

describe('#136/AK2 loops stay within 0 … duration', () => {
  it('within clamps to 0 … duration and drops what is left empty', () => {
    expect(range(-1, 4).within(10)).toEqual(range(0, 4));
    expect(range(3, 12).within(10)).toEqual(range(3, 10));
    expect(range(3, 4).within(10)).toEqual(range(3, 4));
    expect(range(5, 3).within(10)).toBeNull();
    expect(range(4, 4).within(10)).toBeNull();
    expect(range(10, 12).within(10)).toBeNull();
    expect(range(-2, 0).within(10)).toBeNull();
    // unknown duration (0): only the start is clamped
    expect(range(-1, 12).within(0)).toEqual(range(0, 12));
  });

  it('#116/AK6 the active loop outside follows its settings even if the loop list says otherwise', () => {
    const t = new Track({
      id: 'a',
      fileName: 'a.mp3',
      originalFileName: 'a.mp3',
      title: 't',
      duration: 10,
      hasArtwork: false,
      dateAdded: utcMicros(2026),
      customOrder: 0,
      loopId: 'l1',
      loops: loops({ l1: range(3, 5) }),
      settings: new PlaybackSettings({ loopEnabled: true, loopStart: 0, loopEnd: 1 }),
    });
    const n = t.trimmed({ id: 'b', fileName: 'b.mp3', start: 2, duration: 6, hasArtwork: false });
    expect(n.loops.size).toBe(0);
    expect(n.loopId).toBeNull();
  });
});

describe('#200/AK1 secure random numbers without bias', () => {
  afterEach(() => vi.restoreAllMocks());

  const words = (...values: number[]): void => {
    vi.spyOn(crypto, 'getRandomValues').mockImplementation(<T extends ArrayBufferView | null>(a: T): T => {
      (a as unknown as Uint32Array)[0] = values.shift() as number;
      return a;
    });
  };

  it('draws again below 2^32 mod max, so every value is equally likely', () => {
    words(0, 3, 4); // 2^32 mod 66 = 4: 0 and 3 are skipped, 4 gives 4 mod 66
    expect(secureRandom.nextInt(66)).toBe(4);
    words(4294967295);
    expect(secureRandom.nextInt(66)).toBe(3);
  });

  it('takes every word for a power of two', () => {
    words(0, 1);
    expect(secureRandom.nextInt(256)).toBe(0);
  });

  it('stays below the bound with the real source', () => {
    for (const max of [1, 2, 3, 66, 256, 1000]) {
      for (let i = 0; i < 200; i++) {
        const v = secureRandom.nextInt(max);
        expect(Number.isInteger(v) && v >= 0 && v < max).toBe(true);
      }
    }
  });
});
