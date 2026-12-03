// #36/AK5 (#176): the settings of the metronome and the ramp presets are shared settings; they live in the shared
// state of the library instead of a file of their own (library_settings_store.dart). The file metronome.json of the
// desktop app before #36 was taken over by the Flutter app; the Tauri app reads the same library.
import type { Library } from '@woodshed/storage';
import type { SettingsStore } from '../domain/metronome-controller.ts';

export class LibrarySettingsStore implements SettingsStore {
  readonly #library: Library;

  constructor(library: Library) {
    this.#library = library;
  }

  load(): Promise<unknown> {
    return Promise.resolve(this.#library.metronomePreset);
  }

  save(json: object): Promise<void> {
    if (!Array.isArray(json)) this.#library.metronomePreset = json as NonNullable<Library['metronomePreset']>;
    return Promise.resolve();
  }
}
