// #36/AK5 (#176): the metronome settings in the shared state of the library.
import { describe, expect, it } from 'vitest';
import { LibrarySettingsStore } from './library-settings-store.ts';
import { loadedApp } from './testing/test-app.ts';

describe('#36/AK5 LibrarySettingsStore', () => {
  it('reads nothing from a new library and what was saved afterwards', async () => {
    const a = await loadedApp();
    const s = new LibrarySettingsStore(a.library);
    await expect(s.load()).resolves.toBeNull();
    await s.save({ bpm: 90 });
    await expect(s.load()).resolves.toEqual({ bpm: 90 });
    expect(a.library.metronomePreset).toEqual({ bpm: 90 });
  });

  it('keeps the settings when something other than an object comes', async () => {
    const a = await loadedApp();
    const s = new LibrarySettingsStore(a.library);
    await s.save({ bpm: 90 });
    await s.save([1, 2]);
    await expect(s.load()).resolves.toEqual({ bpm: 90 });
  });
});
