// #192/AK4: both starts of the app (browser and desktop) go through startApp, which opens the sync; boot.ts itself
// needs the browser or Tauri, so its source is checked. The behaviour of startApp: lib/app/app-start.test.ts.
import { describe, expect, it } from 'vitest';
import boot from './boot.ts?raw';

const body = (name: string): string => {
  const start = boot.indexOf(`export async function ${name}(`);
  const end = boot.indexOf('\nexport ', start + 1);
  return boot.slice(start, end < 0 ? undefined : end);
};

describe('#192/AK4 the start of the app opens the sync', () => {
  it.each(['bootBrowser', 'bootTauri'])('%s creates the controller through startApp', (name) => {
    const b = body(name);
    expect(b.length).toBeGreaterThan(0);
    expect(b).toContain('await startApp(');
  });

  it.each(['bootBrowser', 'bootTauri'])('#194/AK4: %s reports the return to the foreground to the sync', (name) => {
    expect(body(name)).toContain('followForeground(browserPage(), () => controller.resumed());');
  });

  it('no controller is created past startApp', () => {
    expect(boot).not.toContain('new AppController(');
  });
});
