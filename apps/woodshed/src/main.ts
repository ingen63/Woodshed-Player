// #175: entry of the app. Until M9 wires the platforms (audio, files, sync), the window runs on the fakes of the
// tests (demo/demo-app.ts). Parameters for the tests and screenshots: ?demo=studio (the state of the screenshots),
// ?lang=en|de|pseudo, ?platform=mac|windows|linux|ios|android, ?theme=light|dark, ?libraryOpen=0 (as on a new device), ?recording=1 (stand-ins for «Record»
// and «Armed»; the screenshots have «Record» on the desktop, as app/tool/screenshots_test.dart).
import { mount } from 'svelte';
import { resolveLocale, translator } from '@woodshed/i18n';
import { tokensCss } from '@woodshed/ui-kit';
import './app.css';
import App from './App.svelte';
import { demoApp, studio } from './demo/demo-app.ts';
import { DemoPracticeRecording, DemoRecording } from './demo/demo-recording.ts';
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

const d = await demoApp({ libraryOpen: params.get('libraryOpen') !== '0' });
const isStudio = params.get('demo') === 'studio';
if (isStudio) await studio(d);
const allRecording = params.get('recording') === '1';
const desktop = platform === 'mac' || platform === 'windows' || platform === 'linux';
const recording = allRecording ? new DemoRecording() : isStudio && desktop ? new DemoRecording(['system']) : null;
const practiceRecording = allRecording ? new DemoPracticeRecording() : null;
// the test hook of the demo (Playwright): the controller, the fake core, the stand-ins of the recordings and the texts
(globalThis as { woodshed?: unknown }).woodshed = { ...d, recording, practiceRecording, l };

const target = document.getElementById('app');
if (target) {
  mount(App, {
    target,
    props: {
      ctx: {
        c: d.controller,
        l,
        platform,
        hint: 'browser',
        keyboard: new KeyboardPresence(platform),
        overlays: new Overlays(),
        cacheControls: true,
        artworkUrl: () => null,
        installHint: false,
        recording,
        practiceRecording,
      },
      theme: theme === 'light' || theme === 'dark' ? theme : null,
    },
  });
}
