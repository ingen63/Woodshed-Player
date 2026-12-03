// #144 (#176): the macOS menu bar in the UI language, as app_menu_bar.dart: app menu (About, Services, Hide, Quit),
// Edit, View, Window and Help. The desktop app builds it (src-tauri/src/desktop.rs) from these titles; the keys are those
// of menu-keys.txt. About, Help and Keyboard Shortcuts come back to the page.
import type { Translator } from '@woodshed/i18n';
import { APP_NAME, type MenuCommand, type Platform } from '@woodshed/platform';

/** The titles of the menus and their items in the language of `l`. */
export function menuBarTitles(l: Translator): Record<string, string> {
  return {
    appName: APP_NAME,
    about: l.t('aboutApp'),
    services: l.t('menuServices'),
    hide: l.t('menuHide'),
    hideOthers: l.t('menuHideOthers'),
    showAll: l.t('menuShowAll'),
    quit: l.t('menuQuit'),
    edit: l.t('menuEdit'),
    undo: l.t('menuUndo'),
    redo: l.t('menuRedo'),
    cut: l.t('menuCut'),
    copy: l.t('menuCopy'),
    paste: l.t('menuPaste'),
    delete: l.t('menuDelete'),
    selectAll: l.t('menuSelectAll'),
    speech: l.t('menuSpeech'),
    startSpeaking: l.t('menuStartSpeaking'),
    stopSpeaking: l.t('menuStopSpeaking'),
    view: l.t('menuView'),
    fullScreen: l.t('menuFullScreen'),
    window: l.t('menuWindow'),
    minimize: l.t('menuMinimize'),
    zoom: l.t('menuZoom'),
    bringAllToFront: l.t('menuBringAllToFront'),
    helpMenu: l.t('menuHelp'),
    help: l.t('helpTitle'),
    shortcuts: l.t('helpShortcutsTitle'),
  };
}

/** Shows the menu bar where the platform has one and passes its items to `actions`; returns how to stop that. */
export function connectMenuBar(
  files: Platform,
  l: Translator,
  actions: Readonly<Record<MenuCommand, () => void>>,
): () => void {
  if (!files.hasMenuBar) return () => undefined;
  files.localizeMenuBar(menuBarTitles(l));
  files.onMenuCommand((c) => actions[c]());
  return () => files.onMenuCommand(null);
}
