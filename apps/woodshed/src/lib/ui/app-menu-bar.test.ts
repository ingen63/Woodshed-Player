// #144/AK1 (#176): the titles of the macOS menu bar and the items of the app in it.
import { translator } from '@woodshed/i18n';
import type { MenuCommand } from '@woodshed/platform';
import { describe, expect, it } from 'vitest';
import { FakeFiles } from '../app/testing/test-app.ts';
import { connectMenuBar, menuBarTitles } from './app-menu-bar.ts';
import menuKeys from './menu-keys.txt?raw';

const keys = menuKeys
  .split('\n')
  .filter((k) => k !== '' && !k.startsWith('#'))
  .sort();

describe('#144/AK1 the menu bar in the UI language', () => {
  it('a title for every key of the menu bar (src-tauri/src/desktop.rs checks the same list)', () => {
    expect(Object.keys(menuBarTitles(translator('en'))).sort()).toEqual(keys);
  });

  it('English and German', () => {
    const en = menuBarTitles(translator('en'));
    const de = menuBarTitles(translator('de'));
    expect(en['appName']).toBe('Woodshed Player');
    expect(de['appName']).toBe('Woodshed Player');
    for (const [key, text] of Object.entries(en)) {
      expect(text, key).not.toBe('');
      expect(text, key).not.toBe(key);
    }
    expect(en['quit']).toBe(translator('en').t('menuQuit'));
    expect(de['quit']).toBe(translator('de').t('menuQuit'));
    expect(de['quit']).not.toBe(en['quit']);
    expect(en['helpMenu']).toBe(translator('en').t('menuHelp'));
    expect(en['help']).toBe(translator('en').t('helpTitle'));
    expect(en['shortcuts']).toBe(translator('en').t('helpShortcutsTitle'));
    expect(en['about']).toBe(translator('en').t('aboutApp'));
  });

  it('the menu bar gets the titles; its items reach the actions; the returned function stops them', () => {
    const files = new FakeFiles();
    files.hasMenuBar = true;
    const l = translator('de');
    const got: MenuCommand[] = [];
    const stop = connectMenuBar(files, l, {
      about: () => got.push('about'),
      help: () => got.push('help'),
      shortcuts: () => got.push('shortcuts'),
    });
    expect(files.menuTitles).toEqual(menuBarTitles(l));
    files.menuCommand?.('help');
    files.menuCommand?.('about');
    files.menuCommand?.('shortcuts');
    expect(got).toEqual(['help', 'about', 'shortcuts']);
    stop();
    expect(files.menuCommand).toBeNull();
  });

  it('without a menu bar nothing is sent or heard', () => {
    const files = new FakeFiles();
    const stop = connectMenuBar(files, translator('en'), {
      about: () => undefined,
      help: () => undefined,
      shortcuts: () => undefined,
    });
    expect(files.menuTitles).toBeNull();
    expect(files.menuCommand).toBeNull();
    stop();
    expect(files.menuCommand).toBeNull();
  });
});
