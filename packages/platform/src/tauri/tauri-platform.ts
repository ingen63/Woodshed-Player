// #172 (docs/UMBAUPLAN-TAURI.md, M5): the services of the system in the desktop app. Files, folders and the dialogs run
// through the commands of the app (src/platform.rs). Menu bar, window title and appearance, dragging files into the
// window, links, microphone and command line follow with the platform integration (M9); until then they do what the
// browser does without them.
import type { BuildInfo, Platform } from '../types.ts';
import { parseFound, type Ipc } from './ipc.ts';

export class TauriPlatform implements Platform {
  readonly #ipc: Ipc;
  readonly #build: BuildInfo;

  constructor(ipc: Ipc, build: BuildInfo) {
    this.#ipc = ipc;
    this.#build = build;
  }

  /** M9 (#144): the menu bar of macOS. */
  readonly hasMenuBar = false;

  pickAudioFiles(): Promise<string[]> {
    return this.#ipc.invoke('pick_audio_files') as Promise<string[]>;
  }

  async readPicked(path: string): Promise<Uint8Array | null> {
    return parseFound((await this.#ipc.invoke('read_picked', { path })) as ArrayBuffer);
  }

  pickFolder(prompt: string): Promise<string | null> {
    return this.#ipc.invoke('pick_folder', { prompt }) as Promise<string | null>;
  }

  async #dirs(): Promise<[string, string, string]> {
    return (await this.#ipc.invoke('files_dirs')) as [string, string, string];
  }

  async supportDir(): Promise<string | null> {
    return (await this.#dirs())[1];
  }

  async recordingsDir(): Promise<string | null> {
    return (await this.#dirs())[2];
  }

  /** M9 (#113/AK4): the dialog of the system; until then the core reports a refused device (#162, as on Linux). */
  async microphoneAccess(): Promise<boolean> {
    return true;
  }

  /** The desktop needs no screen lock. */
  keepAwake(): void {}

  /** M9 (#140, BP7): the command line as a program of its own. */
  async commandSocket(): Promise<string | null> {
    return null;
  }

  /** M9 (#121): dragging files into the window. */
  onFileDrag(): void {}

  async buildInfo(): Promise<BuildInfo> {
    return this.#build;
  }

  /** M9: the title bar of the window. */
  showWindowTitle(): void {}

  /** M9 (#50/AK6): links in the system browser. */
  async openUrl(): Promise<void> {}

  localizeMenuBar(): void {}

  showWindowAppearance(): void {}
}
