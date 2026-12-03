// #13/AK5 (#176): the flow of the app smoke test (smoke.ts) with the fake core, as app/test/smoke_test.dart; the built
// app runs it with the real core in tools/smoke_app.sh (the sine file: src-tauri/src/smoke.rs).
import { WpCode } from '@woodshed/audio-web';
import { ChangeNotifier } from '@woodshed/storage';
import { describe, expect, it } from 'vitest';
import { smokeRun, waitFor } from './smoke.ts';
import { loadedApp, settle, src } from './testing/test-app.ts';

class State extends ChangeNotifier {
  value = 0;
  set(v: number): void {
    this.value = v;
    this.notifyListeners();
  }
}

/** Lets the flow run until `done` holds. */
async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 1000 && !done(); i++) await settle();
  expect(done()).toBe(true);
}

describe('#13/AK5 smoke test', () => {
  it('waitFor: answers on a change, the guard ends a hang', async () => {
    const state = new State();
    const f = waitFor(state, () => state.value === 2, 60_000);
    state.set(1);
    await settle();
    state.set(2);
    expect(await f).toBe(true);
    expect(await waitFor(state, () => true, 0)).toBe(true);
    expect(await waitFor(state, () => false, 1)).toBe(false);
    // after the guard the value counts as it is then
    let late = false;
    const g = waitFor(state, () => late, 5);
    late = true;
    expect(await g).toBe(true);
  });

  it('waitFor: once answered it stops listening and its guard ends', async () => {
    const state = new State();
    let asked = 0;
    const f = waitFor(
      state,
      () => {
        asked++;
        return state.value === 1;
      },
      5,
    );
    state.set(1);
    expect(await f).toBe(true);
    const before = asked;
    state.set(2);
    await new Promise((r) => setTimeout(r, 20)); // past the guard
    expect(asked).toBe(before);
  });

  it('smokeRun: import, play past 0.5 s silently from the start, pause', async () => {
    const a = await loadedApp({ duration: 2 });
    a.core.applyPlayImmediately = true;
    const run = smokeRun(a.controller, src('Sine.wav'), { guardMs: 60_000 });
    await until(() => a.core.loadState === WpCode.loadRunning);
    a.finishLoads(2);
    await until(() => a.core.calls.includes('play'));
    expect(a.core.volumeValue).toBe(0);
    expect(a.core.calls).toContain('seek 0.0');
    a.core.pos = 0.4;
    a.tick();
    await settle();
    expect(a.core.calls).not.toContain('pause'); // 0.4 s is not enough
    a.core.pos = 0.5;
    a.tick();
    expect(await run).toBeNull();
    expect(a.core.calls.at(-1)).toBe('pause');
    expect(a.library.tracks[0]?.title).toBe('Sine');
  });

  it('smokeRun: a file the library cannot take', async () => {
    const a = await loadedApp({ duration: 2 });
    expect(await smokeRun(a.controller, 'missing.wav', { guardMs: 1 })).toBe('import failed');
  });

  it('smokeRun: a load error of the core', async () => {
    const a = await loadedApp({ duration: 2 });
    const failing = smokeRun(a.controller, src('Bad.wav'), { guardMs: 60_000 });
    await until(() => a.core.loadState === WpCode.loadRunning);
    a.core.failLoad(WpCode.unsupportedFormat);
    a.tick();
    expect(await failing).toBe(`load failed, code ${String(WpCode.unsupportedFormat)}`);
  });

  it('smokeRun: a title too short to play past 0.5 s', async () => {
    const a = await loadedApp({ duration: 0.5 });
    const short = smokeRun(a.controller, src('Short.wav'), { guardMs: 60_000 });
    await until(() => a.core.loadState === WpCode.loadRunning);
    a.finishLoads(0.5);
    expect(await short).toBe('duration 0.5 s');
  });

  it('smokeRun: a core that does not play', async () => {
    const a = await loadedApp({ duration: 2 });
    a.core.applyPlayImmediately = false;
    const still = smokeRun(a.controller, src('Still.wav'), { guardMs: 20 });
    await until(() => a.core.loadState === WpCode.loadRunning);
    a.finishLoads(2);
    expect(await still).toBe('no playback, position 0 s');
  });
});
