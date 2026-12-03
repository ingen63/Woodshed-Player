// #140 (#176, docs/UMBAUPLAN-TAURI.md, M9, BP7): command line of the desktop app, what the app does for `play` and
// `record`, as app/lib/app/command_line.dart. The program of the command line (packages/tauri-audio/cli, wp_cli_main of
// packages/audio-core/src/cli.cpp) parses the arguments itself and sends one request per call to the running app
// (command-server.ts); this file answers it. Without sockets, so it is tested with the test app and a fake recorder.
//
// Protocol, one UTF-8 line each:
//   request (client -> app): a JSON object, see `CommandRequest`; then optionally the line `stop` (Ctrl-C). Closing
//     the connection counts as `stop`.
//   reply (app -> client): `out <text>` (stdout), `err <text>` (stderr), finally `exit <code>`.
// Messages are English only, like log messages (#140, clarification); they are not texts of the window.
import { WpRecArming } from '@woodshed/audio-web';
import type { Translator } from '@woodshed/i18n';
import type { Track } from '@woodshed/storage';
import { formatTime } from '../domain/time-format.ts';
import type { AppController } from './app-controller.ts';
import type { Arming, RecordingController, RecordingOutcome } from './recording-controller.ts';
import type { RecSource } from './recording-port.ts';

/** Exit codes of the command line, the same as `WP_CLI_EXIT_*` in packages/audio-core/include/wp_cli.h. */
export const CliExit = {
  ok: 0,
  /** No matching title, several titles, recording refused or failed, no permission. */
  failed: 1,
  /** Wrong arguments. */
  usage: 2,
  /** The app could not be reached (client side only). */
  unreachable: 3,
  /** Ctrl-C while armed: nothing was recorded. */
  cancelled: 130,
} as const;

/** Version of the protocol; the client sends it with every request. */
export const cliProtocolVersion = 1;

/** #140/AK11: the range of the settings of an armed recording, as WpRecArming of wp_types.dart. */
export const armingRange = {
  minThresholdDb: -120,
  maxThresholdDb: 0,
  minSilenceSeconds: 0.1,
  maxSilenceSeconds: 60,
} as const;

/** One request of the command line. */
export interface CommandRequest {
  /** `play` or `record`. */
  readonly command: string;
  readonly title?: string;
  readonly artist?: string;
  /** #140/AK12a: year of the new track (1 … 9999). */
  readonly year?: number;
  /** `system` or `mic`; missing: the source last chosen in the app. */
  readonly source?: string;
  readonly silenceSeconds?: number;
  readonly thresholdDb?: number;
}

const optional = (v: unknown, type: 'string' | 'number'): boolean => v === undefined || v === null || typeof v === type;

/** The request in `json`; null if it is not one (wrong version, wrong types). */
export function parseRequest(json: unknown): CommandRequest | null {
  // anything but an object has no version (Object(null) is {})
  const j = Object(json) as Record<string, unknown>;
  if (j['version'] !== cliProtocolVersion) return null;
  const { command, title, artist, year, source, silence, threshold } = j;
  if (
    typeof command !== 'string' ||
    !optional(title, 'string') ||
    !optional(artist, 'string') ||
    !(year === undefined || year === null || Number.isInteger(year)) ||
    !optional(source, 'string') ||
    !optional(silence, 'number') ||
    !optional(threshold, 'number')
  ) {
    return null;
  }
  const r: { -readonly [K in keyof CommandRequest]: CommandRequest[K] } = { command };
  if (typeof title === 'string') r.title = title;
  if (typeof artist === 'string') r.artist = artist;
  if (typeof year === 'number') r.year = year;
  if (typeof source === 'string') r.source = source;
  if (typeof silence === 'number') r.silenceSeconds = silence;
  if (typeof threshold === 'number') r.thresholdDb = threshold;
  return r;
}

/** Where the answer goes: one line for stdout or stderr of the command. */
export interface CommandOutput {
  out(line: string): void;
  err(line: string): void;
}

// Stryker disable next-line MethodExpression: upper case folds the titles of the tests the same way
const norm = (s: string | null | undefined): string => (s ?? '').trim().toLowerCase();

/** #140/AK1–AK4: the titles of `tracks` whose title is `title` and, if given, whose artist is `artist`; upper and
 *  lower case do not count, nor spaces around. */
export function matchingTracks(tracks: Iterable<Track>, title: string, artist: string | null | undefined): Track[] {
  const t = norm(title);
  const a = artist === undefined || artist === null ? null : norm(artist);
  return [...tracks].filter((track) => norm(track.title) === t && (a === null || norm(track.artist) === a));
}

/** `"Title" by Artist`, or `"Title"` without an artist. */
export function describeTrack(title: string, artist: string | null | undefined): string {
  const a = artist?.trim() ?? '';
  return a === '' ? `"${title}"` : `"${title}" by ${a}`;
}

/** The source named on the command line. */
export function cliSource(name: string): RecSource | null {
  return name === 'system' ? 'system' : name === 'mic' ? 'microphone' : null;
}

/** Where the user grants the permission, as the app's own hints name it. */
const microphoneSettings = 'System Settings > Privacy & Security > Microphone';
const systemAudioSettings = 'System Settings > Privacy & Security > Screen & System Audio Recording';

/** -50 rather than -50.0; 2.5 stays. */
const number = (v: number): string => String(v);

const sourceName = (s: RecSource): string => (s === 'system' ? 'system audio' : 'microphone');

export class CommandHandler {
  readonly app: AppController;
  /** The recording shared with the record button; null where the app cannot record. */
  readonly recording: RecordingController | null;
  /** Texts of the app in the system language, for the default name of a recording. */
  readonly texts: () => Translator;

  constructor(o: { app: AppController; recording?: RecordingController | null; texts: () => Translator }) {
    this.app = o.app;
    this.recording = o.recording ?? null;
    this.texts = o.texts;
  }

  /** Runs `request` and returns the exit code. `interrupt` resolves on Ctrl-C or when the client goes away. */
  run(request: CommandRequest, o: CommandOutput, interrupt: Promise<void>): Promise<number> {
    switch (request.command) {
      case 'play':
        return this.#play(request, o);
      case 'record':
        return this.#record(request, o, interrupt);
      default:
        o.err(`Unknown command "${request.command}".`);
        return Promise.resolve(CliExit.usage);
    }
  }

  async #play(r: CommandRequest, o: CommandOutput): Promise<number> {
    const title = r.title?.trim() ?? '';
    if (title === '') {
      o.err('play needs --title.');
      return CliExit.usage;
    }
    const found = matchingTracks(this.app.library.tracks, title, r.artist);
    if (found.length === 0) {
      // #140/AK3
      o.err(`No title ${describeTrack(title, r.artist)} in the library.`);
      return CliExit.failed;
    }
    if (found.length > 1) {
      // #140/AK4
      o.err(`${String(found.length)} titles match; add --artist to choose one:`);
      for (const t of found) o.err(`  ${describeTrack(t.title, t.artist)}`);
      return CliExit.failed;
    }
    const track = found[0] as Track;
    if (!(await this.app.select(track))) {
      o.err(`${describeTrack(track.title, track.artist)} could not be loaded.`);
      return CliExit.failed;
    }
    this.app.session.playTitle();
    o.out(`Playing ${describeTrack(track.title, track.artist)}.`);
    return CliExit.ok;
  }

  async #record(r: CommandRequest, o: CommandOutput, interrupt: Promise<void>): Promise<number> {
    const rec = this.recording;
    if (rec === null) {
      o.err('Recording is not supported on this platform.');
      return CliExit.failed;
    }
    // #147/AK11: «Armed» holds the microphone while it is on.
    if (rec.reserved) {
      o.err('The armed practice recording («Armed») is on. Switch it off in the app first.');
      return CliExit.failed;
    }
    let source: RecSource | null = null;
    if (r.source !== undefined) {
      source = cliSource(r.source);
      // Stryker disable next-line ConditionalExpression: no source is in no list of sources either
      if (source === null || !rec.sources.includes(source)) {
        o.err(`The source "${r.source}" cannot record here.`);
        return source === null ? CliExit.usage : CliExit.failed;
      }
    }
    const from = source ?? rec.source;
    const arming: Required<Pick<Arming, 'thresholdDb' | 'silenceSeconds'>> = {
      thresholdDb: r.thresholdDb ?? WpRecArming.defaultThresholdDb,
      silenceSeconds: r.silenceSeconds ?? WpRecArming.defaultSilenceSeconds,
    };
    if (!inRange(arming)) {
      o.err(
        `The threshold must be ${String(armingRange.minThresholdDb)} to ${String(armingRange.maxThresholdDb)} dBFS, ` +
          `the pause ${String(armingRange.minSilenceSeconds)} to ${String(armingRange.maxSilenceSeconds)} s.`,
      );
      return CliExit.usage;
    }
    const year = r.year;
    // Stryker disable next-line ConditionalExpression: no year is neither below 1 nor above 9999
    if (year !== undefined && (year < 1 || year > 9999)) {
      o.err('The year must have four digits, e.g. 1937.');
      return CliExit.usage;
    }
    const title = r.title?.trim() ?? '';
    // Stryker disable next-line MethodExpression: addRecording trims the artist itself
    const artist = r.artist?.trim() ?? '';
    // #140/AK17: a running recording is refused by the start
    const refused = await rec.start(this.texts(), {
      source: from,
      ...(title === '' ? {} : { title }),
      // Stryker disable next-line ConditionalExpression,StringLiteral: addRecording takes an empty artist as none
      ...(artist === '' ? {} : { artist }),
      // Stryker disable next-line ConditionalExpression: addRecording takes an undefined year like a missing one
      ...(year === undefined ? {} : { year }),
      arming,
    });
    if (refused !== null) return refusedCode(refused, o);
    const done = rec.done as Promise<RecordingOutcome>;
    // #140/AK5
    o.out(
      `Armed: waiting for sound from the ${sourceName(from)} (threshold ${number(arming.thresholdDb)} dBFS, ends after ` +
        `${number(arming.silenceSeconds)} s of silence). Ctrl-C cancels.`,
    );
    let started = false;
    let warned = false;
    const changed = (): void => {
      if (!started && rec.phase === 'recording') {
        started = true;
        o.out('Recording. Ctrl-C stops and saves.');
      }
      if (!warned && rec.silent && rec.phase === 'armed') {
        // #140/AK15: digital silence is what macOS delivers without the permission.
        warned = true;
        o.err(
          from === 'microphone'
            ? 'Only silence from the microphone so far. Check the input in System Settings > Sound > Input, and the ' +
                `permission in ${microphoneSettings}.`
            : `Only silence so far. If something is playing, allow Woodshed Player in ${systemAudioSettings}.`,
        );
      }
    };
    rec.addListener(changed);
    // #140/AK14: Ctrl-C cancels while armed and stops and saves while recording.
    void interrupt.then(async () => {
      if (rec.done === done) await rec.stop();
    });
    let outcome: RecordingOutcome;
    try {
      outcome = await done;
    } finally {
      rec.removeListener(changed);
    }
    // a started recording ends only as saved or cancelled (RecordingController)
    if (outcome.kind !== 'saved') {
      o.err('Cancelled, nothing was recorded.');
      return CliExit.cancelled;
    }
    if (outcome.track === null) {
      o.err('The recording could not be added to the library.');
      return CliExit.failed;
    }
    // #140/AK13
    o.out(`Saved ${describeTrack(outcome.track.title, outcome.track.artist)}, ${formatTime(outcome.seconds)}.`);
    return CliExit.ok;
  }
}

function inRange(a: { thresholdDb: number; silenceSeconds: number }): boolean {
  return (
    a.thresholdDb >= armingRange.minThresholdDb &&
    a.thresholdDb <= armingRange.maxThresholdDb &&
    a.silenceSeconds >= armingRange.minSilenceSeconds &&
    a.silenceSeconds <= armingRange.maxSilenceSeconds
  );
}

function refusedCode(outcome: RecordingOutcome, o: CommandOutput): number {
  o.err(refusal(outcome));
  return CliExit.failed;
}

function refusal(outcome: RecordingOutcome): string {
  switch (outcome.kind) {
    case 'busy':
      return 'A recording is already running.';
    // #140/AK15
    case 'microphoneDenied':
      return `Woodshed Player may not use the microphone. Allow it in ${microphoneSettings}, then try again.`;
    case 'failed':
      return `Recording not possible: ${outcome.error.message} (code ${String(outcome.error.code)}).`;
    // noFolder; saved and cancelled never come from a start
    default:
      return 'There is no folder for recordings.';
  }
}
