// #149/AK5, #152/AK4, #130/AK3, #144/AK2 (#176): what the window shows before the app has loaded the saved appearance,
// as the group «#149/AK5 no light state at the start» of app/test/appearance_test.dart: the dark background of the
// app (page, manifest, Tauri window) and a dark title bar; and the fixed values of the window and the bundle that the
// Flutter app keeps in MainFlutterWindow.swift and Info.plist.
import { dark } from '@woodshed/ui-kit';
import { describe, expect, it } from 'vitest';
import index from '../../index.html?raw';
import manifest from '../../public/manifest.json?raw';
import infoPlist from '../../src-tauri/Info.plist?raw';
import conf from '../../src-tauri/tauri.conf.json?raw';
import flutterInfoPlist from '../../../../app/macos/Runner/Info.plist?raw';
import mainFlutterWindow from '../../../../app/macos/Runner/MainFlutterWindow.swift?raw';
import arbEn from '../../../../packages/i18n/l10n/app_en.arb?raw';

const hex = dark.bg.toUpperCase();
const window = (JSON.parse(conf) as { app: { windows: Record<string, unknown>[] } }).app.windows[0] ?? {};

describe('#149/AK5 #152/AK4 no light state at the start', () => {
  it('the dark background of the app', () => {
    expect(hex).toBe('#121214');
  });

  it('web: page background and manifest', () => {
    expect(index).toContain(`background-color: ${hex};`);
    expect(index).toContain(`<meta name="theme-color" content="${hex}" />`);
    const m = JSON.parse(manifest) as Record<string, unknown>;
    expect(m['background_color']).toBe(hex);
    expect(m['theme_color']).toBe(hex);
  });

  it('Tauri: the window is dark with a dark title bar until the saved choice is loaded', () => {
    expect(window['backgroundColor']).toBe(hex);
    expect(window['theme']).toBe('Dark');
  });
});

describe('#130/AK3 the window of the desktop app', () => {
  it('has the minimum size of the Flutter app', () => {
    expect(mainFlutterWindow).toContain('NSSize(width: 1010, height: 650)');
    expect([window['minWidth'], window['minHeight']]).toEqual([1010, 650]);
  });
});

describe('#144/AK2 macOS names the languages of the UI', () => {
  const languages = (plist: string): string[] =>
    [
      ...(/<key>CFBundleLocalizations<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(plist)?.[1] ?? '').matchAll(
        /<string>(\w+)<\/string>/g,
      ),
    ].map((m) => m[1] as string);

  it('the languages of the Flutter app, English first', () => {
    expect(languages(infoPlist)).toEqual(['en', 'de']);
    expect(languages(infoPlist)).toEqual(languages(flutterInfoPlist));
    expect(arbEn).toContain('"@@locale": "en"');
  });
});
