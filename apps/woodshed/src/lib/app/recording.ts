// #202: the recordings of @woodshed/recording bound to the AppController: the library takes the recordings (#4) and
// holds the settings of this device (#113, #147, #156); the takes of «Armed» are named after the title loaded in the
// area Practice (#147/AK8). The classes keep `app`, so the views, the command line and the tests see them as before.
import {
  createDesktopRecording as createDesktop,
  createWebRecording as createWeb,
  type BrowserRecorderOptions,
  type MicRecorder,
  type OutsideRecordings,
  PracticeRecording as PracticeBase,
  type PracticeHost,
  type Recorder,
  RecordingController as ControllerBase,
  type RecordingControllerOptions as BaseOptions,
  type RecordingFactory,
  type RecordingHost,
  type RecordingHooks,
  type RecordingOutcome as BaseOutcome,
  type Recordings as BaseRecordings,
  type RecordingStore,
  recordingsOf as recordingsOfFactory,
  type TakeFolder,
} from '@woodshed/recording';
import type { Track } from '@woodshed/storage';
import type { TauriAudioCore, TauriIpc } from '@woodshed/tauri-audio';
import type { AppController } from './app-controller.ts';

export * from '@woodshed/recording';

/** How a recording ended, or why it did not start; a saved one is a title of the library. */
export type RecordingOutcome = BaseOutcome<Track>;

/** The options of the controller, with the app instead of the host. */
export type RecordingControllerOptions = Omit<BaseOptions<Track>, 'host'> & { readonly app: AppController };

/** The library and the files of `app` as the host of the recordings. */
export function recordingHost(app: AppController): RecordingHost<Track> {
  return {
    microphoneAccess: () => app.files.microphoneAccess(),
    recordingsDir: () => app.files.recordingsDir(),
    get recordingSource() {
      return app.library.recordingSource;
    },
    setRecordingSource: (s) => app.library.setRecordingSource(s),
    addRecording: (path, o) => app.addRecording(path, o),
  };
}

/** The settings of «Armed» on this device and, in the area Practice, the loaded title (#147/AK8). */
export function practiceHost(app: AppController): PracticeHost {
  const library = app.library;
  return {
    get armThresholdDb() {
      return library.armThresholdDb;
    },
    get armSilenceSeconds() {
      return library.armSilenceSeconds;
    },
    get armKeepsOn() {
      return library.armKeepsOn;
    },
    setArmKeepsOn: (keep) => library.setArmKeepsOn(keep),
    setArmSettings: (o) => library.setArmSettings(o),
    takeTitle: () => (app.area === 'practice' && app.player.hasTrack ? app.currentTitle : null),
  };
}

export class RecordingController extends ControllerBase<Track> {
  readonly app: AppController;

  constructor(o: RecordingControllerOptions) {
    const { app, ...rest } = o;
    super({ ...rest, host: recordingHost(app) });
    this.app = app;
  }
}

export class PracticeRecording extends PracticeBase {
  readonly app: AppController;

  constructor(o: { app: AppController; recording: ControllerBase<Track> }) {
    super({ host: practiceHost(o.app), recording: o.recording });
    this.app = o.app;
  }
}

/** The recordings of the views in this app. */
export type Recordings = BaseRecordings<RecordingController, PracticeRecording>;

/** Makes the controller and the switch of this app. */
export function appRecordingFactory(
  app: AppController,
  options: Partial<Omit<RecordingControllerOptions, 'app'>> = {},
): RecordingFactory<RecordingController, PracticeRecording> {
  return {
    controller: (recorder) => new RecordingController({ ...options, app, recorder }),
    practice: (recording) => new PracticeRecording({ app, recording }),
  };
}

/** The controller and the switch for `recorder`: no recording without a source, no «Armed» without a microphone. */
export function recordingsOf(
  app: AppController,
  recorder: Recorder,
  options: Partial<Omit<RecordingControllerOptions, 'app'>> = {},
): Recordings {
  return recordingsOfFactory(appRecordingFactory(app, options), recorder);
}

/** The recordings of the desktop app over the plugin `audio`; none where the core records no source. */
export function createDesktopRecording(o: {
  app: AppController;
  ipc: TauriIpc;
  core: TauriAudioCore;
  store: RecordingStore;
  outside?: OutsideRecordings;
  options?: Partial<Omit<RecordingControllerOptions, 'app'>>;
}): Promise<Recordings> {
  const { app, options, ...rest } = o;
  return createDesktop({ ...rest, make: appRecordingFactory(app, options) });
}

/** #157: the recordings of the web app; none where the browser cannot record (`mic` null). */
export function createWebRecording(o: {
  app: AppController;
  mic: MicRecorder | null;
  folder: TakeFolder;
  hooks: RecordingHooks;
  onPageHidden: (handler: () => void) => void;
  recorder?: BrowserRecorderOptions;
  options?: Partial<Omit<RecordingControllerOptions, 'app'>>;
}): Recordings {
  const { app, options, ...rest } = o;
  return createWeb({ ...rest, make: appRecordingFactory(app, options) });
}
