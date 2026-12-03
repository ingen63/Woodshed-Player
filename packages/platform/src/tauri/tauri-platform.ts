// #172 (docs/UMBAUPLAN-TAURI.md, M5): the services of the system in the desktop app. Files, folders and the dialogs run
// through the commands of the app (src/platform.rs). #176 (M9): title and appearance of the window through the window
// commands of Tauri, the menu bar of macOS, links and dragged files through the app (src/desktop.rs), as
// MainFlutterWindow.swift. The microphone: the core reports a refused device (#162); macOS asks on the first recording
// (NSMicrophoneUsageDescription). The command line follows in its own part of M9.
import type { BuildInfo, FileDragEvent, MenuCommand, Platform, Point } from '../types.ts';
import { parseFound, type Ipc, type Listen } from './ipc.ts';

/** The window of the app (tauri.conf.json). */
const WINDOW = 'main';

/** Event of the app for the items of the menu bar (src/desktop.rs, MENU_EVENT). */
export const MENU_EVENT = 'menu-command';

/** The events of Tauri for files dragged over the window. */
export const DRAG_EVENTS = {
  enter: 'tauri://drag-enter',
  over: 'tauri://drag-over',
  drop: 'tauri://drag-drop',
  leave: 'tauri://drag-leave',
} as const;

/** Audio files the app imports (#22), as AUDIO_EXTENSIONS of src/platform.rs and the filter of the dialog. */
export const AUDIO_EXTENSIONS: readonly string[] = ['mp3', 'm4a', 'aac', 'wav', 'aif', 'aiff', 'flac', 'caf'];

/** #22, #121: only audio files count, as MainFlutterWindow.swift reports them. */
export function audioPaths(paths: readonly string[]): string[] {
  return paths.filter((p) => {
    const name = p.slice(Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')) + 1);
    const dot = name.lastIndexOf('.');
    return dot > 0 && AUDIO_EXTENSIONS.includes(name.slice(dot + 1).toLowerCase());
  });
}

const MENU_COMMANDS: readonly string[] = ['about', 'help', 'shortcuts'] satisfies MenuCommand[];

export interface TauriPlatformOptions {
  /** macOS: the app has a menu bar (#144). */
  readonly mac?: boolean;
  /** Events of the app; without it no menu and no dragged files are reported. */
  readonly listen?: Listen;
  /** Device pixels per CSS pixel: Tauri reports dragged files in device pixels. */
  readonly pixelRatio?: () => number;
}

/** A position of Tauri (physical pixels) in CSS pixels of the page. */
function point(payload: unknown, ratio: number): Point | null {
  const p = (payload as { position?: { x?: unknown; y?: unknown } } | null)?.position;
  if (typeof p?.x !== 'number' || typeof p.y !== 'number') return null;
  return { x: p.x / ratio, y: p.y / ratio };
}

function paths(payload: unknown): string[] {
  const p = (payload as { paths?: unknown } | null)?.paths;
  // Stryker disable next-line ArrayDeclaration: a made-up entry is no audio file and is dropped by audioPaths
  return Array.isArray(p) ? p.filter((x): x is string => typeof x === 'string') : [];
}

export class TauriPlatform implements Platform {
  readonly #ipc: Ipc;
  readonly #build: BuildInfo;
  readonly #listen: Listen | null;
  readonly #ratio: () => number;
  #stopDrag: (() => void)[] = [];
  #stopMenu: (() => void)[] = [];
  /** Counts the handlers set, so a handler replaced while its events were being subscribed stops at once. */
  #dragGeneration = 0;
  #menuGeneration = 0;

  constructor(ipc: Ipc, build: BuildInfo, o: TauriPlatformOptions = {}) {
    this.#ipc = ipc;
    this.#build = build;
    this.hasMenuBar = o.mac ?? false;
    this.#listen = o.listen ?? null;
    this.#ratio = o.pixelRatio ?? (() => 1);
  }

  /** #144: the menu bar of macOS. */
  readonly hasMenuBar: boolean;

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

  /** #113/AK4: macOS asks the first time (src-tauri/src/mic.rs), as the Flutter app; Windows and Linux answer true and
   *  the core reports a refused device itself (#162). A failed question leaves it to the core as well. */
  async microphoneAccess(): Promise<boolean> {
    try {
      return (await this.#ipc.invoke('microphone_access')) as boolean;
    } catch {
      return true;
    }
  }

  /** The desktop needs no screen lock. */
  keepAwake(): void {}

  /** M9 (#140, BP7): the command line as a program of its own. */
  async commandSocket(): Promise<string | null> {
    return null;
  }

  /** Runs `command` and drops a failure: the window is cosmetic, the app goes on without it. */
  #fire(cmd: string, args: Record<string, unknown>): void {
    this.#ipc.invoke(cmd, args).catch(() => undefined);
  }

  /** #22, #121: files dragged over the window (Finder, file explorer); a drag without audio files is not reported. */
  onFileDrag(handler: ((event: FileDragEvent) => void) | null): void {
    // Stryker disable next-line UpdateOperator: any change of the generation tells the old subscriptions apart
    const generation = ++this.#dragGeneration;
    for (const stop of this.#stopDrag.splice(0)) stop();
    // Stryker disable next-line ConditionalExpression: without events #subscribe does nothing either
    if (handler === null || this.#listen === null) return;
    let audio = false;
    const over = (payload: unknown): void => {
      const position = point(payload, this.#ratio());
      if (audio && position !== null) handler({ kind: 'over', position });
    };
    const events: [string, (payload: unknown) => void][] = [
      [
        DRAG_EVENTS.enter,
        (p) => {
          audio = audioPaths(paths(p)).length > 0;
          over(p);
        },
      ],
      [DRAG_EVENTS.over, over],
      [
        DRAG_EVENTS.drop,
        (p) => {
          const files = audioPaths(paths(p));
          audio = false;
          handler(
            files.length > 0 ? { kind: 'drop', paths: files, position: point(p, this.#ratio()) } : { kind: 'leave' },
          );
        },
      ],
      [
        DRAG_EVENTS.leave,
        () => {
          audio = false;
          handler({ kind: 'leave' });
        },
      ],
    ];
    for (const [event, h] of events)
      this.#subscribe(event, h, () => this.#dragGeneration === generation, this.#stopDrag);
  }

  /** Subscribes `handler`; a subscription that comes back after its handler was replaced stops at once. */
  #subscribe(event: string, handler: (payload: unknown) => void, current: () => boolean, stops: (() => void)[]): void {
    void this.#listen?.(event, handler).then((stop) => {
      if (current()) stops.push(stop);
      else stop();
    });
  }

  async buildInfo(): Promise<BuildInfo> {
    return this.#build;
  }

  /** The title bar of the window. */
  showWindowTitle(title: string): void {
    this.#fire('plugin:window|set_title', { label: WINDOW, value: title });
  }

  /** #50/AK6: links in the system browser; only https (src/desktop.rs). */
  async openUrl(url: string): Promise<void> {
    await this.#ipc.invoke('open_url', { url });
  }

  /** #144/AK1: the menu bar of macOS with the titles of the UI language (app-menu-bar.ts). */
  localizeMenuBar(titles: Readonly<Record<string, string>>): void {
    if (this.hasMenuBar) this.#fire('set_app_menu', { titles });
  }

  /** #152: the title bar follows the appearance of the app; «system» follows the system. */
  showWindowAppearance(appearance: 'system' | 'light' | 'dark'): void {
    this.#fire('plugin:window|set_theme', { label: WINDOW, value: appearance === 'system' ? null : appearance });
  }

  /** #144: About, Help and Keyboard Shortcuts of the menu bar. */
  onMenuCommand(handler: ((command: MenuCommand) => void) | null): void {
    // Stryker disable next-line UpdateOperator: any change of the generation tells the old subscriptions apart
    const generation = ++this.#menuGeneration;
    for (const stop of this.#stopMenu.splice(0)) stop();
    if (handler === null) return;
    this.#subscribe(
      MENU_EVENT,
      (p) => {
        if (MENU_COMMANDS.includes(p as MenuCommand)) handler(p as MenuCommand);
      },
      () => this.#menuGeneration === generation,
      this.#stopMenu,
    );
  }
}
