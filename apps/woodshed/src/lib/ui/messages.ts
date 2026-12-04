// #175: texts the views put together from the messages of @woodshed/i18n, as the helpers of app/lib/ui/messages.dart
// (hints per platform, storage, load errors, library messages, labels of choices).
import { formatBytes, type Translator } from '@woodshed/i18n';
import { WpCode, WpSampleRate } from '@woodshed/audio-web';
import type { StorageInfo } from '@woodshed/platform';
import type { Appearance, LibraryMessage, PlaybackSettings, TrackSortOrder } from '@woodshed/storage';
import type { AppArea } from '../app/app-controller.ts';
import { LoopRamp, type LoadError } from '../domain/index.ts';
import type { HintPlatform } from './ui-platform.ts';

export function openFileHint(l: Translator, p: HintPlatform): string {
  return p === 'browser'
    ? l.t('openFileHintBrowser')
    : p === 'desktop'
      ? l.t('openFileHintDrop')
      : l.t('openFileHintFiles');
}

export function emptyLibraryHint(l: Translator, p: HintPlatform): string {
  return p === 'browser'
    ? l.t('emptyLibraryHintBrowser')
    : p === 'desktop'
      ? l.t('emptyLibraryHintDrop')
      : l.t('emptyLibraryHint');
}

/** «12.3 MB used · 1.2 GB free · persistent» (the parts the platform knows). */
export function storageLabel(l: Translator, s: StorageInfo): string {
  const size = (b: number) => formatBytes(b, l.locale);
  const parts = [l.t('storageUsed', { size: size(s.used) })];
  if (s.quota !== undefined) parts.push(l.t('storageFree', { size: size(Math.max(0, s.quota - s.used)) }));
  if (s.persisted !== undefined) parts.push(s.persisted ? l.t('storagePersisted') : l.t('storageNotPersisted'));
  return parts.join(' · ');
}

export function loadErrorMessage(l: Translator, e: LoadError): string {
  switch (e.code) {
    case WpCode.fileNotFound:
      return l.t('loadNotFound', { file: e.file });
    case WpCode.unsupportedFormat:
      return l.t('loadUnsupported', { file: e.file });
    case WpCode.fileUnreadable:
      return l.t('loadUnreadable', { file: e.file });
    case WpCode.deviceUnavailable:
      return l.t('loadNoDevice');
    case WpCode.outOfMemory:
      return l.t('loadOutOfMemory', { file: e.file });
    case WpCode.cancelled:
      return l.t('loadCancelled');
    case WpCode.busy:
      return l.t('loadBusy');
    case WpCode.unsupportedSampleRate:
      return l.t('loadUnsupportedSampleRate', { min: WpSampleRate.min / 1000, max: WpSampleRate.max / 1000 });
    case WpCode.invalidArgument:
      return l.t('loadInvalid');
    default:
      return l.t('loadUnknown', { code: e.code });
  }
}

export function libraryMessageText(l: Translator, m: LibraryMessage): string {
  switch (m.kind) {
    case 'corrupt':
      return l.t('libraryCorrupt', { backup: m.backupName });
    case 'saveFailed':
      return l.t('librarySaveFailed', { detail: m.detail });
    case 'tooNew':
      return l.t('libraryTooNew');
    case 'importFailed':
      return l.t('importFailed', { files: m.files.join('\n') });
    case 'trackNotOnDevice':
      return l.t('trackNotOnDevice', { title: m.title });
    case 'trackNeedsSignIn':
      return l.t('trackNeedsSignIn', { title: m.title });
    case 'cloudTooNew':
      return l.t('cloudStateTooNew');
    case 'trimFailed': {
      const title = { title: m.title };
      switch (m.problem) {
        case 'format':
          return l.t('trimFailedFormat', title);
        case 'multipleTracks':
          return l.t('trimFailedMultipleTracks', title);
        case 'fragmented':
          return l.t('trimFailedFragmented', title);
        case 'tooShort':
          return l.t('trimFailedTooShort', title);
        case 'notOnDevice':
          return l.t('trimFailedNotOnDevice', title);
        case 'noSpace':
          return l.t('trimFailedNoSpace', title);
        case 'memory':
          return l.t('trimFailedMemory', title);
        case 'readOnly':
          return l.t('trimFailedReadOnly', title);
        default:
          return l.t('trimFailedOther', title);
      }
    }
  }
}

export function sortOrderLabel(l: Translator, o: TrackSortOrder): string {
  return o === 'alphabetical' ? l.t('sortAlphabetical') : o === 'dateAdded' ? l.t('sortDateAdded') : l.t('sortCustom');
}

export function appearanceLabel(l: Translator, a: Appearance): string {
  return a === 'system' ? l.t('appearanceSystem') : a === 'light' ? l.t('appearanceLight') : l.t('appearanceDark');
}

export function areaLabel(l: Translator, a: AppArea): string {
  return a === 'player' ? l.t('areaPlayer') : a === 'practice' ? l.t('areaPractice') : l.t('areaMetronome');
}

/** Name of the metronome's clicks per beat (subdivisionLabel of messages.dart); empty for an unknown one. */
export function subdivisionLabel(l: Translator, subdivision: number): string {
  switch (subdivision) {
    case 1:
      return l.t('subdivisionQuarter');
    case 2:
      return l.t('subdivisionEighth');
    case 3:
      return l.t('subdivisionTriplet');
    case 4:
      return l.t('subdivisionSixteenth');
    default:
      return '';
  }
}

/** «75% · 7 of 10», at the target «100% · target reached · 3 passes». */
export function rampStatus(l: Translator, s: PlaybackSettings, passes: number): string {
  return LoopRamp.atTarget(s)
    ? l.t('rampStatusTarget', { percent: s.speedPercent, passes })
    : l.t('rampStatus', { percent: s.speedPercent, passes, total: s.rampPasses });
}

/** The pattern of a time field; `mm:ss` is the same in every language (CLAUDE.md). */
export const timePattern = 'mm:ss';

/** Mark in a message where a value is set in bold («pass ⟨7⟩ of 10»). */
export const boldMark = '\u{E000}';

/** `text` split at `boldMark`: before, the bold value, after; without the mark the whole text and no value. */
export function withBold(text: string, value: string): [string, string | null, string] {
  const i = text.indexOf(boldMark);
  if (i < 0) return [text, null, ''];
  return [text.substring(0, i), value, text.substring(i + boldMark.length)];
}

/** #107/AK7: names shown in the question about held tracks and folders (heldNamesShown of library_view.dart). */
export const heldNamesShown = 10;

/** #107/AK7: the held names as a list, the first `heldNamesShown` by name, the rest counted. */
export function heldNamesText(l: Translator, names: readonly string[]): string {
  const more = names.length - heldNamesShown;
  return [
    ...names.slice(0, heldNamesShown).map((n) => `• ${n}`),
    ...(more > 0 ? [l.t('heldMore', { count: more })] : []),
  ].join('\n');
}
