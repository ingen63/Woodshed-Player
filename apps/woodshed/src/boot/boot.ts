// #176 (M9): the app with its real platform, as createAppController of app/lib/app/platform_web.dart (browser: WASM
// core in the AudioWorklet, library in the OPFS) and platform_native.dart (Tauri: the native core over the plugin
// `audio`, library in the app folder). The command line (#140) and the smoke test (#13/AK5) only in Tauri.
import { RECORDINGS_FOLDER, WebAudioCore, WebRecorder } from '@woodshed/audio-web';
import { resolveLocale, translator } from '@woodshed/i18n';
import {
  BrowserPlatform,
  IdbSecretStore,
  OpfsFileStore,
  type Platform,
  tauriIpc,
  tauriListen,
  TauriCommandConnections,
  TauriExportFolder,
  TauriFileStore,
  TauriLoopbackReceiver,
  TauriPlatform,
  TauriSecretStore,
  TauriSystemSignIn,
  WebMediaSession,
  wantsInstallHint,
  WebWakeLock,
} from '@woodshed/platform';
import { Library } from '@woodshed/storage';
import { CloudAccount, takeStartAnswer } from '@woodshed/sync';
import { mp3Available, TauriAudioCore, tauriIpc as audioIpc, tauriMp3Encode } from '@woodshed/tauri-audio';
import type { AppController } from '../lib/app/app-controller.ts';
import { startApp } from '../lib/app/app-start.ts';
import { followForeground, type PageEvents } from '../lib/app/foreground.ts';
import { CommandHandler } from '../lib/app/command-line.ts';
import { CommandServer } from '../lib/app/command-server.ts';
import { createDesktopRecording } from '../lib/app/desktop-recording.ts';
import { LibrarySettingsStore } from '../lib/app/library-settings-store.ts';
import { ArtworkUrls, nameInFolder } from '../lib/ui/artwork-urls.svelte.ts';
import { parseDropTarget } from '../lib/ui/drop-hit.ts';
import { MediaSessionLink } from '../lib/app/media-session-link.ts';
import { Mp3Exporter } from '../lib/app/mp3-exporter.ts';
import type { Recordings } from '../lib/app/recordings.ts';
import { smokeDrop } from '../lib/app/drop-smoke.ts';
import { RecInput, smokeRecording } from '../lib/app/recording-smoke.ts';
import { smokeRun } from '../lib/app/smoke.ts';
import { smokeStyles } from '../lib/app/style-smoke.ts';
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
  /** #176: the URL of a cover (Library.artworkPath); none in the browser, as the Flutter app. */
  readonly artworkUrl: (path: string | null) => string | null;
}

/** The app runs inside Tauri (the IPC of Tauri is there). */
export function inTauri(): boolean {
  return '__TAURI_INTERNALS__' in globalThis;
}

/** #194: the page of the browser or of the WebView of Tauri, for the return to the foreground. */
function browserPage(): PageEvents {
  return {
    get visibilityState() {
      return document.visibilityState;
    },
    onDocument: (type, handler) => document.addEventListener(type, handler),
    onWindow: (type, handler) => window.addEventListener(type, handler),
  };
}

/** In the browser: the WASM core, the library in the OPFS, import through the file picker. */
export async function bootBrowser(): Promise<Booted> {
  // #54: the answer of Google after a sign-in comes back in the fragment; taken before anything reads the address
  const answer = takeStartAnswer({
    hash: location.hash,
    pathname: location.pathname,
    search: location.search,
    replaceAddress: (url) => history.replaceState(null, '', url),
  });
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
  // #37, #54 (#177): Google Drive, its code loaded only once it is chosen (AK6); sign-in by leaving the page
  const cloud = new CloudAccount({
    library,
    loadGoogle: async () => {
      const g = await import('@woodshed/sync/google');
      return g.openWebGoogle({
        library,
        store: new IdbSecretStore(),
        transport: new g.FetchTransport(),
        origin: location.origin,
        pathname: location.pathname,
        navigate: (url) => location.assign(url),
        playing: () => player.isPlaying,
        fragment: answer,
      });
    },
  });
  // #192: the chosen sync opens at the start, in the background
  const controller = await startApp({
    library,
    player,
    metronome,
    files,
    trimmer: (b, s, e) => core.trim(b, s, e),
    sync: cloud.sync,
    cloud,
  });
  // #194: back in the foreground, the app syncs
  followForeground(browserPage(), () => controller.resumed());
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
  return {
    controller,
    hint: 'browser',
    cacheControls: true,
    installHint,
    recording,
    practiceRecording,
    artworkUrl: () => null,
  };
}

/** #37, #54, #161 (#177): the cloud account of the desktop app. Google Drive signs in through the sign-in window of
 *  the system (macOS) or the system browser and a receiver on 127.0.0.1 (Windows, Linux); its code is loaded only once
 *  it is chosen (AK6). Not offered without a token store (Linux without libsecret) and not in the smoke test. */
async function desktopCloud(o: {
  ipc: ReturnType<typeof tauriIpc>;
  files: TauriPlatform;
  library: Library;
  mac: boolean;
  smoke: boolean;
}): Promise<CloudAccount> {
  const secrets = new TauriSecretStore(o.ipc);
  const secretStoreMissing = !(await secrets.available());
  // the client secret of the desktop client (Windows, Linux) comes with the build, as --dart-define of Flutter
  const clientSecret = (import.meta.env as Record<string, string | undefined>)['WP_GOOGLE_DESKTOP_SECRET'];
  return new CloudAccount({
    library: o.library,
    chooseFolders: true,
    secretStoreMissing,
    loadGoogle:
      secretStoreMissing || o.smoke
        ? null
        : async () => {
            const g = await import('@woodshed/sync/google');
            return g.openDesktopGoogle({
              library: o.library,
              secrets,
              transport: new g.FetchTransport({ timeoutMs: 60_000 }),
              openUrl: (url) => o.files.openUrl(url),
              systemSignIn: o.mac ? new TauriSystemSignIn(o.ipc) : undefined,
              loopback: o.mac ? undefined : new TauriLoopbackReceiver(o.ipc),
              clientSecret,
            });
          },
  });
}

/** What the app learns of its smoke test (smoke_file, src-tauri/src/smoke.rs). */
interface SmokeRun {
  readonly mode: string;
  readonly wav: string | null;
  readonly dropped: readonly string[];
}

/** #13/AK5, #179: the flow of the smoke test's mode on the started app; null when every step worked. */
async function smokeFlow(
  run: SmokeRun,
  o: {
    controller: AppController;
    ipc: ReturnType<typeof tauriIpc>;
    audio: ReturnType<typeof audioIpc>;
    recording: Recordings['recording'];
    practiceRecording: Recordings['practiceRecording'];
  },
): Promise<string | null> {
  // #195: in every mode, the variables of the theme apply under the CSP of the package
  const root = getComputedStyle(document.documentElement);
  const styles = smokeStyles({
    variable: (name) => root.getPropertyValue(name),
    bodyFont: getComputedStyle(document.body).fontFamily,
  });
  if (styles !== null) return styles;
  switch (run.mode) {
    case '1':
      return smokeRun(o.controller, run.wav ?? '');
    case 'record': {
      if (o.recording === null || o.practiceRecording === null) return 'no recording with the artificial input';
      return smokeRecording(o.controller, {
        recording: o.recording,
        practice: o.practiceRecording,
        setInput: (input) =>
          o.audio.invoke('rec_set_input', { input }).then(
            () => true,
            () => false,
          ),
        l: translator('en'),
      });
    }
    case 'drop':
      return smokeDrop(o.controller, {
        files: run.dropped,
        find: (target) => {
          const want = JSON.stringify(target);
          for (const el of document.querySelectorAll('[data-drop]')) {
            if (JSON.stringify(parseDropTarget(el.getAttribute('data-drop'))) !== want) continue;
            const r = el.getBoundingClientRect();
            if (r.width > 0 && r.height > 0) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
          }
          return null;
        },
        drop: async (paths, at) => {
          await o.ipc.invoke('smoke_drop', { paths, x: at.x, y: at.y });
        },
      });
    case 'google': {
      const g = await import('@woodshed/sync/google');
      return g.smokeGoogleSignIn(
        new TauriSecretStore(o.ipc),
        new TauriLoopbackReceiver(o.ipc),
        async (url) => (await o.ipc.invoke('smoke_get', { url })) as number,
      );
    }
    default:
      return `mode ${run.mode} is not in the Tauri app`;
  }
}

/** In the desktop app: the native core, the library in the app folder (the container of the Flutter app, BP5). */
export async function bootTauri(): Promise<Booted> {
  const ipc = tauriIpc();
  const listen = tauriListen();
  const mac = navigator.userAgent.includes('Mac');
  const files = new TauriPlatform(ipc, buildInfo(), { mac, listen, pixelRatio: () => devicePixelRatio });
  // #13/AK5, #179: WP_SMOKE (tools/smoke_app.sh): the app on a temporary library with the files of the mode
  let smoke: SmokeRun | null = null;
  let smokeFailure: string | null = null;
  try {
    smoke = (await ipc.invoke('smoke_file')) as SmokeRun | null;
  } catch (e) {
    smokeFailure = String(e);
  }
  const store = await TauriFileStore.open(ipc);
  const audio = audioIpc();
  const core = await TauriAudioCore.create(audio);
  const library = new Library(store, {
    probe: (path) => core.fileDuration(path),
    readSource: (path) => files.readPicked(path),
  });
  const metronome = new MetronomeController(core.metronome, { store: new LibrarySettingsStore(library) });
  const player = new PlayerService(core);
  const cloud = await desktopCloud({ ipc, files, library, mac, smoke: smoke !== null || smokeFailure !== null });
  // #141: the export only on the Mac and only with the encoder (LAME) in the app; a file only in the cloud is fetched
  const exporter =
    mac && (await mp3Available(audio))
      ? new Mp3Exporter({
          library,
          fetchAudio: (t) => cloud.sync.fetchAudio(t),
          encode: tauriMp3Encode(audio),
          folder: new TauriExportFolder(ipc, true),
        })
      : null;
  // #192: the chosen sync opens at the start, in the background
  const controller = await startApp({
    library,
    player,
    metronome,
    files,
    trimmer: (b, s, e) => core.trim(b, s, e),
    exporter,
    sync: cloud.sync,
    cloud,
  });
  // #194: back in the foreground, the app syncs
  followForeground(browserPage(), () => controller.resumed());
  // #162 (#179): the smoke test of the recording reads the core's artificial input; set before the recorder asks for
  // its sources (a runner has no microphone)
  if (smoke?.mode === 'record') await audio.invoke('rec_set_input', { input: RecInput.silence }).catch(() => undefined);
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
  if (smoke !== null || smokeFailure !== null) {
    const run = smoke;
    const flow = (): Promise<string | null> =>
      run === null
        ? Promise.resolve(smokeFailure)
        : smokeFlow(run, { controller, ipc, audio, recording, practiceRecording });
    // the drop needs the page shown: its flow runs after the start
    const done = flow()
      .catch((e: unknown) => `exception: ${String(e)}`)
      .then((failure) => ipc.invoke('smoke_done', { failure: failure ?? '' }));
    if (run?.mode !== 'drop') await done;
  } else {
    // #140: the command line (macOS, Linux; Windows and Linux only play, as the Flutter app); texts of a recording in
    // the language of the system
    void CommandServer.start(
      new TauriCommandConnections(ipc, listen),
      new CommandHandler({
        app: controller,
        recording: mac ? recording : null,
        texts: () => translator(resolveLocale(navigator.languages)),
      }),
    );
  }
  // #176: covers through the file store (the asset protocol stays off, BP4)
  const covers = new ArtworkUrls(
    (path) => {
      const name = nameInFolder(store.base, path);
      return name === null ? Promise.resolve(null) : store.read(name);
    },
    (image) => URL.createObjectURL(image),
  );
  return {
    controller,
    hint: 'desktop',
    cacheControls: false,
    installHint: false,
    recording,
    practiceRecording,
    artworkUrl: (path) => covers.url(path),
  };
}
