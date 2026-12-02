// #43/AK4: numbers in the notation of the language, as the helpers of app/lib/ui/messages.dart (`mm:ss` stays
// language-neutral and lives with the player logic).

/** Bytes with one decimal from KB on, in the notation of `locale`: «512 B», «1,2 GB» (de), «1.2 GB» (en). */
export function formatBytes(bytes: number, locale: string): string {
  const units = ['KB', 'MB', 'GB', 'TB'];
  if (bytes < 1000) return `${bytes} B`;
  let v = bytes / 1000;
  let i = 0;
  while (v >= 999.95 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  const n = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false });
  return `${n.format(v)} ${units[i] as string}`;
}

/** Speed preset with one or two decimals in the notation of `locale`: «0,75», «1,0» (de), «0.75» (en). */
export function formatPreset(v: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
    useGrouping: false,
  }).format(v);
}
