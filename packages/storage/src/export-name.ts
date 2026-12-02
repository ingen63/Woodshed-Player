// #141/AK5–AK7: file names of the export, as app/lib/library/export_name.dart. Pure functions, without the file system.
import { dartTrim } from './dart.ts';

/** #141/AK5, AK6: «Title - Artist - Year»; a missing artist or year drops out with its « - ». Characters a file name
 *  may not hold (`/`, `:`, `\`, control characters) become `-`; spaces around the parts and the name go. */
export function exportBaseName(title: string, artist: string | null, year: number | null): string {
  const clean = (s: string) => dartTrim(s.replace(/[/:\\\x00-\x1f\x7f]/g, '-'));
  const parts = [clean(title), clean(artist ?? ''), ...(year === null ? [] : [String(year).padStart(4, '0')])];
  return parts.filter((p) => p !== '').join(' - ');
}

/** #141/AK7: «base.ext», or «base (2).ext», «base (3).ext» … while `taken` says the name is used. */
export function uniqueExportName(base: string, taken: (name: string) => boolean, ext = 'mp3'): string {
  let name = `${base}.${ext}`;
  for (let n = 2; taken(name); n++) name = `${base} (${n}).${ext}`;
  return name;
}
