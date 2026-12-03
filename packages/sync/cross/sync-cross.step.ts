// #177/AK2 (docs/UMBAUPLAN-TAURI.md, M10): the half of the new app in the cross test of the sync. It takes turns with the
// Flutter app (app/tool/sync_cross_test.dart) on the same cloud, an InMemoryProvider handed over as a file;
// tools/sync_cross_test.sh runs the steps 1 … 5. Steps 2 and 4 run here, each a fresh start on the stored library. Every
// step checks that the summary of its library equals the one the other side left (no conflict, no loss), plus its own
// changes. Libraries in memory, never the real library or a real account. Not part of `make test-ts` (own config).
import { Library, PlaybackSettings, type Track } from '@woodshed/storage';
import { Random } from '@woodshed/test-kit/random';
import { expect, onTestFinished, test } from 'vitest';
import { InMemoryProvider } from '../src/in-memory-provider.ts';
import { CloudSync } from '../src/sync-engine.ts';
import { MemoryFileStore } from '../src/testing/harness.ts';

interface Node {
  env: Record<string, string | undefined>;
  getBuiltinModule(name: 'node:fs'): {
    existsSync(path: string): boolean;
    readFileSync(path: string, encoding: 'utf8'): string;
    writeFileSync(path: string, text: string): void;
  };
}
const node = (globalThis as unknown as { process: Node }).process;
const fs = node.getBuiltinModule('node:fs');
const dir = node.env['WP_SYNC_CROSS_DIR'] ?? '';
const step = Number(node.env['WP_SYNC_CROSS_STEP'] ?? '0');

/** The clock of the step, later with every step (the stamps decide what is newer). */
let now = new Date(Date.UTC(2026, 10, 1, step));
const tick = () => (now = new Date(now.getTime() + 1000));

/** Generated sources (no real audio), the same on both sides. */
const source = (name: string) => new TextEncoder().encode(`audio ${name}`);

const base64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

function readFiles(name: string): Map<string, Uint8Array> {
  const path = `${dir}/${name}`;
  if (!fs.existsSync(path)) return new Map();
  const j = JSON.parse(fs.readFileSync(path, 'utf8')) as Record<string, string>;
  return new Map(Object.entries(j).map(([k, v]) => [k, fromBase64(v)]));
}

function writeFiles(name: string, files: ReadonlyMap<string, Uint8Array>): void {
  fs.writeFileSync(`${dir}/${name}`, JSON.stringify(Object.fromEntries([...files].map(([k, v]) => [k, base64(v)]))));
}

type Summary = {
  tracks: Record<string, Record<string, unknown>>;
  playlists: Record<string, string[]>;
  folders: string[];
};

/** What both apps must agree on, the same shape as `summary` of sync_cross_test.dart. */
function summary(l: Library, store: MemoryFileStore): Summary {
  const folderName = (id: string | null) => (id === null ? null : l.folders.find((f) => f.id === id)?.name);
  const byId = new Map(l.tracks.map((t) => [t.id, t]));
  const loops = (t: Track) =>
    [...t.loops.values()]
      .filter((r) => r !== null)
      .map((r) => [r.start, r.end])
      .sort((a, b) => (a[0] as number) - (b[0] as number));
  const audio = (t: Track) => {
    const b = store.files.get(`Tracks/${t.fileName}`);
    return b === undefined ? null : base64(b);
  };
  return {
    tracks: Object.fromEntries(
      l.tracks.map((t) => [
        t.originalFileName,
        {
          title: t.title,
          artist: t.artist,
          folder: folderName(t.folderId),
          speed: t.settings.speed,
          loops: loops(t),
          audio: audio(t),
        },
      ]),
    ),
    playlists: Object.fromEntries(
      l.playlists.map((p) => [p.name, p.entries.map((id) => (byId.get(id) as Track).originalFileName)]),
    ),
    folders: l.folders.map((f) => f.name).sort(),
  };
}

const readSummary = (of: number) => JSON.parse(fs.readFileSync(`${dir}/summary-${of}.json`, 'utf8')) as Summary;

test(`#177/AK2 cross test of the sync, new app step ${step}`, async () => {
  expect(dir, 'WP_SYNC_CROSS_DIR (tools/sync_cross_test.sh)').not.toBe('');
  expect([2, 4], 'WP_SYNC_CROSS_STEP').toContain(step);
  const cloud = new InMemoryProvider();
  for (const [name, bytes] of readFiles('cloud.json')) cloud.putDirect(name, bytes);
  const store = new MemoryFileStore();
  for (const [name, bytes] of readFiles('tauri.json')) store.files.set(name, bytes);
  const library = new Library(store, {
    probe: () => 2.5,
    readSource: async (s) => source(s),
    now: () => now,
    saveDelay: 0,
    random: new Random(2),
  });
  await library.load();
  const sync = new CloudSync(cloud, library, { eagerDownload: true, now: () => now, changeDelay: 20 });
  onTestFinished(() => sync.dispose());
  const byName = (n: string) => library.tracks.find((t) => t.originalFileName === n) as Track;

  // first what the Flutter app left, unchanged
  await sync.sync();
  const expected = readSummary(step - 1);
  expect(summary(library, store)).toEqual(expected);
  if (step === 2) {
    // a new track, a changed title, a loop and the playlist of the other side, extended
    const etudes = library.folders.find((f) => f.name === 'Etudes');
    const c = (await library.importFiles(['c.mp3'], { folderId: etudes?.id ?? null })).imported[0] as Track;
    tick();
    library.editMetadata(byName('b.mp3').id, { title: 'Beta', artist: null });
    const a = byName('a.mp3');
    library.updateSettings(
      a.id,
      new PlaybackSettings({ ...a.settings, loopEnabled: true, loopStart: 0.25, loopEnd: 0.5 }),
    );
    const set = library.playlists.find((p) => p.name === 'Set');
    library.addToPlaylist(set?.id ?? '', [c.id]);
    tick();
    await sync.sync();
    expect(summary(library, store)).toEqual({
      tracks: {
        ...expected.tracks,
        'a.mp3': { ...expected.tracks['a.mp3'], loops: [[0.25, 0.5]] },
        'b.mp3': { ...expected.tracks['b.mp3'], title: 'Beta' },
        'c.mp3': { title: 'c', artist: null, folder: 'Etudes', speed: 1, loops: [], audio: base64(source('c.mp3')) },
      },
      playlists: { ...expected.playlists, Set: ['a.mp3', 'b.mp3', 'c.mp3'] },
      folders: expected.folders,
    });
  }
  expect(sync.status).toBe('idle');
  expect(library.lastError).toBeNull();
  await library.save();
  fs.writeFileSync(`${dir}/summary-${step}.json`, JSON.stringify(summary(library, store), null, 2));
  writeFiles('cloud.json', cloud.files);
  writeFiles('tauri.json', store.files);
});
