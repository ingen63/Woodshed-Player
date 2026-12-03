// #13/AK5 (#176, M9): smoke test of the built desktop app, as app/lib/app/smoke.dart. Started with WP_SMOKE=1
// (tools/smoke_app.sh), the app opens as usual on a temporary library and with a sine file the app made itself
// (src-tauri/src/smoke.rs), imports it, plays it until the position has moved, pauses and ends with exit code 0 (1 with
// the reason otherwise). No window interaction, no network, never the real library.
import type { ChangeNotifier } from '@woodshed/storage';
import type { AppController } from './app-controller.ts';

/** Resolves with true as soon as `done` holds after a change of `state`, or with the value of `done` once `guardMs` has
 *  passed (protection against a hang, not a waiting time). */
export function waitFor(state: ChangeNotifier, done: () => boolean, guardMs: number): Promise<boolean> {
  if (done()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const finish = (v: boolean): void => {
      state.removeListener(check);
      clearTimeout(hang);
      resolve(v);
    };
    const check = (): void => {
      if (done()) finish(true);
    };
    state.addListener(check);
    const hang = setTimeout(() => finish(done()), guardMs);
  });
}

/** The smoke flow on a started app: import `path`, play until the position passes `playSeconds`, pause. Null when
 *  every step worked, otherwise the step that failed. */
export async function smokeRun(
  c: AppController,
  path: string,
  o: { playSeconds?: number; guardMs?: number } = {},
): Promise<string | null> {
  const playSeconds = o.playSeconds ?? 0.5;
  const guard = o.guardMs ?? 60_000;
  const imported = await c.importFiles([path]);
  if (imported.imported.length !== 1) return 'import failed';
  const p = c.player;
  // the import of the controller waits for the load already; the wait stays for a core that loads later
  // Stryker disable next-line ConditionalExpression,LogicalOperator: the title is loaded when the import ends
  const loaded = await waitFor(p, () => p.error !== null || (p.hasTrack && !p.isLoading), guard);
  if (p.error !== null) return `load failed, code ${String(p.error.code)}`;
  // Stryker disable next-line ConditionalExpression,StringLiteral: as above
  if (!loaded) return 'track not loaded';
  if (p.duration <= playSeconds) return `duration ${String(p.duration)} s`;
  p.setVolume(0); // silent: the check reads the position
  p.seek(0);
  p.play();
  if (!(await waitFor(p, () => p.isPlaying && p.position >= playSeconds, guard))) {
    return `no playback, position ${String(p.position)} s`;
  }
  p.pause();
  // the player pauses at once (PlayerService); the wait stays for a core that pauses later
  // Stryker disable next-line ConditionalExpression,StringLiteral: as above
  if (!(await waitFor(p, () => !p.isPlaying, guard))) return 'pause failed';
  return null;
}
