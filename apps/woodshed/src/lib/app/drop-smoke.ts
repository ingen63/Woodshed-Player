// #163 (#179): smoke test of dropping files in the built Windows and Linux app (WP_SMOKE=drop, tools/smoke_app.sh), as
// app/lib/app/drop_smoke.dart. No file manager on the CI runners, so the app hands itself a drop put together like one
// from Explorer or the file manager (src-tauri/src/smoke.rs, `smoke_drop`: the window's event and Tauri's events of the
// page). The flow checks what reaches the library: the audio files with their paths (drive letter, backslash, UNC,
// umlauts, «#» and «%»), no other files (also none without a type in a folder with a dot), the position on a playlist,
// its highlight, and the tracks in that playlist. A real drag from Explorer or a file manager stays unchecked here.
import type { FileDropTarget, Point } from '@woodshed/platform';
import type { AppController } from './app-controller.ts';
import { waitFor } from './smoke.ts';

/** Titles of the two audio files in the library (DROP_TITLES of smoke.rs). */
export const dropTitles = ['Ärger öü ß', 'Zweite Datei Ä'] as const;

/** Polls `value` until it is not null, at most `guardMs`; null if it stayed null. */
export async function pollFor<T>(value: () => T | null, guardMs: number, everyMs = 20): Promise<T | null> {
  const end = Date.now() + guardMs;
  for (;;) {
    const v = value();
    // Stryker disable next-line EqualityOperator: one more round at the very end of the guard changes nothing
    if (v !== null || Date.now() >= end) return v;
    await new Promise((r) => setTimeout(r, everyMs));
  }
}

export interface DropSmokeOptions {
  /** The paths of the drop: two audio files, then two other files (smoke.rs). */
  readonly files: readonly string[];
  /** A point of the window on `target`, null while it is not shown. */
  readonly find: (target: FileDropTarget) => Point | null;
  /** Hands `paths` to the drop handling of the window as a drop at `at`. */
  readonly drop: (paths: readonly string[], at: Point) => Promise<void>;
  /** Protection against a hang, not a waiting time. */
  readonly guardMs?: number;
  /** How long a drop without audio files may take to show (it shows nothing). */
  readonly settleMs?: number;
}

/** The smoke flow of dropping files on a started app. Null when every step worked, otherwise the step that failed. */
export async function smokeDrop(c: AppController, o: DropSmokeOptions): Promise<string | null> {
  const guard = o.guardMs ?? 30_000;
  if (o.files.length !== 4) return `${String(o.files.length)} files instead of 4`;
  const others = o.files.slice(2);
  const list = c.library.createPlaylist('Drop');
  const target: FileDropTarget = { kind: 'playlist', playlistId: list.id, at: null };
  const at = await pollFor(() => o.find(target), guard);
  if (at === null) return 'playlist not shown';
  // Stryker disable next-line ArrayDeclaration: an entry that is no target is never the playlist
  const lit: (FileDropTarget | null)[] = [];
  const hover = (): void => void lit.push(c.fileDropHover.value);
  c.fileDropHover.addListener(hover);
  try {
    // AK1, AK2: the audio files land in the playlist they are dropped on; the other files stay out
    await o.drop(o.files, at);
    const titles = (): string[] => c.library.playlistTracks(list.id).map((t) => t.title);
    const expected = dropTitles.join('|');
    if (!(await waitFor(c.library, () => titles().join('|') === expected, guard))) {
      return `playlist holds ${JSON.stringify(titles())}`;
    }
    const playlist = (t: FileDropTarget | null): boolean => t?.kind === 'playlist' && t.playlistId === list.id;
    if (!lit.some(playlist)) return 'playlist not highlighted';
    if (c.library.tracks.length !== 2) return `${String(c.library.tracks.length)} tracks instead of 2`;
    // no audio file: nothing is dropped
    await o.drop(others, at);
    // Stryker disable next-line LogicalOperator: only how long it waits for nothing to happen
    await new Promise((r) => setTimeout(r, o.settleMs ?? 1000));
    if (c.library.tracks.length !== 2 || titles().length !== 2) return 'other files taken';
    return null;
  } finally {
    c.fileDropHover.removeListener(hover);
  }
}
