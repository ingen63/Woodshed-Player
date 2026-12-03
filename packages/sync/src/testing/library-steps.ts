// Random steps on a library for the random tests of the sync, as `randomText`, `randomSettings`, `playlistStep` and
// `trimStep` of app/test/property/library_property_test.dart (the same as in packages/storage/src/
// library-property.test.ts, which keeps them inside its test file).
import { LoopRange, PlaybackSettings, TrimCode, type AudioTrimmer, type Library } from '@woodshed/storage';
import { pick } from '@woodshed/test-kit/property';
import type { Random } from '@woodshed/test-kit/random';
import { expect } from 'vitest';
import { bytes } from './harness.ts';

const words = ['Etüde', 'Tonleiter', 'Akkorde', 'Arpeggio', 'Lauf', 'Übung', 'Pattern', 'Groove', '10', '2', 'a', 'Ä'];

export function randomText(r: Random): string {
  const out: string[] = [];
  for (let i = 0, n = 1 + r.nextInt(3); i < n; i++) out.push(pick(r, words));
  return out.join(' ');
}

export const randomSettings = (r: Random): PlaybackSettings =>
  new PlaybackSettings({
    speedEnabled: r.nextBool(),
    speed: 0.1 + r.nextInt(39) * 0.05,
    loopEnabled: r.nextBool(),
    loopStart: r.nextInt(3000) / 10,
    loopEnd: r.nextBool() ? 0 : r.nextInt(3000) / 10,
  }).copyWith({ rampEnabled: r.nextBool(), rampStart: r.nextInt(250) });

/** #116: «trims» by appending the range to the bytes, so every cut gives a new file and ID. */
const markTrim: AudioTrimmer = async (b, start, end) => ({
  code: TrimCode.ok,
  bytes: new Uint8Array([...b, ...bytes(`|${start}-${end}`)]),
  start,
  end,
});

/** #136/AK2: every loop of every track lies within 0 ≤ start < end ≤ duration, the active one included. */
function checkLoops(lib: Library, after: string): void {
  for (const t of lib.tracks) {
    const loops = [...t.loops.values()].filter((l): l is LoopRange => l !== null);
    if (t.loopId !== null) loops.push(new LoopRange(t.settings.loopStart, t.settings.loopEnd));
    for (const l of loops) {
      expect(
        l.start >= 0 && l.start < l.end && l.end <= t.duration + 1e-9,
        `loop ${l.start}–${l.end} outside 0–${t.duration} after ${after}`,
      ).toBe(true);
    }
  }
}

/** #116: trims a random track of `lib` to a random range of at least 1 s and checks the result. A track without its
 *  file on this device stays unchanged. Returns its name for the log. */
export async function trimStep(r: Random, lib: Library): Promise<string> {
  const ids = lib.tracks.map((t) => t.id);
  if (ids.length === 0) return 'trim nothing';
  const id = pick(r, ids);
  const d = Math.max(1, lib.track(id)?.duration ?? 0);
  const a = r.next() * (d - 1);
  const b = a + 1 + r.next() * (d - a - 1);
  const count = ids.length;
  const next = await lib.trimTrack(id, a, b, markTrim);
  if (next === null) {
    expect(lib.track(id), 'a failed trim lost the track').not.toBeNull();
    expect(lib.hasFile(id), `trim failed: ${JSON.stringify(lib.lastError)}`).toBe(false);
    lib.lastError = null;
    return 'trim failed';
  }
  expect(lib.tracks.length, 'trim added or lost a track').toBe(count);
  expect(lib.track(id), 'old track still shown').toBeNull();
  expect(lib.track(next)?.duration).toBeCloseTo(b - a, 9);
  checkLoops(lib, 'trim');
  for (const p of lib.playlists) expect(p.entries, 'playlist names the old ID').not.toContain(id);
  return 'trim';
}

/** #114: one random change to the playlists of `lib`; returns its name for the log. */
export function playlistStep(r: Random, lib: Library): string {
  const ids = lib.tracks.map((t) => t.id);
  const lists = lib.playlists;
  if (lists.length === 0 || r.nextInt(5) === 0) {
    lib.createPlaylist(randomText(r), { fallback: 'P' });
    return 'playlist create';
  }
  const p = pick(r, lists).id;
  const rows = lib.playlistTracks(p).length;
  switch (r.nextInt(7)) {
    case 0:
      lib.deletePlaylist(p);
      return 'playlist delete';
    case 1:
      lib.renamePlaylist(p, randomText(r));
      return 'playlist rename';
    case 2:
    case 3: {
      if (ids.length === 0) return 'playlist nothing to add';
      const add: string[] = [];
      for (let i = r.nextInt(3); i >= 0; i--) add.push(pick(r, ids));
      lib.addToPlaylist(p, add, { at: r.nextBool() ? null : r.nextInt(rows + 1) });
      return 'playlist add';
    }
    case 4:
      lib.removeFromPlaylist(p, r.nextInt(rows + 1));
      return 'playlist remove';
    case 5:
      lib.movePlaylistEntry(p, r.nextInt(rows + 1), r.nextInt(rows + 1));
      return 'playlist move';
    default: {
      const shared = !(lib.playlist(p)?.shared ?? false);
      lib.setPlaylistShared(p, shared);
      return `playlist ${shared ? 'share' : 'local'}`;
    }
  }
}
