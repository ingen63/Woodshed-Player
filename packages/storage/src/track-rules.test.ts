// #173: rules of the track, folder and playlist records that the tests of the Flutter app leave implicit (found by
// mutation testing of the port, make mutants-ts). Each states the behaviour of the Dart code it checks.
import { describe, expect, it } from 'vitest';
import { utcMicros } from './dart.ts';
import { PlaybackSettings } from './playback-settings.ts';
import type { Json } from './stamps.ts';
import { LoopRange, newUuid, Playlist, Track, TrackFolder } from './track.ts';

const HASH = '0000000000000000000000000000000000000000000000000000000000000001';
const map = (o: Record<string, Json>) => new Map(Object.entries(o));

const track = (o: Partial<ConstructorParameters<typeof Track>[0]> = {}) =>
  new Track({
    id: HASH,
    fileName: `${HASH}.mp3`,
    originalFileName: 'a.mp3',
    title: 'A',
    duration: 60,
    hasArtwork: false,
    dateAdded: utcMicros(2026),
    customOrder: 0,
    ...o,
  });

describe('#173 track records', () => {
  it('a new UUID is a version 4 UUID in capitals', () => {
    for (let i = 0; i < 20; i++) {
      expect(newUuid()).toMatch(/^[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/);
    }
  });

  it('copyWith keeps or sets noUpload', () => {
    expect(track().copyWith({ noUpload: true }).noUpload).toBe(true);
    expect(track({ noUpload: true }).copyWith({}).noUpload).toBe(true);
  });

  it('trimmed without an active loop: loop bounds reset, the switch kept', () => {
    const t = track({ settings: new PlaybackSettings({ loopEnabled: true, loopStart: 2, loopEnd: 5 }) });
    const r = t.trimmed({ id: 'n', fileName: 'n.mp3', start: 1, duration: 10, hasArtwork: false });
    expect([r.settings.loopEnabled, r.settings.loopStart, r.settings.loopEnd]).toEqual([true, 0, 0]);
    expect(r.loopId).toBeNull();
    expect(r.loops.size).toBe(0);
  });

  it('trimmed: the active loop is moved from the player settings', () => {
    const t = track({
      loopId: '1',
      loops: new Map([['1', new LoopRange(2, 5)]]),
      settings: new PlaybackSettings({ loopEnabled: true, loopStart: 3, loopEnd: 6 }),
    });
    const r = t.trimmed({ id: 'n', fileName: 'n.mp3', start: 1, duration: 10, hasArtwork: false });
    expect(r.loops.get('1')).toEqual(new LoopRange(2, 5));
    expect([r.settings.loopStart, r.settings.loopEnd]).toEqual([2, 5]);
  });

  it('the former folder ID in capitals', () => {
    const j = { id: 'a', fileName: 'a.mp3', title: 'A', dateAdded: 0, duration: 1, customOrder: 0, folderID: 'abc' };
    expect(Track.fromLegacyJson(j).folderId).toBe('ABC');
  });

  it('shared fields: the active loop as the player has it', () => {
    const t = track({
      loopId: '1',
      loops: new Map([['1', new LoopRange(1, 2)]]),
      settings: new PlaybackSettings({ loopStart: 3, loopEnd: 4 }),
    });
    expect(t.toShared().get(`${Track.loopPrefix}1`)).toEqual(new LoopRange(3, 4).toJson());
  });

  it('read from shared fields: wrong types and missing fields fall back', () => {
    const t = Track.fromShared(HASH, map({ fileName: 'x.mp3', duration: 'x', customOrder: 'x', speed: 'x' }));
    expect([t.duration, t.customOrder, t.settings.speed, t.title]).toEqual([0, 0, 1, '']);
  });

  it('the loop of format 2 before #37 counts only without activeLoop, and only if it is a range', () => {
    const old = { enabled: true, start: 1, end: 2 };
    expect(Track.fromShared(HASH, map({ fileName: 'x', activeLoop: null, loop: old })).loopId).toBeNull();
    const t = Track.fromShared(HASH, map({ fileName: 'x', loop: { enabled: true } }));
    expect([t.loopId, t.loops.size, t.settings.loopEnabled]).toEqual([null, 0, true]);
  });

  it('an active loop that was deleted (or never written) is no active loop', () => {
    expect(Track.fromShared(HASH, map({ fileName: 'x', activeLoop: 'x', 'loops.x': null })).loopId).toBeNull();
    expect(Track.fromShared(HASH, map({ fileName: 'x', activeLoop: 'y' })).loopId).toBeNull();
  });
});

describe('#173 folder and playlist records', () => {
  it('missing fields: an empty name, synced, shared, no entries', () => {
    expect(TrackFolder.fromLegacyJson({ id: 'a' }).name).toBe('');
    const f = TrackFolder.fromShared('F', map({}));
    expect([f.name, f.sync]).toEqual(['', true]);
    expect(TrackFolder.fromShared('F', map({ sync: false })).sync).toBe(false);
    const p = Playlist.fromShared('P', map({}));
    expect([p.name, p.shared, p.entries]).toEqual(['', true, []]);
    expect(Playlist.fromShared('P', map({ shared: false })).shared).toBe(false);
    expect(new Playlist({ id: 'P', name: 'p' }).entries).toEqual([]);
    expect(() => Playlist.fromShared('P', map({ entries: 'x' }))).toThrow(TypeError);
  });
});
