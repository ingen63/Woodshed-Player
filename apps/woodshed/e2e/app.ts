// #175/AK4: helpers of the Playwright tests against the browser build with the fake platform of the demo
// (src/demo/demo-app.ts), as app/integration_test/ui_helpers.dart: start, sizes, the state of the app read through the
// test hook (globalThis.woodshed), waiting for states instead of fixed times.
import { expect, type Page } from '@playwright/test';

/** The three widths of the layouts (< 600, 600–1000, > 1000 px), as desktopSize, tabletSize, phoneSize. */
export const sizes = {
  desktop: { width: 1280, height: 800 },
  tablet: { width: 820, height: 1180 },
  phone: { width: 390, height: 844 },
} as const;
export type SizeName = keyof typeof sizes;

/** Starts the app with `query` (lang, platform, demo …); English on a Mac unless the query says otherwise. */
export async function start(page: Page, query: Record<string, string> = {}): Promise<void> {
  const q = new URLSearchParams({ lang: 'en', platform: 'mac', ...query });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`/?${q.toString()}`);
  await expect(page.locator('[data-testid^="layout:"]')).toHaveCount(1);
  expect(errors).toEqual([]);
}

/** The state the tests check, read from the controller of the demo. */
export interface AppState {
  hasTrack: boolean;
  duration: number;
  playing: boolean;
  position: number;
  loopEnabled: boolean;
  loopStart: number;
  loopEnd: number;
  activeLoop: readonly [number, number] | null;
  speedEnabled: boolean;
  speed: number;
  volume: number;
  area: string;
  shuffle: boolean;
  repeat: string;
  bpm: number;
  metronomeRunning: boolean;
}

interface Hook {
  controller: {
    area: string;
    shuffle: boolean;
    repeat: string;
    player: {
      hasTrack: boolean;
      duration: number;
      isPlaying: boolean;
      position: number;
      volume: number;
      activeLoop: readonly [number, number] | null;
      settings: { loopEnabled: boolean; loopStart: number; loopEnd: number; speedEnabled: boolean; speed: number };
      seek(t: number): void;
      setLoopStart(t: number): void;
      setLoopEnd(t: number): void;
      setVolume(v: number): void;
    };
    metronome: { running: boolean; settings: { bpm: number }; setBpm(b: number): void };
  };
  files: { nextPick: string[] };
  tapClock: { now: number | null };
  addSource(name: string, title: string): void;
  l: { t(key: string, args?: Record<string, unknown>): string };
}

/** Runs `fn` with the test hook of the demo in the page (`fn` must not use anything outside it). */
export function withHook<T, A>(page: Page, fn: (w: Hook, arg: A) => T, arg: A): Promise<T> {
  return page.evaluate(`(${fn.toString()})(globalThis.woodshed, ${JSON.stringify(arg)})`) as Promise<T>;
}

export function state(page: Page): Promise<AppState> {
  return withHook(
    page,
    (w) => {
      const c = w.controller;
      const p = c.player;
      return {
        hasTrack: p.hasTrack,
        duration: p.duration,
        playing: p.isPlaying,
        position: p.position,
        loopEnabled: p.settings.loopEnabled,
        loopStart: p.settings.loopStart,
        loopEnd: p.settings.loopEnd,
        activeLoop: p.activeLoop,
        speedEnabled: p.settings.speedEnabled,
        speed: p.settings.speed,
        volume: p.volume,
        area: c.area,
        shuffle: c.shuffle,
        repeat: c.repeat,
        bpm: c.metronome.settings.bpm,
        metronomeRunning: c.metronome.running,
      };
    },
    null,
  );
}

/** Waits until `ok` holds for the state of the app (no fixed waiting time, #13/AK2). */
export async function until(page: Page, ok: (s: AppState) => boolean, what: string): Promise<AppState> {
  await expect.poll(async () => ok(await state(page)), { message: what, timeout: 5000 }).toBe(true);
  return state(page);
}

/** Imports a generated file with the tag title `title` through «Add tracks» of the empty library. */
export async function importTrack(page: Page, title: string): Promise<void> {
  await withHook(
    page,
    (w, t) => {
      w.addSource('test.mp3', t);
      w.files.nextPick = ['test.mp3'];
    },
    title,
  );
  await page.getByTestId('addFirst').click();
  await until(page, (s) => s.hasTrack, 'track loaded');
}

/** Shows the area `area` with its tab or segment. */
export async function showArea(page: Page, area: 'player' | 'practice' | 'metronome'): Promise<void> {
  await page.getByTestId(`area:${area}`).first().click();
  await until(page, (s) => s.area === area, `area ${area}`);
}

/** The text `key` in the language of the page. */
export function text(page: Page, key: string, args: Record<string, unknown> = {}): Promise<string> {
  return withHook(page, (w, a) => w.l.t(a.key, a.args), { key, args });
}
