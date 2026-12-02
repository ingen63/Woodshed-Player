// #175: entry of the app. Until M9 wires the platforms (audio, files, sync), the window runs on the fakes of the
// tests (demo/demo-app.ts). Parameters for the tests and screenshots: ?demo=studio (the state of the screenshots),
// ?lang=en|de|pseudo, ?platform=mac|windows|linux|ios|android, ?theme=light|dark.
import { mount } from 'svelte';
import { resolveLocale, translator } from '@woodshed/i18n';
import { tokensCss } from '@woodshed/ui-kit';
import './app.css';
import App from './App.svelte';
import { demoApp, studio } from './demo/demo-app.ts';
import { KeyboardPresence } from './lib/ui/keyboard.svelte.ts';
import { Overlays } from './lib/ui/overlays.svelte.ts';
import { platformKind } from './lib/ui/ui-platform.ts';

const params = new URLSearchParams(location.search);
const platform = platformKind(navigator.userAgent, navigator.maxTouchPoints, params.get('platform'));
const lang = params.get('lang');
const l = translator(lang === 'pseudo' ? 'pseudo' : resolveLocale(lang === null ? navigator.languages : [lang]));
const theme = params.get('theme');

const style = document.createElement('style');
style.textContent = tokensCss(platform);
document.head.append(style);

const d = await demoApp();
if (params.get('demo') === 'studio') await studio(d);
// the test hook of the demo (Playwright): the controller and the fake core
(globalThis as { woodshed?: unknown }).woodshed = d;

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
      },
      theme: theme === 'light' || theme === 'dark' ? theme : null,
    },
  });
}
