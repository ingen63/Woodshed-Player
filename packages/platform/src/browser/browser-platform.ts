// #34, #35, #121, #157: the services of the system in the browser, as WebFilePlatform of the Flutter app
// (app/lib/app/file_platform_web.dart). Picked and dropped files are read into memory under a key
// «web:<n>/<file name>»; the library takes them once with that key (`readPicked`) and keeps them in the OPFS.
import type { BuildInfo, FileDragEvent, Platform, Point } from '../types.ts';

/** What the platform needs of the page (window and document; a stand-in in tests). */
export interface Page {
  readonly document: Pick<Document, 'createElement' | 'body' | 'title'> & { title: string };
  addEventListener(type: string, listener: (e: DragEvent) => void): void;
  removeEventListener(type: string, listener: (e: DragEvent) => void): void;
  open(url: string, target: string, features: string): unknown;
}

/** #157: the folder name of recordings; their paths are names of the recorder, not files. */
export const RECORDINGS = 'recordings';

/** The file types the picker offers, as the Flutter web app. */
export const ACCEPT = 'audio/*,.mp3,.wav,.flac,.m4a,.aac';

async function bytesOf(file: File): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer());
}

export class BrowserPlatform implements Platform {
  readonly #page: Page;
  readonly #build: BuildInfo;
  readonly #files = new Map<string, Uint8Array>();
  #count = 0;
  #onDrag: ((event: FileDragEvent) => void) | null = null;
  #listeners: [string, (e: DragEvent) => void][] | null = null;
  /** Nested elements report enter and leave in pairs; at zero the drag has left the page. */
  #depth = 0;

  /** #157: opens the microphone for a recording; null where the browser cannot record. */
  microphone: (() => Promise<boolean>) | null = null;
  /** #157: the bytes of a finished recording, for paths under `recordings/`. */
  recording: ((path: string) => Promise<Uint8Array | null>) | null = null;

  constructor(build: BuildInfo, page: Page = window as unknown as Page) {
    this.#build = build;
    this.#page = page;
  }

  readonly hasMenuBar = false;

  /** Holds bytes for pickup and returns their key (file picker, drop). */
  register(name: string, bytes: Uint8Array): string {
    const key = `web:${++this.#count}/${name}`;
    this.#files.set(key, bytes);
    return key;
  }

  async readPicked(path: string): Promise<Uint8Array | null> {
    if (this.recording && path.startsWith(`${RECORDINGS}/`)) return this.recording(path);
    const bytes = this.#files.get(path) ?? null;
    this.#files.delete(path);
    return bytes;
  }

  async pickAudioFiles(): Promise<string[]> {
    const input = this.#page.document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = ACCEPT;
    input.style.display = 'none';
    const picked = new Promise<File[]>((resolve) => {
      input.onchange = () => resolve([...(input.files ?? [])]);
      input.addEventListener('cancel', () => resolve([]));
    });
    this.#page.document.body.append(input);
    input.click();
    try {
      const files = await picked;
      const keys: string[] = [];
      for (const f of files) keys.push(this.register(f.name, await bytesOf(f)));
      return keys;
    } finally {
      input.remove();
    }
  }

  /** #141: no export in the browser. */
  async pickFolder(): Promise<string | null> {
    return null;
  }

  async supportDir(): Promise<string | null> {
    return null;
  }

  /** #157: recordings exist only where the browser can record. */
  async recordingsDir(): Promise<string | null> {
    return this.microphone ? RECORDINGS : null;
  }

  /** #157: opens the microphone (the browser asks the first time); false if refused or not possible. */
  async microphoneAccess(): Promise<boolean> {
    return (await this.microphone?.()) ?? false;
  }

  /** The screen lock runs through WebWakeLock (#109). */
  keepAwake(): void {}

  /** #140: no command line in the browser. */
  async commandSocket(): Promise<string | null> {
    return null;
  }

  async buildInfo(): Promise<BuildInfo> {
    return this.#build;
  }

  showWindowTitle(title: string): void {
    this.#page.document.title = title;
  }

  /** #50/AK6: links open in a new tab, without access to this page. */
  async openUrl(url: string): Promise<void> {
    if (url.startsWith('https://')) this.#page.open(url, '_blank', 'noopener');
  }

  localizeMenuBar(): void {}

  /** The browser has no menu bar of the app. */
  onMenuCommand(): void {}

  showWindowAppearance(): void {}

  /** #121: files dragged from the file explorer over the page, reported with their position. */
  onFileDrag(handler: ((event: FileDragEvent) => void) | null): void {
    this.#onDrag = handler;
    if (handler && !this.#listeners) this.#listen();
  }

  #listen(): void {
    const listeners: [string, (e: DragEvent) => void][] = [];
    const on = (type: string, f: (e: DragEvent) => void) => {
      const listener = (e: DragEvent) => {
        if (e.dataTransfer?.types.includes('Files')) f(e);
      };
      this.#page.addEventListener(type, listener);
      listeners.push([type, listener]);
    };
    const at = (e: DragEvent): Point => ({ x: e.clientX, y: e.clientY });
    on('dragenter', (e) => {
      e.preventDefault();
      this.#depth++;
    });
    on('dragover', (e) => {
      // without this the browser opens the file instead of handing it to the page
      e.preventDefault();
      (e.dataTransfer as DataTransfer).dropEffect = 'copy';
      this.#onDrag?.({ kind: 'over', position: at(e) });
    });
    on('dragleave', () => {
      if (--this.#depth > 0) return;
      this.#depth = 0;
      this.#onDrag?.({ kind: 'leave' });
    });
    on('drop', (e) => {
      e.preventDefault();
      this.#depth = 0;
      const position = at(e);
      const files = [...(e.dataTransfer as DataTransfer).files];
      void (async () => {
        const paths: string[] = [];
        for (const f of files) paths.push(this.register(f.name, await bytesOf(f)));
        this.#onDrag?.({ kind: 'drop', paths, position });
      })();
    });
    this.#listeners = listeners;
  }

  /** Removes the page listeners (tests, end of the app). */
  dispose(): void {
    for (const [type, listener] of this.#listeners ?? []) this.#page.removeEventListener(type, listener);
    this.#listeners = null;
    this.#onDrag = null;
  }
}
