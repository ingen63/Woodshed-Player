// #175: what every view of the app needs, handed down as a Svelte context (as the InheritedWidgets of Flutter).
import { getContext, setContext } from 'svelte';
import type { Translator } from '@woodshed/i18n';
import type { PlatformKind } from '@woodshed/ui-kit';
import type { AppController } from '../app/app-controller.ts';
import type { PracticeRecordingPort, RecordingPort } from '../app/recording-port.ts';
import type { KeyboardPresence } from './keyboard.svelte.ts';
import type { Overlays } from './overlays.svelte.ts';
import type { HintPlatform } from './ui-platform.ts';

export interface AppContext {
  readonly c: AppController;
  readonly l: Translator;
  readonly platform: PlatformKind;
  readonly hint: HintPlatform;
  readonly keyboard: KeyboardPresence;
  readonly overlays: Overlays;
  /** #39/AK3: the device is a cache of the cloud (browser): the storage line opens the cache limit. */
  readonly cacheControls: boolean;
  /** Address of a cover the library keeps at `path` (null: none or not shown on this platform). */
  readonly artworkUrl: (path: string | null) => string | null;
  /** #39/AK6: the hint to install the web app on iPhone and iPad. */
  readonly installHint: boolean;
  /** #4: the recording button; null where nothing is recorded (until M9 everywhere but the demo). */
  readonly recording: RecordingPort | null;
  /** #147: the switch «Armed»; null where there is none. */
  readonly practiceRecording: PracticeRecordingPort | null;
}

// Stryker disable all: setContext and getContext work only while a component is created; every view reads the
// context, which the Playwright tests check (make test-e2e)
const key = Symbol('woodshed');

export function setApp(ctx: AppContext): void {
  setContext(key, ctx);
}

export function app(): AppContext {
  return getContext<AppContext>(key);
}
