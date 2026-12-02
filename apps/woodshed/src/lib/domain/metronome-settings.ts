// Settings of the metronome (#3), ported from app/lib/metronome/metronome_settings.dart (#173, M6); stored as JSON.
// Not stored are the tempo (120 BPM after a restart) and «running» (stopped after a restart).
import { clamp, dartRound } from '@woodshed/storage';

export interface MetronomeSettingsFields {
  bpm: number;
  /** Beats per bar; 6 = 6/8. */
  meter: number;
  /** Clicks per beat 1–4. */
  subdivision: number;
  /** 0–1. */
  volume: number;
  rampEnabled: boolean;
  rampStart: number;
  rampTarget: number;
  rampStep: number;
  rampEveryBars: number;
  /** Ramp by time instead of by bars (#23), over `rampMinutes` (1–60). */
  rampByTime: boolean;
  rampMinutes: number;
}

/** Changes of `copyWith`; null or missing keeps the value. */
export type MetronomeSettingsChanges = { [K in keyof MetronomeSettingsFields]?: MetronomeSettingsFields[K] | null };

/** The stored fields, in the order of the file. */
const storedKeys = [
  'meter',
  'subdivision',
  'volume',
  'rampEnabled',
  'rampStart',
  'rampTarget',
  'rampStep',
  'rampEveryBars',
  'rampByTime',
  'rampMinutes',
] as const;

export type MetronomeSettingsJson = { [K in (typeof storedKeys)[number]]: MetronomeSettingsFields[K] };

export class MetronomeSettings implements MetronomeSettingsFields {
  static readonly minBpm = 20;
  static readonly maxBpm = 300;
  static readonly meters: readonly number[] = [4, 3, 2, 6];
  static readonly rampSteps: readonly number[] = [1, 2, 5, 10, 20];

  readonly bpm: number;
  readonly meter: number;
  readonly subdivision: number;
  readonly volume: number;
  readonly rampEnabled: boolean;
  readonly rampStart: number;
  readonly rampTarget: number;
  readonly rampStep: number;
  readonly rampEveryBars: number;
  readonly rampByTime: boolean;
  readonly rampMinutes: number;

  constructor(o: Partial<MetronomeSettingsFields> = {}) {
    this.bpm = o.bpm ?? 120;
    this.meter = o.meter ?? 4;
    this.subdivision = o.subdivision ?? 1;
    this.volume = o.volume ?? 0.7;
    this.rampEnabled = o.rampEnabled ?? false;
    this.rampStart = o.rampStart ?? 100;
    this.rampTarget = o.rampTarget ?? 150;
    this.rampStep = o.rampStep ?? 5;
    this.rampEveryBars = o.rampEveryBars ?? 4;
    this.rampByTime = o.rampByTime ?? false;
    this.rampMinutes = o.rampMinutes ?? 4;
  }

  static clampBpm(bpm: number): number {
    return clamp(bpm, MetronomeSettings.minBpm, MetronomeSettings.maxBpm);
  }

  static meterLabel(meter: number): string {
    return meter === 6 ? '6/8' : `${meter}/4`;
  }

  copyWith(c: MetronomeSettingsChanges): MetronomeSettings {
    return new MetronomeSettings({
      bpm: MetronomeSettings.clampBpm(c.bpm ?? this.bpm),
      // null and undefined are not in the lists
      meter: MetronomeSettings.meters.includes(c.meter as number) ? (c.meter as number) : this.meter,
      subdivision: clamp(c.subdivision ?? this.subdivision, 1, 4),
      volume: clamp(c.volume ?? this.volume, 0, 1),
      rampEnabled: c.rampEnabled ?? this.rampEnabled,
      rampStart: MetronomeSettings.clampBpm(c.rampStart ?? this.rampStart),
      rampTarget: MetronomeSettings.clampBpm(c.rampTarget ?? this.rampTarget),
      rampStep: MetronomeSettings.rampSteps.includes(c.rampStep as number) ? (c.rampStep as number) : this.rampStep,
      rampEveryBars: clamp(c.rampEveryBars ?? this.rampEveryBars, 1, 20),
      rampByTime: c.rampByTime ?? this.rampByTime,
      rampMinutes: clamp(c.rampMinutes ?? this.rampMinutes, 1, 60),
    });
  }

  toJson(): MetronomeSettingsJson {
    return {
      meter: this.meter,
      subdivision: this.subdivision,
      volume: this.volume,
      rampEnabled: this.rampEnabled,
      rampStart: this.rampStart,
      rampTarget: this.rampTarget,
      rampStep: this.rampStep,
      rampEveryBars: this.rampEveryBars,
      rampByTime: this.rampByTime,
      rampMinutes: this.rampMinutes,
    };
  }

  /** Reads stored values; missing or invalid fields get the default or are clamped. */
  static fromJson(json: unknown): MetronomeSettings {
    const d = new MetronomeSettings();
    if (typeof json !== 'object' || json === null || Array.isArray(json)) return d;
    const j = json as { readonly [key: string]: unknown };
    const i = (k: string): number | null => {
      const v = j[k];
      return typeof v === 'number' ? dartRound(v) : null;
    };
    const b = (k: string): boolean | null => {
      const v = j[k];
      return typeof v === 'boolean' ? v : null;
    };
    const volume = j['volume'];
    return d.copyWith({
      meter: i('meter'),
      subdivision: i('subdivision'),
      volume: typeof volume === 'number' ? volume : null,
      rampEnabled: b('rampEnabled'),
      rampStart: i('rampStart'),
      rampTarget: i('rampTarget'),
      rampStep: i('rampStep'),
      rampEveryBars: i('rampEveryBars'),
      rampByTime: b('rampByTime'),
      rampMinutes: i('rampMinutes'),
    });
  }

  equals(other: unknown): boolean {
    if (!(other instanceof MetronomeSettings) || other.bpm !== this.bpm) return false;
    const a = other.toJson();
    const b = this.toJson();
    return storedKeys.every((k) => a[k] === b[k]);
  }
}
