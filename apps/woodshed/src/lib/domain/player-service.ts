// Player service (#15), ported from app/lib/player/player_service.dart (#173, M6) without a change of behaviour: the
// playback state for the UI. Speaks to the audio core only through `AudioCore` (R-A2), so it can be tested without an
// audio device.
import { type AudioCore, type Waveform, WpCode } from '@woodshed/audio-web';
import { ChangeNotifier, PlaybackSettings, clamp, dartRound } from '@woodshed/storage';
import { LoopRamp } from './loop-ramp.ts';
import type { TitleTransport } from './practice-session.ts';

/** A periodic timer; tests give a fake that they fire themselves. */
export interface PeriodicTimer {
  cancel(): void;
}

/** Makes a periodic timer of `intervalMs` milliseconds. */
export type PeriodicTimerFactory = (intervalMs: number, onTick: (timer: PeriodicTimer) => void) => PeriodicTimer;

/** `Timer.periodic` of Dart. */
export const periodicTimer: PeriodicTimerFactory = (intervalMs, onTick) => {
  const timer: PeriodicTimer = { cancel: () => clearInterval(id) };
  const id = setInterval(() => onTick(timer), intervalMs);
  return timer;
};

/** A range in seconds: start and end. */
export type Range = readonly [number, number];

/** #15/AK3: load error of the core; the UI turns it into a message in the user's language (#43). */
export class LoadError {
  constructor(
    /** Error code of the core (`WpCode`, < 0). */
    readonly code: number,
    /** Title or file name of the track that failed to load. */
    readonly file: string,
  ) {}

  equals(other: unknown): boolean {
    return other instanceof LoadError && other.code === this.code && other.file === this.file;
  }

  toString(): string {
    return `LoadError(${this.code}, ${this.file})`;
  }
}

interface PendingLoad {
  readonly path: string;
  readonly title: string;
  readonly trackId: string | null;
  readonly settings: PlaybackSettings;
  readonly complete: (ok: boolean) => void;
}

/** The playback state of a track. Notifies on every change. */
export class PlayerService extends ChangeNotifier implements TitleTransport {
  /** #15/AK2: about 30 updates per second (milliseconds). */
  static readonly defaultTick = 33;

  /** The shortest loop in seconds, as in the core. */
  static readonly minLoopSeconds = 1.0;

  /** #114: within this distance of the end (seconds) a stop of the core counts as the end of the track. */
  static readonly endTolerance = 0.25;

  /** #73: ticks to wait for the core to apply a seek (about one second), then its position counts. */
  static readonly seekSettleTicks = 30;

  /** #73: the core has applied a seek when its position is this close to the target (seconds). */
  static readonly seekTolerance = 0.05;

  /** #73: while playing, the core may already have moved on from the target by up to this (seconds). */
  static readonly seekPlayingLead = 1.0;

  readonly core: AudioCore;
  /** Milliseconds between two ticks. */
  readonly tickInterval: number;
  readonly #timerFactory: PeriodicTimerFactory;

  /** Called on every change of the settings of the loaded track (to store them in the library). */
  onSettingsChanged: ((trackId: string, settings: PlaybackSettings) => void) | null = null;

  /** #114/AK5: the loaded track played to its end by itself (not paused, not stopped in a loop). An active loop never
   *  ends, so a playlist repeats it instead of going on (#114/AK6). */
  onEnded: (() => void) | null = null;

  constructor(core: AudioCore, o: { timerFactory?: PeriodicTimerFactory; tickInterval?: number } = {}) {
    super();
    this.core = core;
    this.#timerFactory = o.timerFactory ?? periodicTimer;
    this.tickInterval = o.tickInterval ?? PlayerService.defaultTick;
  }

  // ---- state ----
  #title: string | null = null;
  #path: string | null = null;
  #trackId: string | null = null;
  #position = 0;
  #duration = 0;
  #volume = 1.0;
  #loadProgress = 0;
  #playing = false;
  #loading = false;
  #settings = PlaybackSettings.defaults;
  #error: LoadError | null = null;

  get title(): string | null {
    return this.#title;
  }
  get path(): string | null {
    return this.#path;
  }
  get trackId(): string | null {
    return this.#trackId;
  }
  get position(): number {
    return this.#position;
  }
  get duration(): number {
    return this.#duration;
  }
  get volume(): number {
    return this.#volume;
  }
  get isPlaying(): boolean {
    return this.#playing;
  }
  get isLoading(): boolean {
    return this.#loading;
  }
  get loadProgress(): number {
    return this.#loadProgress;
  }
  get hasTrack(): boolean {
    return this.#path !== null;
  }
  get settings(): PlaybackSettings {
    return this.#settings;
  }
  get error(): LoadError | null {
    return this.#error;
  }

  /** Waveform of the loaded track (#28, #30); null without a track or while there is none. */
  waveform(start: number, end: number, count: number): Waveform | null {
    // only a loaded track has a duration (Dart asks for hasTrack as well)
    return this.#duration > 0 ? this.core.waveform(start, end, count) : null;
  }

  /** The active loop (start, end), or null when off or its bounds are invalid. */
  get activeLoop(): Range | null {
    const s = this.#settings;
    return s.loopEnabled && s.loopEnd - s.loopStart >= PlayerService.minLoopSeconds ? [s.loopStart, s.loopEnd] : null;
  }

  // ---- ramp after loop passes (#29) ----
  readonly #ramp = new LoopRamp();
  #lastLoopPasses = 0;

  /** Is the ramp running? Only with the speed switched on and an active loop. */
  get rampActive(): boolean {
    return this.#settings.rampEnabled && this.#settings.speedEnabled && this.activeLoop !== null;
  }

  /** Passes on the current step. */
  get rampPasses(): number {
    return this.#ramp.passes;
  }

  #countLoopPasses(): void {
    const total = this.core.loopPasses;
    const added = total - this.#lastLoopPasses;
    this.#lastLoopPasses = total;
    // Dart also returns for `added <= 0`; adding no passes changes nothing either
    if (!this.rampActive) return;
    const next = this.#ramp.addPasses(added, this.#settings);
    if (next !== null) this.#commit(this.#settings.copyWith({ speed: next }));
  }

  // ---- polling the position ----
  #timer: PeriodicTimer | null = null;
  /** Ticks in which «playing» holds until the audio thread has taken the command over. */
  #playGrace = 0;
  #pending: PendingLoad | null = null;

  /** #73: target of the last seek until the core reports it. A slow audio device applies the seek only after several
   *  ticks; until then the core still reports the old position. */
  #seekTarget: number | null = null;
  #seekWait = 0;

  /** #15/AK2: the timer only runs while playing or loading (plus one tick after). */
  get isPolling(): boolean {
    return this.#timer !== null;
  }

  #ensurePolling(): void {
    this.#timer ??= this.#timerFactory(this.tickInterval, () => this.tick());
  }

  /** One tick of the polling. Public for tests. */
  tick(): void {
    if (this.#pending !== null) this.#pollLoad();
    let ended = false;
    if (this.hasTrack) {
      const corePlaying = this.core.isPlaying;
      // #114/AK5: the core stops by itself at the end of the track; a pause sets #playing at once
      ended =
        this.#playing &&
        !corePlaying &&
        this.#playGrace <= 0 &&
        this.#seekTarget === null &&
        this.activeLoop === null &&
        this.core.position >= this.#duration - PlayerService.endTolerance;
      if (corePlaying || this.#playGrace <= 0) this.#playing = corePlaying;
      this.#playGrace = Math.max(0, this.#playGrace - 1);
      this.#updatePosition(clamp(this.core.position, 0, this.#duration), corePlaying);
      this.#countLoopPasses();
      // #116/AK2: listening to a range ends at its end (or when playback stopped), back at its start
      const preview = this.#preview;
      if (
        preview !== null &&
        this.#seekTarget === null &&
        // Dart also asks for `#playGrace <= 0`; during the grace ticks #playing is always true
        (this.#position >= preview[1] || !this.#playing)
      ) {
        ended = false;
        this.stopPreview();
      }
    }
    if (!this.#playing && this.#pending === null && this.#seekTarget === null) {
      this.#timer?.cancel();
      this.#timer = null;
    }
    this.notifyListeners();
    if (ended) this.onEnded?.();
  }

  /** Takes the core's position, unless a seek is still on its way to the core (#73). A lead over the target only
   *  counts while the core itself reports playing: before it has applied seek and play, it still reports the old
   *  position and "paused" (#106). */
  #updatePosition(corePosition: number, corePlaying: boolean): void {
    const target = this.#seekTarget;
    if (target !== null) {
      const lead = corePosition - target;
      const applied =
        Math.abs(lead) <= PlayerService.seekTolerance ||
        // Stryker disable next-line EqualityOperator: a lead of exactly 0 is applied by the tolerance above already
        (this.#playing && corePlaying && lead >= 0 && lead <= PlayerService.seekPlayingLead);
      if (!applied && this.#seekWait < PlayerService.seekSettleTicks) {
        this.#seekWait++;
        return;
      }
      this.#seekTarget = null;
    }
    this.#position = corePosition;
  }

  // ---- loading ----

  /** Loads a file in the background. `true` once it is ready; on an error `false` with `error`, and the track before
   *  stays loaded and goes on playing. */
  load(
    path: string,
    o: { title?: string; trackId?: string | null; settings?: PlaybackSettings } = {},
  ): Promise<boolean> {
    this.#pending?.complete(false); // overtaken
    this.#pending = null;
    const file = o.title ?? (path.split(/[/\\]/).at(-1) as string);
    const code = this.core.loadAsync(path);
    if (code !== WpCode.ok) {
      this.#loading = false;
      this.#error = new LoadError(code, file);
      this.notifyListeners();
      return Promise.resolve(false);
    }
    const result = new Promise<boolean>((complete) => {
      this.#pending = {
        path,
        title: file,
        trackId: o.trackId ?? null,
        settings: o.settings ?? PlaybackSettings.defaults,
        complete,
      };
    });
    this.#loading = true;
    this.#loadProgress = 0;
    this.#ensurePolling();
    this.notifyListeners();
    return result;
  }

  #pollLoad(): void {
    const p = this.#pending as PendingLoad;
    const state = this.core.loadState;
    this.#loadProgress = this.core.loadProgress;
    if (state === WpCode.loadRunning) return;
    this.#pending = null;
    this.#loading = false;
    if (state === WpCode.loadReady) {
      this.#path = p.path;
      this.#title = p.title;
      this.#trackId = p.trackId;
      this.#duration = this.core.duration;
      this.#position = 0;
      this.#seekTarget = null;
      // Stryker disable next-line BooleanLiteral: the same tick sets #playing from the core (no grace ticks after a load)
      this.#playing = false;
      this.#playGrace = 0;
      this.#error = null;
      this.#settings = PlayerService.#normalized(p.settings, this.#duration);
      this.#preview = null;
      this.#lastLoopPasses = this.core.loopPasses;
      this.#ramp.reset();
      this.#applySettings();
      this.core.setVolume(this.#volume);
      p.complete(true);
    } else {
      this.#error = new LoadError(state < 0 ? state : WpCode.invalidArgument, p.title);
      p.complete(false);
    }
  }

  /** Unloads the track (e.g. deleted). The core keeps the data but does not play any more. */
  unload(): void {
    if (this.#playing) this.core.pause();
    this.#path = this.#title = this.#trackId = null;
    this.#playing = false;
    this.#preview = null;
    this.#seekTarget = null;
    this.#position = this.#duration = 0;
    this.#settings = PlaybackSettings.defaults;
    this.notifyListeners();
  }

  clearError(): void {
    if (this.#error === null) return;
    this.#error = null;
    this.notifyListeners();
  }

  // ---- playback ----

  play(): void {
    if (!this.hasTrack || this.#playing) return;
    this.core.play();
    this.#playing = true;
    this.#playGrace = 3;
    this.#ensurePolling();
    this.notifyListeners();
  }

  pause(): void {
    if (!this.hasTrack) return;
    this.core.pause();
    this.#playing = false;
    this.#playGrace = 0;
    this.#ensurePolling(); // one tick fetches the final position
    this.notifyListeners();
  }

  togglePlayPause(): void {
    if (this.#playing) this.pause();
    else this.play();
  }

  // ---- listening to a range before trimming (#116/AK2) ----
  #preview: Range | null = null;

  /** The range being listened to with `previewRange`; null otherwise. */
  get preview(): Range | null {
    return this.#preview;
  }

  /** #116/AK2: plays `start` … `end` once, without the track's loop, and stops at `end` back at `start`. The settings
   *  of the track stay as they are; its loop applies again afterwards. */
  previewRange(start: number, end: number): void {
    if (!this.hasTrack) return;
    this.#preview = [start, end];
    this.core.clearLoop();
    this.seek(start);
    this.play();
  }

  /** Ends listening to a range: pauses at its start and puts the track's loop back. */
  stopPreview(): void {
    const p = this.#preview;
    if (p === null) return;
    this.#preview = null;
    this.pause();
    this.seek(p[0]);
    this.#applySettings();
  }

  /** #115/AK12: pause in the area Practice: stops and goes back to the loop start, without an active loop to the
   *  start of the track, so «Play» always begins at the start of the passage. */
  pauseToStart(): void {
    this.pause();
    this.seek(this.activeLoop?.[0] ?? 0);
  }

  seek(seconds: number): void {
    if (!this.hasTrack) return;
    const t = clamp(seconds, 0, this.#duration);
    this.core.seek(t);
    this.#position = t;
    this.#seekTarget = t;
    this.#seekWait = 0;
    this.#ensurePolling();
    this.notifyListeners();
  }

  skip(delta: number): void {
    this.seek(this.#position + delta);
  }

  #unmuted = 1.0;

  /** #115/AK11: «M» in the area Player: silent, and back to the volume before. */
  toggleMute(): void {
    if (this.#volume > 0) {
      this.#unmuted = this.#volume;
      this.setVolume(0);
    } else {
      this.setVolume(this.#unmuted);
    }
  }

  setVolume(v: number): void {
    this.#volume = clamp(v, 0, 1);
    this.core.setVolume(this.#volume);
    this.notifyListeners();
  }

  // ---- settings (tempo, loop) ----

  /** Changes the settings and keeps the loop bounds valid (as `updateSettings` of the Swift app). */
  updateSettings(change: (s: PlaybackSettings) => PlaybackSettings): void {
    const d = this.#duration;
    const min = PlayerService.minLoopSeconds;
    let next = change(this.#settings);
    next = next.copyWith({
      speed: clamp(next.speed, PlaybackSettings.minSpeed, PlaybackSettings.maxSpeed),
      loopStart: clamp(next.loopStart, 0, d),
      loopEnd: clamp(next.loopEnd, 0, d),
    });
    const old = this.#settings;
    if (next.loopEnd - next.loopStart < min && d >= min) {
      if (next.loopStart !== old.loopStart) {
        // start set behind the end: up to the end of the track, until a new end is set
        next = next.copyWith({ loopStart: clamp(next.loopStart, 0, d - min), loopEnd: d });
      } else {
        // The start is unchanged, so the end has changed: the loop of a loaded track is never shorter than 1 s
        // (normalized on load, kept so by every change). Dart asks for it, and otherwise switches a loop without bounds
        // on to the whole track; both cannot occur, so the port leaves them out (#173).
        const end = clamp(next.loopStart + min, 0, d);
        // Stryker disable next-line ArithmeticOperator: the unchanged start lies at least 1 s before the end of the track
        next = next.copyWith({ loopEnd: end, loopStart: clamp(next.loopStart, 0, end - min) });
      }
    }
    if (next.rampEnabled && !old.rampEnabled) {
      // #29: switching on begins at the start step
      next = next.copyWith({ speedEnabled: true, speed: next.rampStart / 100 });
    }
    if (next.equals(old)) return;
    // #29/AK5: loop bounds or speed changed by hand: counter to 0, the ramp goes on from the new speed
    if (
      next.loopEnabled !== old.loopEnabled ||
      next.loopStart !== old.loopStart ||
      next.loopEnd !== old.loopEnd ||
      next.speedEnabled !== old.speedEnabled ||
      next.speed !== old.speed ||
      next.rampEnabled !== old.rampEnabled
    ) {
      this.#ramp.reset();
    }
    this.#commit(next);
  }

  #commit(next: PlaybackSettings): void {
    this.#settings = next;
    this.#applySettings();
    const id = this.#trackId;
    if (id !== null) this.onSettingsChanged?.(id, next);
    this.notifyListeners();
  }

  /** Settings of the ramp after loop passes (#29). The target is never below the start. */
  setRamp(o: { enabled?: boolean; start?: number; target?: number; step?: number; passes?: number }): void {
    this.updateSettings((s) => {
      let n = s.copyWith({
        rampEnabled: o.enabled ?? null,
        rampStart: o.start ?? null,
        rampTarget: o.target ?? null,
        rampStep: o.step ?? null,
        rampPasses: o.passes ?? null,
      });
      // Stryker disable next-line EqualityOperator: with target = start the copy changes nothing
      if (o.start !== undefined && n.rampTarget < n.rampStart) n = n.copyWith({ rampTarget: n.rampStart });
      // Stryker disable next-line EqualityOperator: with start = target the copy changes nothing
      if (o.target !== undefined && n.rampStart > n.rampTarget) n = n.copyWith({ rampStart: n.rampTarget });
      return n;
    });
  }

  setSpeedEnabled(on: boolean): void {
    this.updateSettings((s) => s.copyWith({ speedEnabled: on }));
  }

  /** Tempo in steps of 0.05. */
  setSpeed(speed: number): void {
    this.updateSettings((s) => s.copyWith({ speed: PlayerService.#roundSpeed(speed) }));
  }

  /** ± whole steps (arrow keys); switches the tempo on. */
  adjustSpeed(steps: number): void {
    this.updateSettings((s) =>
      s.copyWith({
        speedEnabled: true,
        speed: PlayerService.#roundSpeed(s.speed + steps * PlaybackSettings.speedStep),
      }),
    );
  }

  setLoopEnabled(on: boolean): void {
    this.updateSettings((s) => s.copyWith({ loopEnabled: on }));
  }

  /** Sets the loop start (key S, marker, field) and switches the loop on. */
  setLoopStart(t: number): void {
    this.updateSettings((s) => s.copyWith({ loopEnabled: true, loopStart: t }));
  }

  /** Sets the loop end (key E, marker, field) and switches the loop on. */
  setLoopEnd(t: number): void {
    this.updateSettings((s) => s.copyWith({ loopEnabled: true, loopEnd: t }));
  }

  static #roundSpeed(v: number): number {
    const step = PlaybackSettings.speedStep;
    return clamp(dartRound(v / step) * step, PlaybackSettings.minSpeed, PlaybackSettings.maxSpeed);
  }

  /** Fits stored settings to the duration; «end not set» becomes the end of the track.
   *  #10 (found by the random tests): stored bounds closer than 1 s (e.g. a loop end beyond this device's duration,
   *  clamped to it) are widened like a new loop end: the end moves to start + 1 s, or the start back to end − 1 s at
   *  the end of the title. Before, such a loop stayed «on» without reaching the core. */
  static #normalized(s: PlaybackSettings, duration: number): PlaybackSettings {
    const min = PlayerService.minLoopSeconds;
    let end = s.loopEnd <= 0 ? duration : clamp(s.loopEnd, 0, duration);
    let start = clamp(s.loopStart, 0, duration);
    if (duration >= min) {
      // Stryker disable next-line EqualityOperator,ConditionalExpression: a loop of at least 1 s stays as it is below
      if (end - start < min) {
        end = Math.max(end, Math.min(duration, start + min));
        start = Math.min(start, end - min);
      }
    }
    return s.copyWith({
      speed: clamp(s.speed, PlaybackSettings.minSpeed, PlaybackSettings.maxSpeed),
      loopStart: start,
      loopEnd: end,
    });
  }

  #applySettings(): void {
    this.core.setRate(this.#settings.effectiveRate);
    const loop = this.activeLoop;
    if (loop === null) this.core.clearLoop();
    else this.core.setLoop(loop[0], loop[1]);
  }

  override dispose(): void {
    this.#timer?.cancel();
    this.#timer = null;
    this.#pending?.complete(false);
    this.#pending = null;
    super.dispose();
  }
}
