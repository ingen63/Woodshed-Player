// State and control of the metronome (#3), ported from app/lib/metronome/metronome_controller.dart (#173, M6). The
// audio core is the source of the running tempo (the automatic ramp changes it); `sync` fetches it. The settings file
// of the app (FileSettingsStore) comes with the platform layer.
import type { MetronomeBackend } from '@woodshed/audio-web';
import { ChangeNotifier } from '@woodshed/storage';
import { MetronomeSettings } from './metronome-settings.ts';
import { TapTempo } from './tap-tempo.ts';

/** Stores the settings. */
export interface SettingsStore {
  load(): Promise<unknown>;
  save(json: object): Promise<void>;
}

export class MetronomeController extends ChangeNotifier {
  readonly #backend: MetronomeBackend;
  readonly #store: SettingsStore | null;
  readonly #tap: TapTempo;

  /** E.g. keeping the screen awake while the metronome runs (iPhone/iPad). */
  readonly onRunningChanged: ((running: boolean) => void) | null;

  /** Called before each start (e.g. pausing the track, see PracticeSession). */
  beforeStart: (() => void) | null = null;

  #settings = new MetronomeSettings();

  constructor(
    backend: MetronomeBackend,
    o: { store?: SettingsStore; tapTempo?: TapTempo; onRunningChanged?: (running: boolean) => void } = {},
  ) {
    super();
    this.#backend = backend;
    this.#store = o.store ?? null;
    this.#tap = o.tapTempo ?? new TapTempo();
    this.onRunningChanged = o.onRunningChanged ?? null;
  }

  get settings(): MetronomeSettings {
    return this.#settings;
  }

  get running(): boolean {
    return this.#backend.running;
  }

  /** Loads the stored settings and gives them to the core. The metronome stays stopped. */
  async restore(): Promise<void> {
    this.#settings = MetronomeSettings.fromJson(await this.#store?.load());
    this.#applyAll();
    this.notifyListeners();
  }

  #applyAll(): void {
    const s = this.#settings;
    this.#backend.setMeter(s.meter);
    this.#backend.setSubdivision(s.subdivision);
    this.#backend.setVolume(s.volume);
    this.#applyRamp(s);
    this.#backend.bpm = s.rampEnabled ? s.rampStart : s.bpm;
    this.#settings = s.copyWith({ bpm: this.#backend.bpm });
  }

  #update(next: MetronomeSettings): void {
    if (next.equals(this.#settings)) return;
    this.#settings = next;
    this.notifyListeners();
    void this.#store?.save(next.toJson());
  }

  /** Takes the tempo from the core (automatic ramp). Called regularly by the UI. */
  sync(): void {
    // Dart compares the tempo first; #update leaves an unchanged one alone as well
    this.#update(this.#settings.copyWith({ bpm: this.#backend.bpm }));
  }

  toggle(): void {
    if (this.running) this.stop();
    else this.start();
  }

  start(): void {
    this.beforeStart?.();
    this.#backend.start();
    if (this.#settings.rampEnabled) this.#settings = this.#settings.copyWith({ bpm: this.#settings.rampStart });
    this.notifyListeners();
    this.onRunningChanged?.(true);
  }

  /** #115/AK13: stopping sets an active ramp back to its start tempo. */
  stop(): void {
    this.#backend.stop();
    if (this.#settings.rampEnabled) {
      this.#backend.bpm = this.#settings.rampStart;
      this.#settings = this.#settings.copyWith({ bpm: this.#backend.bpm }); // the tempo is not stored
    }
    this.notifyListeners();
    this.onRunningChanged?.(false);
  }

  setBpm(bpm: number): void {
    const v = MetronomeSettings.clampBpm(bpm);
    this.#backend.bpm = v;
    this.#update(this.#settings.copyWith({ bpm: v }));
  }

  changeBpm(delta: number): void {
    this.setBpm(this.#backend.bpm + delta);
  }

  tap(): void {
    const bpm = this.#tap.tap();
    if (bpm !== null) this.setBpm(bpm);
  }

  setMeter(meter: number): void {
    this.#backend.setMeter(meter);
    this.#update(this.#settings.copyWith({ meter }));
  }

  setSubdivision(clicks: number): void {
    this.#backend.setSubdivision(clicks);
    this.#update(this.#settings.copyWith({ subdivision: clicks }));
  }

  setVolume(volume: number): void {
    this.#backend.setVolume(volume);
    this.#update(this.#settings.copyWith({ volume }));
  }

  /** Gives the ramp by bars or by time (#23) to the core. */
  #applyRamp(s: MetronomeSettings): void {
    if (s.rampByTime) {
      this.#backend.timedRamp({
        enabled: s.rampEnabled,
        start: s.rampStart,
        target: s.rampTarget,
        seconds: s.rampMinutes * 60,
      });
    } else {
      this.#backend.ramp({
        enabled: s.rampEnabled,
        start: s.rampStart,
        target: s.rampTarget,
        step: s.rampStep,
        everyBars: s.rampEveryBars,
      });
    }
  }

  setRamp(o: {
    enabled?: boolean;
    start?: number;
    target?: number;
    step?: number;
    everyBars?: number;
    byTime?: boolean;
    minutes?: number;
  }): void {
    const next = this.#settings.copyWith({
      rampEnabled: o.enabled ?? null,
      rampStart: o.start ?? null,
      rampTarget: o.target ?? null,
      rampStep: o.step ?? null,
      rampEveryBars: o.everyBars ?? null,
      rampByTime: o.byTime ?? null,
      rampMinutes: o.minutes ?? null,
    });
    this.#applyRamp(next);
    // switching on while stopped puts the core at the start tempo; take that over
    this.#update(next.copyWith({ bpm: this.#backend.bpm }));
  }
}
