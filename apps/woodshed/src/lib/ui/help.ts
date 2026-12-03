// #148 (#175): the sections of the help (help_page.dart), offline and in the UI language; which of them this platform
// shows, asked the same way as the features themselves (#148/AK13).
import type { Translator } from '@woodshed/i18n';
import type { MicSystem } from './recording-texts.ts';

/** The sections of the help, in this order. */
export const helpSections = [
  'areas',
  'player',
  'library',
  'practice',
  'metronome',
  'sync',
  'appearance',
  'recording',
  'export',
  'commandLine',
  'web',
  'shortcuts',
] as const;
export type HelpSection = (typeof helpSections)[number];

/** What this platform has. */
export interface HelpTopics {
  /** Recording and the switch «Armed» (the recording button is shown). */
  readonly recording?: boolean;
  /** Export as MP3 (the Mac). */
  readonly export?: boolean;
  /** The command line (the Mac, Windows and Linux). */
  readonly commandLine?: boolean;
  /** Install, offline start and the audio cache: only in the browser. */
  readonly web?: boolean;
  /** A keyboard is there (the same rule as the shortcut badges). */
  readonly keyboard?: boolean;
}

/** The sections shown with `t`. */
export function helpSectionsOf(t: HelpTopics): HelpSection[] {
  const shown: Partial<Record<HelpSection, boolean>> = {
    recording: t.recording ?? false,
    export: t.export ?? false,
    commandLine: t.commandLine ?? false,
    web: t.web ?? false,
    shortcuts: t.keyboard ?? false,
  };
  return helpSections.filter((s) => shown[s] ?? true);
}

const titles = {
  areas: 'helpAreasTitle',
  player: 'helpPlayerTitle',
  library: 'helpLibraryTitle',
  practice: 'helpPracticeTitle',
  metronome: 'helpMetronomeTitle',
  sync: 'helpSyncTitle',
  appearance: 'helpAppearanceTitle',
  recording: 'helpRecordingTitle',
  export: 'helpExportTitle',
  commandLine: 'helpCommandLineTitle',
  web: 'helpWebTitle',
  shortcuts: 'helpShortcutsTitle',
} as const satisfies Record<HelpSection, string>;

export function helpSectionTitle(l: Translator, s: HelpSection): string {
  return l.t(titles[s]);
}

/** Text of `s`; paragraphs are separated by an empty line. `mic`: the system the recording and the command line
 *  sections speak of. */
export function helpSectionBody(l: Translator, s: HelpSection, mic: MicSystem): string {
  switch (s) {
    case 'areas':
      return l.t('helpAreasBody');
    case 'player':
      return l.t('helpPlayerBody');
    case 'library':
      return l.t('helpLibraryBody');
    case 'practice':
      return l.t('helpPracticeBody');
    case 'metronome':
      return l.t('helpMetronomeBody');
    case 'sync':
      return l.t('helpSyncBody');
    case 'appearance':
      return l.t('helpAppearanceBody');
    // #157/AK10: in the browser the microphone only; #162: on Windows and Linux the microphone only
    case 'recording':
      return mic === 'browser'
        ? l.t('helpRecordingBodyBrowser')
        : mic === 'mac'
          ? l.t('helpRecordingBody')
          : l.t('helpRecordingBodyDesktop');
    case 'export':
      return l.t('helpExportBody');
    // #166: on Windows and Linux only `play`, with the program of the app itself
    case 'commandLine':
      return mic === 'windows'
        ? l.t('helpCommandLineBodyWindows')
        : mic === 'linux'
          ? l.t('helpCommandLineBodyLinux')
          : l.t('helpCommandLineBody');
    case 'web':
      return l.t('helpWebBody');
    case 'shortcuts':
      return l.t('helpShortcutsBody');
  }
}
