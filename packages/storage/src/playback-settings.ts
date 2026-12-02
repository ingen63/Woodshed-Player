// Playback settings per file, as app/lib/library/playback_settings.dart (and `PlaybackSettings` of the Swift app):
// the same JSON keys, so that library.json stays exchangeable.
import { type Json, isJsonObject } from './stamps.ts';
import { asBoolOrNull, asNumOrNull, clamp, dartDoubleString as dbl, dartRound } from './dart.ts';

export interface PlaybackSettingsFields {
  speedEnabled: boolean;
  /** 0.1–2.0, the pitch stays. */
  speed: number;
  loopEnabled: boolean;
  loopStart: number;
  /** `loopEnd == 0` means «not set yet». */
  loopEnd: number;
  /** Ramp after loop passes (#29): from `rampStart` % in steps of `rampStep` % up to `rampTarget` %, one step
   *  after `rampPasses` passes each. */
  rampEnabled: boolean;
  rampStart: number;
  rampTarget: number;
  rampStep: number;
  rampPasses: number;
}

/** Changes of `copyWith`; null or missing keeps the value. */
export type PlaybackSettingsChanges = { [K in keyof PlaybackSettingsFields]?: PlaybackSettingsFields[K] | null };

/** Tempo and loop of a track. */
export class PlaybackSettings implements PlaybackSettingsFields {
  static readonly minSpeed = 0.1;
  static readonly maxSpeed = 2.0;
  static readonly speedStep = 0.05;

  /** Ramp after loop passes (#29): steps in whole percent. */
  static readonly minRampPercent = 10;
  static readonly maxRampPercent = 200;
  static readonly rampSteps: readonly number[] = [1, 2, 5, 10, 20];
  static readonly maxRampPasses = 100;

  readonly speedEnabled: boolean;
  readonly speed: number;
  readonly loopEnabled: boolean;
  readonly loopStart: number;
  readonly loopEnd: number;
  readonly rampEnabled: boolean;
  readonly rampStart: number;
  readonly rampTarget: number;
  readonly rampStep: number;
  readonly rampPasses: number;

  constructor(o: Partial<PlaybackSettingsFields> = {}) {
    this.speedEnabled = o.speedEnabled ?? false;
    this.speed = o.speed ?? 1.0;
    this.loopEnabled = o.loopEnabled ?? false;
    this.loopStart = o.loopStart ?? 0;
    this.loopEnd = o.loopEnd ?? 0;
    this.rampEnabled = o.rampEnabled ?? false;
    this.rampStart = o.rampStart ?? 60;
    this.rampTarget = o.rampTarget ?? 100;
    this.rampStep = o.rampStep ?? 5;
    this.rampPasses = o.rampPasses ?? 10;
  }

  static readonly defaults = new PlaybackSettings();

  get effectiveRate(): number {
    return this.speedEnabled ? this.speed : 1.0;
  }

  /** The current speed in whole percent. */
  get speedPercent(): number {
    return dartRound(this.speed * 100);
  }

  static clampRampPercent(p: number): number {
    return clamp(p, PlaybackSettings.minRampPercent, PlaybackSettings.maxRampPercent);
  }

  copyWith(c: PlaybackSettingsChanges): PlaybackSettings {
    const step = c.rampStep;
    return new PlaybackSettings({
      speedEnabled: c.speedEnabled ?? this.speedEnabled,
      speed: c.speed ?? this.speed,
      loopEnabled: c.loopEnabled ?? this.loopEnabled,
      loopStart: c.loopStart ?? this.loopStart,
      loopEnd: c.loopEnd ?? this.loopEnd,
      rampEnabled: c.rampEnabled ?? this.rampEnabled,
      rampStart: PlaybackSettings.clampRampPercent(c.rampStart ?? this.rampStart),
      rampTarget: PlaybackSettings.clampRampPercent(c.rampTarget ?? this.rampTarget),
      // null and undefined are no step either
      rampStep: PlaybackSettings.rampSteps.includes(step as number) ? (step as number) : this.rampStep,
      rampPasses: clamp(c.rampPasses ?? this.rampPasses, 1, PlaybackSettings.maxRampPasses),
    });
  }

  /** Reads incomplete entries as well (missing keys = default). */
  static fromJson(json: { readonly [key: string]: Json }): PlaybackSettings {
    const i = (k: string) => {
      const v = json[k];
      return typeof v === 'number' ? dartRound(v) : null;
    };
    const rampEnabled = json['rampEnabled'];
    return new PlaybackSettings({
      speedEnabled: asBoolOrNull(json['speedEnabled']) ?? false,
      speed: asNumOrNull(json['speed']) ?? 1.0,
      loopEnabled: asBoolOrNull(json['loopEnabled']) ?? false,
      loopStart: asNumOrNull(json['loopStart']) ?? 0,
      loopEnd: asNumOrNull(json['loopEnd']) ?? 0,
    }).copyWith({
      rampEnabled: typeof rampEnabled === 'boolean' ? rampEnabled : null,
      rampStart: i('rampStart'),
      rampTarget: i('rampTarget'),
      rampStep: i('rampStep'),
      rampPasses: i('rampPasses'),
    });
  }

  /** The keys of the ramp (#29) are only in the file if they differ from the default; otherwise library.json stays as
   *  it was. */
  toJson(): { [key: string]: Json } {
    const d = PlaybackSettings.defaults;
    return {
      loopEnabled: this.loopEnabled,
      loopEnd: this.loopEnd,
      loopStart: this.loopStart,
      ...(this.rampEnabled === d.rampEnabled ? {} : { rampEnabled: this.rampEnabled }),
      ...(this.rampPasses === d.rampPasses ? {} : { rampPasses: this.rampPasses }),
      ...(this.rampStart === d.rampStart ? {} : { rampStart: this.rampStart }),
      ...(this.rampStep === d.rampStep ? {} : { rampStep: this.rampStep }),
      ...(this.rampTarget === d.rampTarget ? {} : { rampTarget: this.rampTarget }),
      speed: this.speed,
      speedEnabled: this.speedEnabled,
    };
  }

  equals(o: unknown): boolean {
    return (
      o instanceof PlaybackSettings &&
      o.speedEnabled === this.speedEnabled &&
      o.speed === this.speed &&
      o.loopEnabled === this.loopEnabled &&
      o.loopStart === this.loopStart &&
      o.loopEnd === this.loopEnd &&
      o.rampEnabled === this.rampEnabled &&
      o.rampStart === this.rampStart &&
      o.rampTarget === this.rampTarget &&
      o.rampStep === this.rampStep &&
      o.rampPasses === this.rampPasses
    );
  }

  toString(): string {
    return (
      `PlaybackSettings(speed: ${this.speedEnabled}/${dbl(this.speed)}, loop: ${this.loopEnabled}/${dbl(this.loopStart)}–` +
      `${dbl(this.loopEnd)}, ramp: ${this.rampEnabled}/${this.rampStart}–${this.rampTarget} +${this.rampStep}/` +
      `${this.rampPasses})`
    );
  }
}

/** `j['settings'] is Map ? PlaybackSettings.fromJson(…) : const PlaybackSettings()`. */
export function playbackSettingsOf(j: Json | undefined): PlaybackSettings {
  return isJsonObject(j) ? PlaybackSettings.fromJson(j) : PlaybackSettings.defaults;
}
