// #172/AK1 (docs/UMBAUPLAN-TAURI.md, M5): what the app needs of the place it runs in, as in the Flutter app:
// FileStore (app/lib/app/file_platform.dart, file_store_io.dart, file_store_web.dart), SecretStore
// (app/lib/sync/secret_store.dart, keychain_store.dart, idb_secret_store.dart), Platform (FilePlatform,
// platform_native.dart, platform_web.dart, file_platform_web.dart), file drop (file_drop.dart), Media Session
// (media_session.dart) and Wake Lock (wake_lock.dart). Browser implementations in browser/, Tauri ones in tauri/.

/** Storage used by the library, shown in the library footer. */
export interface StorageInfo {
  /** Bytes used (desktop: the library folder; browser: everything the page stores). */
  readonly used: number;
  /** Quota in bytes the browser grants the page; absent on the desktop. */
  readonly quota?: number;
  /** Persistent storage granted (the browser won't evict it on its own); absent on the desktop. */
  readonly persisted?: boolean;
}

/**
 * Library storage (#35). Names are relative and separated by «/» («library.json», «Tracks/‹id›.mp3»). A write
 * replaces the whole file; writes and deletes run in call order.
 */
export interface FileStore {
  /** Contents, or null if the file is missing. */
  read(name: string): Promise<Uint8Array | null>;
  /** Creates or replaces the file (missing folders are created). */
  write(name: string, bytes: Uint8Array): Promise<void>;
  exists(name: string): Promise<boolean>;
  /** Deletes the file if it exists. */
  delete(name: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  /** SHA-256 of the contents (64 hex digits), or null if the file is missing. */
  sha256(name: string): Promise<string | null>;
  /** Location for the audio core: the device-local path on the desktop, the name in the browser. */
  locate(name: string): string;
  /** Device-local path (desktop); null in the browser, which has no paths. */
  localPath(name: string): string | null;
  /** Used (and, in the browser, available) storage. */
  storageInfo(): Promise<StorageInfo>;
  /** Size of the file in bytes, or null if it is missing (#39/AK3: size of the audio cache). */
  size(name: string): Promise<number | null>;
  /** Requests persistent storage (browser only, `navigator.storage.persist()`); null elsewhere. */
  requestPersistence(): Promise<boolean | null>;
}

/** Where the sign-in of a cloud provider is kept (#54/AK1): never in library.json or device.json. */
export interface SecretStore {
  read(key: string): Promise<string | null>;
  write(key: string, value: string): Promise<void>;
  /** Removes the entry if there is one. */
  delete(key: string): Promise<void>;
}

/** A position in logical pixels of the view. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/** #121: files dragged from outside the app (Finder, file explorer) over the window. */
export type FileDragEvent =
  /** The files are over the window at `position`. */
  | { readonly kind: 'over'; readonly position: Point }
  /** The drag left the window or was cancelled. */
  | { readonly kind: 'leave' }
  /** The files were dropped at `position`; null if the platform did not say where. */
  | { readonly kind: 'drop'; readonly paths: readonly string[]; readonly position: Point | null };

/** Git tag, build date and commit of this build (#50/AK6), stamped in at build time; null if unknown. */
export interface BuildInfo {
  readonly tag: string | null;
  /** Build date (UTC day) as YYYY-MM-DD. */
  readonly date: string | null;
  /** Short hash of the built commit, with «+» if the working tree had changes. */
  readonly commit: string | null;
}

/** Appearance chosen in the app (#152). */
export type Appearance = 'system' | 'light' | 'dark';

/** Services of the system (FilePlatform of the Flutter app). */
export interface Platform {
  /** Audio files (several); empty if cancelled. Paths on the desktop, keys «web:<n>/<name>» in the browser. */
  pickAudioFiles(): Promise<string[]>;
  /** The contents of a picked or dropped file (`readLocalFile`, `WebFilePlatform.take`); null if it is gone. */
  readPicked(path: string): Promise<Uint8Array | null>;
  /** #141: a folder to export into, with `prompt` on the button; null if cancelled or not possible here. */
  pickFolder(prompt: string): Promise<string | null>;
  /** Application Support of the app; null in the browser. */
  supportDir(): Promise<string | null>;
  /** Folder for recordings (#113, #162; #157: the browser's storage); null where nothing is recorded. */
  recordingsDir(): Promise<string | null>;
  /** #113/AK4: whether the app may use the microphone; asks the user the first time. */
  microphoneAccess(): Promise<boolean>;
  /** Keep the screen on (iPhone/iPad while the metronome runs). */
  keepAwake(on: boolean): void;
  /** #140: socket file of the command line; null where the app has no command line. */
  commandSocket(): Promise<string | null>;
  /** Files are dragged over the window or dropped on it (#22, #121); null stops the reports. */
  onFileDrag(handler: ((event: FileDragEvent) => void) | null): void;
  /** Git tag, build date and commit of this build (#50/AK6). */
  buildInfo(): Promise<BuildInfo>;
  /** Shows `title` in the title bar of the window (browser: the title of the tab). */
  showWindowTitle(title: string): void;
  /** Opens `url` in the system browser (#50/AK6); only https. */
  openUrl(url: string): Promise<void>;
  /** The app has a native menu bar (macOS, #144). */
  readonly hasMenuBar: boolean;
  /** Titles of the standard items of the menu bar in the UI language (#144/AK1); no-op without a menu bar. */
  localizeMenuBar(titles: Readonly<Record<string, string>>): void;
  /** #152: the title bar of the window (macOS) follows the appearance chosen in the app. */
  showWindowAppearance(appearance: Appearance): void;
  /** #144, #50/AK6, #148/AK1: an item of the app was chosen in the menu bar; null stops the reports. */
  onMenuCommand(handler: ((command: MenuCommand) => void) | null): void;
}

/** #141: the folder an export writes into (paths are «<folder>/<name>»); the desktop app only a folder picked for it. */
export interface ExportFolder {
  /** Names of the files in `folder`; rejects if it cannot be read. */
  list(folder: string): Promise<string[]>;
  /** Two names that differ only in case are the same file (macOS, Windows). */
  readonly caseInsensitive: boolean;
  read(path: string): Promise<Uint8Array>;
  write(path: string, bytes: Uint8Array): Promise<void>;
  /** Removes `path`; gone already is fine. */
  remove(path: string): Promise<void>;
}

/** #140: what the connections of the command line tell the app (src-tauri/src/cli.rs); one connection per call. */
export interface CommandEvents {
  open(id: number): void;
  /** One line from the program, without the newline. */
  line(id: number, text: string): void;
  /** The program went away (or closed its side). */
  closed(id: number): void;
}

/** #140: the local socket of the command line in the desktop app (macOS and Linux). */
export interface CommandConnections {
  /** Starts listening once `events` hear; false if the socket cannot be opened (the app works without it). */
  listen(events: CommandEvents): Promise<boolean>;
  /** One line to the program, without the newline. */
  write(id: number, text: string): Promise<void>;
  /** Ends the connection. */
  close(id: number): Promise<void>;
}

/** The items of the macOS menu bar that the app handles itself (About, Help, Keyboard Shortcuts). */
export type MenuCommand = 'about' | 'help' | 'shortcuts';

/** Actions of the system's media controls (lock screen, headphones), as `MediaAction` of media_session.dart. */
export const MediaAction = {
  play: 'play',
  pause: 'pause',
  stop: 'stop',
  seekTo: 'seekto',
  seekBackward: 'seekbackward',
  seekForward: 'seekforward',
} as const;
export type MediaAction = (typeof MediaAction)[keyof typeof MediaAction];

/** What the app needs of `navigator.mediaSession` (#39/AK5). */
export interface MediaSessionApi {
  /** Title and artist of the current track; null title: no track. */
  setMetadata(title: string | null, artist: string | null): void;
  /** «none», «paused» or «playing». */
  setPlaybackState(state: 'none' | 'paused' | 'playing'): void;
  setPositionState(duration: number, position: number, rate: number): void;
  /** `handler` gets the time of «seekto», null for the other actions. */
  setActionHandler(action: MediaAction, handler: (time: number | null) => void): void;
}

/** A held screen wake lock (#109). */
export interface WakeLockHandle {
  /** True once the lock is gone, by `release` or by the browser (page hidden). */
  readonly released: boolean;
  release(): void;
}

/** What the app needs of `navigator.wakeLock` and the page visibility (#109). */
export interface WakeLockApi {
  /** Requests the screen lock; null if the browser refuses it. Never rejects. */
  request(): Promise<WakeLockHandle | null>;
  /** `handler` runs each time the page becomes visible again. */
  onVisible(handler: () => void): void;
}
