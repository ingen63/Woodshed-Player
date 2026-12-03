// #175: entry of the app; #176 (M9): with the real platform (boot/boot.ts), in the browser and in Tauri. With ?demo the
// window runs on the fakes of the tests instead (demo/demo-app.ts). Parameters for the tests and screenshots: ?demo=1
// (the fakes), ?demo=studio (the state of the screenshots), ?sw=1 (the demo with the service worker),
// ?lang=en|de|pseudo, ?platform=mac|windows|linux|ios|android, ?theme=light|dark, ?libraryOpen=0 (as on a new device), ?recording=1 (stand-ins for «Record»
// and «Armed»; the screenshots have «Record» on the desktop, as app/tool/screenshots_test.dart).
import { mount } from 'svelte';
import { resolveLocale, translator } from '@woodshed/i18n';
import { tokensCss } from '@woodshed/ui-kit';
import './app.css';
import App from './App.svelte';
import { bootBrowser, bootTauri, inTauri } from './boot/boot.ts';
import { browserIsolationEnv, ensureIsolation } from './boot/isolation.ts';
import { demoApp, studio } from './demo/demo-app.ts';
import { DemoPracticeRecording, DemoRecording } from './demo/demo-recording.ts';
import type { AppContext } from './lib/ui/app-context.ts';
import { KeyboardPresence } from './lib/ui/keyboard.svelte.ts';
import { Overlays } from './lib/ui/overlays.svelte.ts';
import { densityCss, platformKind, tapTargetCss } from './lib/ui/ui-platform.ts';

const params = new URLSearchParams(location.search);
const platform = platformKind(navigator.userAgent, navigator.maxTouchPoints, params.get('platform'));
const lang = params.get('lang');
const l = translator(lang === 'pseudo' ? 'pseudo' : resolveLocale(lang === null ? navigator.languages : [lang]));
const theme = params.get('theme');

const style = document.createElement('style');
style.textContent = [tokensCss(platform), densityCss(platform), tapTargetCss(platform)].join('\n');
document.head.append(style);

/** The demo of the tests: fakes for core, files and recordings, with the test hook of Playwright. */
async function demo(): Promise<AppContext> {
  const d = await demoApp({ libraryOpen: params.get('libraryOpen') !== '0' });
  const isStudio = params.get('demo') === 'studio';
  if (isStudio) await studio(d);
  const allRecording = params.get('recording') === '1';
  const desktop = platform === 'mac' || platform === 'windows' || platform === 'linux';
  const recording = allRecording ? new DemoRecording() : isStudio && desktop ? new DemoRecording(['system']) : null;
  const practiceRecording = allRecording ? new DemoPracticeRecording() : null;
  // the test hook of the demo (Playwright): the controller, the fake core, the stand-ins of the recordings and the texts
  (globalThis as { woodshed?: unknown }).woodshed = { ...d, recording, practiceRecording, l };
  return context(d.controller, 'browser', true, false, recording, practiceRecording);
}

function context(
  c: AppContext['c'],
  hint: AppContext['hint'],
  cacheControls: boolean,
  installHint = false,
  recording: AppContext['recording'] = null,
  practiceRecording: AppContext['practiceRecording'] = null,
  artworkUrl: AppContext['artworkUrl'] = () => null,
): AppContext {
  return {
    c,
    l,
    platform,
    hint,
    keyboard: new KeyboardPresence(platform),
    overlays: new Overlays(),
    cacheControls,
    artworkUrl,
    installHint,
    recording,
    practiceRecording,
  };
}

async function real(): Promise<AppContext> {
  const b = await (inTauri() ? bootTauri() : bootBrowser());
  return context(b.controller, b.hint, b.cacheControls, b.installHint, b.recording, b.practiceRecording, b.artworkUrl);
}

// #41/AK2: the built web app registers its service worker (COOP/COEP) and reloads once; the demo of the tests only
// with ?sw=1 (e2e/isolation.spec.ts), so the other tests keep one page load
const worker = import.meta.env.PROD && !inTauri() && (!params.has('demo') || params.has('sw'));
const reloading = worker && (await ensureIsolation(browserIsolationEnv()));

const target = document.getElementById('app');
if (target && !reloading) {
  const ctx = await (params.has('demo') ? demo() : real());
  mount(App, {
    target,
    props: {
      ctx,
      theme: theme === 'light' || theme === 'dark' ? theme : null,
    },
  });
}
