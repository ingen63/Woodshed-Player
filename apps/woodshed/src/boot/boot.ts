// #176 (M9): the app with its real platform, as createAppController of app/lib/app/platform_web.dart (browser: WASM
// core in the AudioWorklet, library in the OPFS) and platform_native.dart (Tauri: the native core over the plugin
// `audio`, library in the app folder). The command line joins in a later part of M9.
import { RECORDINGS_FOLDER, WebAudioCore, WebRecorder } from '@woodshed/audio-web';
import {
  BrowserPlatform,
  OpfsFileStore,
  type Platform,
  tauriIpc,
  tauriListen,
  TauriExportFolder,
  TauriFileStore,
  TauriPlatform,
  WebMediaSession,
  wantsInstallHint,
  WebWakeLock,
} from '@woodshed/platform';
import { Library } from '@woodshed/storage';
import { mp3Available, TauriAudioCore, tauriIpc as audioIpc, tauriMp3Encode } from '@woodshed/tauri-audio';
import { AppController, noSync } from '../lib/app/app-controller.ts';
import { createDesktopRecording } from '../lib/app/desktop-recording.ts';
import { LibrarySettingsStore } from '../lib/app/library-settings-store.ts';
import { MediaSessionLink } from '../lib/app/media-session-link.ts';
import { Mp3Exporter } from '../lib/app/mp3-exporter.ts';
import type { Recordings } from '../lib/app/recordings.ts';
import { createWebRecording } from '../lib/app/web-recording.ts';
import { WakeLockLink } from '../lib/app/wake-lock-link.ts';
import { MetronomeController, PlayerService } from '../lib/domain/index.ts';
import type { HintPlatform } from '../lib/ui/ui-platform.ts';
import { buildInfo } from './build-info.ts';

/** What the window needs besides the controller. */
export interface Booted {
  readonly controller: AppController;
  readonly hint: HintPlatform;
  /** #39/AK3: the device is a cache of the cloud (browser). */
  readonly cacheControls: boolean;
  /** #39/AK6: the hint to add the web app to the home screen (iPhone and iPad in the browser). */
  readonly installHint: boolean;
  /** #4, #147: the recording button and the switch «Armed»; null where nothing can be recorded. */
  readonly recording: Recordings['recording'];
  readonly practiceRecording: Recordings['practiceRecording'];
}

/** The app runs inside Tauri (the IPC of Tauri is there). */
export function inTauri(): boolean {
  return '__TAURI_INTERNALS__' in globalThis;
}

async function controllerOf(
  files: Platform,
  library: Library,
  metronome: MetronomeController,
  player: PlayerService,
  trimmer: AppController['trimmer'],
  exporter: AppController['exporter'] = null,
): Promise<AppController> {
  await library.load();
  // #141/AK3: in the background, once per device
  void library.fillYears();
  await metronome.restore();
  return new AppController({ library, player, metronome, files, trimmer, exporter });
}

/** In the browser: the WASM core, the library in the OPFS, import through the file picker. */
export async function bootBrowser(): Promise<Booted> {
  const files = new BrowserPlatform(buildInfo());
  const store = await OpfsFileStore.open();
  const core = await WebAudioCore.create({ bytesOf: (path) => store.read(path) });
  // in the browser only the core knows the duration, once it loads the file
  const library = new Library(store, { probe: () => null, readSource: (path) => files.readPicked(path) });
  const metronome = new MetronomeController(core.metronome, {
    store: new LibrarySettingsStore(library),
    onRunningChanged: (on) => (files as Platform).keepAwake(on),
  });
  const player = new PlayerService(core);
  const controller = await controllerOf(files, library, metronome, player, (b, s, e) => core.trim(b, s, e));
  // #39/AK2: lock screen and headphone buttons; #109: the screen stays on while a track plays (both live as long as
  // the page, null where the browser lacks the API)
  const session = WebMediaSession.create();
  if (session !== null) new MediaSessionLink(session, controller);
  const wakeLock = WebWakeLock.create();
  if (wakeLock !== null) new WakeLockLink(wakeLock, player);
  // #157: the microphone of the browser; the takes of the worker in their own OPFS folder
  const { recording, practiceRecording } = createWebRecording({
    app: controller,
    mic: await WebRecorder.create(core),
    folder: await OpfsFileStore.open(RECORDINGS_FOLDER),
    hooks: files,
    onPageHidden: (hidden) => {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') hidden();
      });
      window.addEventListener('pagehide', hidden);
    },
  });
  const installHint = wantsInstallHint({
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints,
    standalone:
      (navigator as { standalone?: boolean }).standalone === true ||
      window.matchMedia('(display-mode: standalone)').matches,
  });
  return { controller, hint: 'browser', cacheControls: true, installHint, recording, practiceRecording };
}

/** In the desktop app: the native core, the library in the app folder (the container of the Flutter app, BP5). */
export async function bootTauri(): Promise<Booted> {
  const ipc = tauriIpc();
  const files = new TauriPlatform(ipc, buildInfo(), {
    mac: navigator.userAgent.includes('Mac'),
    listen: tauriListen(),
    pixelRatio: () => devicePixelRatio,
  });
  const store = await TauriFileStore.open(ipc);
  const audio = audioIpc();
  const core = await TauriAudioCore.create(audio);
  const library = new Library(store, {
    probe: (path) => core.fileDuration(path),
    readSource: (path) => files.readPicked(path),
  });
  const metronome = new MetronomeController(core.metronome, { store: new LibrarySettingsStore(library) });
  const player = new PlayerService(core);
  const mac = navigator.userAgent.includes('Mac');
  // #141: the export only on the Mac and only with the encoder (LAME) in the app; the sync joins in M10
  const exporter =
    mac && (await mp3Available(audio))
      ? new Mp3Exporter({
          library,
          fetchAudio: (t) => noSync.fetchAudio(t),
          encode: tauriMp3Encode(audio),
          folder: new TauriExportFolder(ipc, true),
        })
      : null;
  const controller = await controllerOf(files, library, metronome, player, (b, s, e) => core.trim(b, s, e), exporter);
  // #4, #113, #162: the native recorder; recordings outside the library folder (macOS) through the app
  const { recording, practiceRecording } = await createDesktopRecording({
    app: controller,
    ipc: audio,
    core,
    store,
    outside: {
      exists: async (path) => (await ipc.invoke('recording_exists', { path })) === true,
      delete: async (path) => {
        await ipc.invoke('recording_delete', { path });
      },
    },
  });
  return { controller, hint: 'desktop', cacheControls: false, installHint: false, recording, practiceRecording };
}
