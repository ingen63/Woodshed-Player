// The app without views for the tests, as FakeFiles and TestApp of app/test/fakes.dart: fake core, timers and
// metronome, a library in memory (never the real one) and the controller. Loads finish with `finishLoads`.
import {
  type Appearance,
  type BuildInfo,
  type FileDragEvent,
  MemoryFileStore,
  type MenuCommand,
  type Platform,
} from '@woodshed/platform';
import { type AudioTrimmer, DeviceSettings, Library, type RandomSource } from '@woodshed/storage';
import { Random } from '@woodshed/test-kit/random';
import { WpCode } from '@woodshed/audio-web';
import { MetronomeController, PlayerService, type PeriodicTimer } from '../../domain/index.ts';
import { FakeCore, FakeMetronome, FakeTimer } from '../../domain/testing/fakes.ts';
import { AppController, type SyncPort } from '../app-controller.ts';
import type { CloudAccount } from '../cloud-account.ts';
import type { TrackExporter } from '../track-export.ts';

/** Import sources of the tests: name → contents (generated text, no real audio). */
export const sources = new Map<string, Uint8Array>();

/** A source `name` with distinct contents (otherwise a duplicate, #35); returns its name. */
export function src(name: string, contents = `audio ${name}`): string {
  sources.set(name, new TextEncoder().encode(contents));
  return name;
}

/** An MP3-like file whose ID3v2.3 tag holds a front cover (as in the tests of packages/storage). */
export function withCover(contents: string, cover: number[]): Uint8Array {
  const syncsafe = (v: number) => [(v >> 21) & 0x7f, (v >> 14) & 0x7f, (v >> 7) & 0x7f, v & 0x7f];
  const codes = (s: string) => [...s].map((c) => c.charCodeAt(0));
  const apic = [0, ...codes('image/jpeg'), 0, 3, 0, ...cover];
  const frame = [...codes('APIC'), 0, 0, 0, apic.length, 0, 0, ...apic];
  return new Uint8Array([
    ...codes('ID3'),
    3,
    0,
    0,
    ...syncsafe(frame.length),
    ...frame,
    ...new TextEncoder().encode(contents),
  ]);
}

/** The platform of the tests (FakeFiles): records what the app asked for. */
export class FakeFiles implements Platform {
  nextPick: string[] = [];
  picks = 0;
  async pickAudioFiles(): Promise<string[]> {
    this.picks++;
    return this.nextPick;
  }
  async readPicked(path: string): Promise<Uint8Array | null> {
    return sources.get(path) ?? null;
  }
  /** #141: the folder the next export picks (null: cancelled) and the prompts it was asked with. */
  nextFolder: string | null = null;
  readonly folderPrompts: string[] = [];
  async pickFolder(prompt: string): Promise<string | null> {
    this.folderPrompts.push(prompt);
    return this.nextFolder;
  }
  async supportDir(): Promise<string | null> {
    return null;
  }
  /** Folder for recordings (#4); null: none. */
  recordings: string | null = null;
  async recordingsDir(): Promise<string | null> {
    return this.recordings;
  }
  /** #113/AK4: answer of the microphone permission; `microphoneAsked` counts the questions. */
  microphoneGranted = true;
  microphoneAsked = 0;
  async microphoneAccess(): Promise<boolean> {
    this.microphoneAsked++;
    return this.microphoneGranted;
  }
  keepAwake(): void {}
  /** #140: socket file of the command line; null as in the browser. */
  socket: string | null = null;
  async commandSocket(): Promise<string | null> {
    return this.socket;
  }
  /** Files dragged over or dropped on the window (#121). */
  fileDrag: ((event: FileDragEvent) => void) | null = null;
  onFileDrag(handler: ((event: FileDragEvent) => void) | null): void {
    this.fileDrag = handler;
  }
  /** Files dropped on the window without a position (#22). */
  drop(paths: string[]): void {
    this.fileDrag?.({ kind: 'drop', paths, position: null });
  }
  /** Tag and build date this fake build reports (#50/AK6). */
  build: BuildInfo = { tag: null, date: null, commit: null };
  async buildInfo(): Promise<BuildInfo> {
    return this.build;
  }
  /** URLs handed to the system browser (#50). */
  readonly opened: string[] = [];
  async openUrl(url: string): Promise<void> {
    this.opened.push(url);
  }
  hasMenuBar = false;
  menuTitles: Readonly<Record<string, string>> | null = null;
  localizeMenuBar(titles: Readonly<Record<string, string>>): void {
    this.menuTitles = titles;
  }
  /** Appearances handed to the window's title bar, in order (#152). */
  readonly windowAppearances: Appearance[] = [];
  showWindowAppearance(a: Appearance): void {
    this.windowAppearances.push(a);
  }
  /** #144: the handler of the items of the app in the menu bar. */
  menuCommand: ((command: MenuCommand) => void) | null = null;
  onMenuCommand(handler: ((command: MenuCommand) => void) | null): void {
    this.menuCommand = handler;
  }
  /** Titles shown in the title bar of the window. */
  readonly windowTitles: string[] = [];
  showWindowTitle(title: string): void {
    this.windowTitles.push(title);
  }
}

export interface TestAppOptions {
  /** Duration of each imported file in seconds (null: unknown on import, as in the browser). */
  duration?: number | null;
  store?: MemoryFileStore;
  sync?: (library: Library) => SyncPort;
  cloud?: CloudAccount;
  random?: RandomSource;
  trimmer?: AudioTrimmer;
  exporter?: TrackExporter;
  /** #123: the section «Library» is closed on a new device; tests about its rows start with it open. */
  libraryOpen?: boolean;
  build?: BuildInfo;
}

/** Core, timers, library and controller together. */
export class TestApp {
  readonly core = new FakeCore();
  readonly timers: FakeTimer[] = [];
  readonly metronome = new FakeMetronome();
  readonly files = new FakeFiles();
  readonly store: MemoryFileStore;
  readonly library: Library;
  readonly player: PlayerService;
  readonly controller: AppController;

  constructor(o: TestAppOptions = {}) {
    if (o.build !== undefined) this.files.build = o.build;
    this.store = o.store ?? new MemoryFileStore();
    // the device ID comes from the same random source the library would have used, so IDs stay as before
    const r = new Random(3);
    if ((o.libraryOpen ?? true) && !this.store.files.has(DeviceSettings.fileName)) {
      const device = new DeviceSettings({ deviceId: DeviceSettings.newDeviceId(r), libraryOpen: true });
      this.store.files.set(DeviceSettings.fileName, new TextEncoder().encode(JSON.stringify(device.toJson())));
    }
    const duration = o.duration === undefined ? 30 : o.duration;
    this.library = new Library(this.store, {
      probe: () => duration,
      readSource: async (s) => sources.get(s) ?? null,
      saveDelay: 0,
      random: r,
    });
    this.player = new PlayerService(this.core, {
      timerFactory: (interval, onTick) => {
        const t = new FakeTimer(interval, onTick as (timer: PeriodicTimer) => void);
        this.timers.push(t);
        return t;
      },
    });
    this.controller = new AppController({
      library: this.library,
      player: this.player,
      metronome: new MetronomeController(this.metronome),
      files: this.files,
      ...(o.sync === undefined ? {} : { sync: o.sync(this.library) }),
      ...(o.cloud === undefined ? {} : { cloud: o.cloud }),
      random: o.random ?? new Random(7),
      ...(o.trimmer === undefined ? {} : { trimmer: o.trimmer }),
      ...(o.exporter === undefined ? {} : { exporter: o.exporter }),
    });
  }

  /** Finishes a running load and lets the position poll run once. */
  finishLoads(duration = 30): void {
    if (this.core.loadState === WpCode.loadRunning) this.core.finishLoad(duration);
    this.tick();
  }

  tick(): void {
    for (const t of this.timers.filter((x) => x.active)) t.onTick(t);
  }
}

export async function loadedApp(o: TestAppOptions = {}): Promise<TestApp> {
  const a = new TestApp(o);
  await a.library.load();
  return a;
}

/** Waits until `done` holds, polling, instead of a fixed time (#92, #78); fails only after `hangGuardMs`. */
export async function eventually(done: () => boolean, what: string, hangGuardMs = 10000): Promise<void> {
  const start = Date.now();
  while (!done() && Date.now() - start < hangGuardMs) await new Promise((r) => setTimeout(r, 2));
  if (!done()) throw new Error(`hang: «${what}» not reached within ${String(hangGuardMs / 1000)} s`);
}

/** Lets pending promise callbacks run (Future.delayed(Duration.zero)). */
export const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
