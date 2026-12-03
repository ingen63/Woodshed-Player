// #140 (#176): the command line of the desktop app, the app's side, as the groups «play», «record» and «request» of
// app/test/command_line_test.dart: finding the title to play and the armed recording, with the test app and a fake
// recorder. The lines over the connection: command-server.test.ts; arguments, help and the program's side:
// packages/audio-core/tests/cli_tests.cpp.
import type { Track } from '@woodshed/storage';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  armingRange,
  CliExit,
  cliProtocolVersion,
  cliSource,
  CommandHandler,
  type CommandOutput,
  type CommandRequest,
  describeTrack,
  matchingTracks,
  parseRequest,
} from './command-line.ts';
import { de, recordingTest, type RecordingTest } from './testing/recording-fakes.ts';
import { sources, src } from './testing/test-app.ts';

/** What the command would print. */
class Lines implements CommandOutput {
  readonly stdout: string[] = [];
  readonly stderr: string[] = [];
  out(line: string): void {
    this.stdout.push(line);
  }
  err(line: string): void {
    this.stderr.push(line);
  }
}

const never = new Promise<void>(() => undefined);

let t: RecordingTest;
let handler: CommandHandler;
let files = 0;

beforeEach(async () => {
  t = await recordingTest();
  handler = new CommandHandler({ app: t.app.controller, recording: t.recording, texts: () => de });
});

/** A title in the library with `title` and `artist`. */
async function add(title: string, artist: string | null = null): Promise<Track> {
  const r = await t.app.library.importFiles([src(`track${String(files++)}.mp3`, `audio ${String(files)} ${title}`)]);
  const id = (r.imported[0] as Track).id;
  expect(t.app.library.editMetadata(id, { title, artist })).toBe(true);
  return t.app.library.track(id) as Track;
}

/** Runs `r` to its end, finishing the loads of the fake core on the way. */
async function run(r: CommandRequest, o: Lines, interrupt: Promise<void> = never): Promise<number> {
  let code: number | null = null;
  void handler.run(r, o, interrupt).then((c) => (code = c));
  await t.until(() => code !== null, 'command finished');
  return code as unknown as number;
}

const play = (title: string, artist?: string): CommandRequest => ({
  command: 'play',
  title,
  ...(artist === undefined ? {} : { artist }),
});

describe('#140 play', () => {
  it('#140/AK1: loads the matching title and plays it, upper and lower case do not count', async () => {
    await add('Blue Bossa', 'Trio');
    const wanted = await add('Autumn Leaves', 'Quartet');
    const o = new Lines();
    expect(await run(play('autumn LEAVES', 'QUARTET'), o)).toBe(CliExit.ok);
    expect(t.app.player.trackId).toBe(wanted.id);
    expect(t.app.player.isPlaying).toBe(true);
    expect(o.stdout).toEqual(['Playing "Autumn Leaves" by Quartet.']);
    expect(o.stderr).toEqual([]);
  });

  it('#140/AK2: without --artist a unique title is enough', async () => {
    await add('Blue Bossa', 'Trio');
    const wanted = await add('Solar');
    const o = new Lines();
    expect(await run(play(' solar '), o)).toBe(CliExit.ok);
    expect(t.app.player.trackId).toBe(wanted.id);
    expect(o.stdout).toEqual(['Playing "Solar".']);
  });

  it('#140/AK3: no match is an error with exit code 1 and plays nothing', async () => {
    await add('Blue Bossa', 'Trio');
    for (const [request, text] of [
      [play('Solar'), 'No title "Solar" in the library.'],
      [play('Blue Bossa', 'Quartet'), 'No title "Blue Bossa" by Quartet in the library.'],
      [play('Blue'), 'No title "Blue" in the library.'], // whole title, not a part
    ] as const) {
      const o = new Lines();
      expect(await run(request, o)).toBe(CliExit.failed);
      expect(o.stderr).toEqual([text]);
      expect(o.stdout).toEqual([]);
      expect(t.app.player.trackId).toBeNull();
      expect(t.app.player.isPlaying).toBe(false);
    }
  });

  it('#140/AK4: several matches are listed with title and artist, exit code 1, nothing plays', async () => {
    await add('Solar', 'Trio');
    await add('solar', 'Quartet');
    await add('Solar');
    await add('Nardis', 'Trio');
    const o = new Lines();
    expect(await run(play('SOLAR'), o)).toBe(CliExit.failed);
    expect(o.stderr[0]).toBe('3 titles match; add --artist to choose one:');
    expect([...o.stderr.slice(1)].sort()).toEqual(['  "Solar"', '  "Solar" by Trio', '  "solar" by Quartet']);
    expect(t.app.player.trackId).toBeNull();
    // with the artist it is unique again
    expect(await run(play('solar', 'trio'), new Lines())).toBe(CliExit.ok);
  });

  it('#140/AK1: matching ignores case and spaces, an empty artist matches none', () => {
    const track = (title: string, artist: string | null): Track =>
      ({ id: `${title} ${String(artist)}`, title, artist }) as Track;
    const tracks = [track('Solar', 'Trio'), track('Solar', null), track('Nardis', 'trio')];
    expect(matchingTracks(tracks, 'solar', null)).toHaveLength(2);
    expect(matchingTracks(tracks, 'solar', undefined)).toHaveLength(2);
    expect(matchingTracks(tracks, ' SOLAR ', ' trio ')).toEqual([tracks[0]]);
    expect(matchingTracks(tracks, 'Solar', '')).toEqual([tracks[1]]);
    expect(matchingTracks(tracks, 'Sol', null)).toEqual([]);
    expect(describeTrack('A', null)).toBe('"A"');
    expect(describeTrack('A', undefined)).toBe('"A"');
    expect(describeTrack('A', ' ')).toBe('"A"');
    expect(describeTrack('A', ' B ')).toBe('"A" by B');
  });

  it('#140/AK1: play without a title is a usage error', async () => {
    const o = new Lines();
    expect(await run(play('  '), o)).toBe(CliExit.usage);
    expect(o.stderr).toEqual(['play needs --title.']);
    const o1 = new Lines();
    expect(await run({ command: 'play' }, o1)).toBe(CliExit.usage);
    expect(o1.stderr).toEqual(['play needs --title.']);
    const o2 = new Lines();
    expect(await run({ command: 'pause' }, o2)).toBe(CliExit.usage);
    expect(o2.stderr).toEqual(['Unknown command "pause".']);
  });

  it('#140/AK1: a title whose file cannot be loaded is an error', async () => {
    const a = await add('Solar');
    t.app.controller.select = (x) => Promise.resolve(x.id !== a.id);
    const o = new Lines();
    expect(await run(play('Solar'), o)).toBe(CliExit.failed);
    expect(o.stderr).toEqual(['"Solar" could not be loaded.']);
    expect(o.stdout).toEqual([]);
    expect(t.app.player.isPlaying).toBe(false);
  });
});

describe('#140 record', () => {
  const record = (r: Omit<CommandRequest, 'command'> = {}): CommandRequest => ({ command: 'record', ...r });

  /** Starts `r`; returns the future exit code once the recording is armed (or refused). */
  async function arm(
    r: CommandRequest,
    o: Lines,
    interrupt: Promise<void> = never,
  ): Promise<{ code: Promise<number> }> {
    // in an object: an async function would wait for a promise it returns
    const code = handler.run(r, o, interrupt);
    await t.until(() => o.stdout.length > 0 || o.stderr.length > 0, 'armed or refused');
    return { code };
  }

  async function finish(running: { code: Promise<number> } | Promise<number>): Promise<number> {
    const code = 'code' in running ? running.code : running;
    let result: number | null = null;
    void code.then((c) => (result = c));
    await t.until(() => result !== null, 'recording finished');
    return result as unknown as number;
  }

  /** A promise and the function that resolves it (Ctrl-C). */
  function ctrlC(): { interrupt: Promise<void>; press: () => void } {
    let press: () => void = () => undefined;
    const interrupt = new Promise<void>((r) => (press = r));
    return { interrupt, press };
  }

  it('#140/AK5, AK7, AK8, AK9, AK12, AK13: armed, then recording, then saved as a new title with title and artist', async () => {
    const o = new Lines();
    const code = await arm(record({ title: ' Take 1 ', artist: ' Me ' }), o);
    // AK5: the command reports «armed», the shared state says so too (the button shows it)
    expect(o.stdout).toEqual([
      'Armed: waiting for sound from the system audio (threshold -50 dBFS, ends after 5 s of silence). Ctrl-C cancels.',
    ]);
    expect(t.recording.phase).toBe('armed');
    // AK7: armed with the default threshold and pause of the core
    expect(t.rec.arming).toEqual({ thresholdDb: -50, silenceSeconds: 5 });
    expect(t.rec.recording).toBe(true);
    // AK8: sound came
    t.rec.gate = 'recording';
    t.rec.keptSeconds = 3;
    await t.until(() => o.stdout.length === 2, 'recording reported');
    expect(o.stdout[1]).toBe('Recording. Ctrl-C stops and saves.');
    expect(t.recording.phase).toBe('recording');
    // AK9: the core reports the end after the pause; the app stops and saves it
    t.rec.gate = 'done';
    t.rec.keptSeconds = 12;
    expect(await finish(code)).toBe(CliExit.ok);
    expect(t.rec.recording).toBe(false);
    expect(t.recording.phase).toBe('idle');
    // AK12, AK13
    const track = t.app.library.tracks[0] as Track;
    expect(t.app.library.tracks).toHaveLength(1);
    expect(track.title).toBe('Take 1');
    expect(track.artist).toBe('Me');
    expect(track.fileName.endsWith('.flac')).toBe(true);
    expect(o.stdout.at(-1)).toBe('Saved "Take 1" by Me, 00:30.'); // the fake probe says 30 s
    expect(o.stdout).toHaveLength(3);
    expect(o.stderr).toEqual([]);
    // the command no longer listens: a later recording prints nothing here, not even the silence hint
    expect(await t.recording.start(de, { arming: {} })).toBeNull();
    t.rec.seconds = 4;
    t.rec.onlySilence = true;
    await t.until(() => t.recording.silent, 'silent while armed');
    t.rec.onlySilence = false;
    t.rec.gate = 'recording';
    await t.until(() => t.recording.phase === 'recording', 'next recording');
    expect(o.stdout).toHaveLength(3);
    expect(o.stderr).toEqual([]);
    t.rec.gate = 'armed';
    await t.until(() => t.recording.phase === 'armed', 'armed again');
    let stopped = false;
    void t.recording.stop().then(() => (stopped = true));
    await t.until(() => stopped, 'stopped');
  });

  it('#140/AK12: without --title the recording is named after date and time as before', async () => {
    const o = new Lines();
    const code = await arm(record(), o);
    t.rec.gate = 'done';
    expect(await finish(code)).toBe(CliExit.ok);
    const track = t.app.library.tracks[0] as Track;
    expect(track.title).toBe('Aufnahme 19.11.2026 14:05:09');
    expect(track.artist).toBeNull();
    expect(o.stdout.at(-1)).toBe('Saved "Aufnahme 19.11.2026 14:05:09", 00:30.');
  });

  it('#140/AK12: a title of spaces counts as none', async () => {
    const code = await arm(record({ title: '  ', artist: ' ' }), new Lines());
    t.rec.gate = 'done';
    expect(await finish(code)).toBe(CliExit.ok);
    expect(t.app.library.tracks[0]?.title).toBe('Aufnahme 19.11.2026 14:05:09');
    expect(t.app.library.tracks[0]?.artist).toBeNull();
  });

  it('#140/AK12a: --year goes into the metadata of the new title; without it the year stays empty', async () => {
    const code = await arm(record({ title: 'Take', artist: 'Me', year: 1937 }), new Lines());
    t.rec.gate = 'done';
    expect(await finish(code)).toBe(CliExit.ok);
    expect(t.app.library.tracks[0]?.year).toBe(1937);
    const code2 = await arm(record({ title: 'Other' }), new Lines());
    t.rec.gate = 'done';
    expect(await finish(code2)).toBe(CliExit.ok);
    expect(t.app.library.tracks.find((x) => x.title === 'Other')?.year ?? null).toBeNull();
  });

  it('#140/AK12a: a year that is not four digits is refused before recording', async () => {
    for (const year of [0, -1937, 10000]) {
      const o = new Lines();
      expect(await run(record({ year }), o)).toBe(CliExit.usage);
      expect(o.stderr).toEqual(['The year must have four digits, e.g. 1937.']);
      expect(o.stdout).toEqual([]);
    }
    expect(t.rec.path).toBeNull();
    // the limits themselves are allowed
    for (const year of [1, 9999]) {
      const code = await arm(record({ title: `Y${String(year)}`, year }), new Lines());
      t.rec.gate = 'done';
      expect(await finish(code)).toBe(CliExit.ok);
    }
    expect(t.app.library.tracks.map((x) => x.year).sort()).toEqual([1, 9999]);
  });

  it('#140/AK6: --source chooses, otherwise the source last chosen in the app', async () => {
    t.recording.choose('microphone');
    let o = new Lines();
    let code = await arm(record(), o);
    expect(t.rec.source).toBe('microphone');
    expect(o.stdout[0]).toContain('from the microphone');
    expect(t.app.files.microphoneAsked).toBe(1);
    t.rec.gate = 'done';
    expect(await finish(code)).toBe(CliExit.ok);

    o = new Lines();
    code = await arm(record({ source: 'system' }), o);
    expect(t.rec.source).toBe('system');
    expect(o.stdout[0]).toContain('from the system audio');
    t.rec.gate = 'done';
    expect(await finish(code)).toBe(CliExit.ok);
    // --source does not change the choice of the app
    expect(t.recording.source).toBe('microphone');

    code = await arm(record({ source: 'mic' }), new Lines());
    expect(t.rec.source).toBe('microphone');
    t.rec.gate = 'done';
    expect(await finish(code)).toBe(CliExit.ok);
  });

  it('#140/AK6: an unknown or unavailable source is refused', async () => {
    const o = new Lines();
    expect(await run(record({ source: 'line' }), o)).toBe(CliExit.usage);
    expect(o.stderr).toEqual(['The source "line" cannot record here.']);
    t.rec.sources = new Set(['microphone']);
    const o2 = new Lines();
    expect(await run(record({ source: 'system' }), o2)).toBe(CliExit.failed);
    expect(o2.stderr).toEqual(['The source "system" cannot record here.']);
    expect(t.rec.recording).toBe(false);
  });

  it('#140/AK11: --silence and --threshold reach the core', async () => {
    const o = new Lines();
    const code = await arm(record({ silenceSeconds: 2.5, thresholdDb: -40 }), o);
    expect(t.rec.arming).toEqual({ thresholdDb: -40, silenceSeconds: 2.5 });
    expect(o.stdout[0]).toContain('(threshold -40 dBFS, ends after 2.5 s of silence)');
    t.rec.gate = 'done';
    expect(await finish(code)).toBe(CliExit.ok);
  });

  it('#140/AK11: settings out of range are refused before recording', async () => {
    expect(armingRange).toEqual({
      minThresholdDb: -120,
      maxThresholdDb: 0,
      minSilenceSeconds: 0.1,
      maxSilenceSeconds: 60,
    });
    for (const [silenceSeconds, thresholdDb] of [
      [0.09, -50],
      [60.1, -50],
      [5, -120.1],
      [5, 0.1],
    ] as const) {
      const o = new Lines();
      expect(await run(record({ silenceSeconds, thresholdDb }), o)).toBe(CliExit.usage);
      expect(o.stderr).toEqual(['The threshold must be -120 to 0 dBFS, the pause 0.1 to 60 s.']);
    }
    expect(t.rec.path).toBeNull();
    // the limits themselves are allowed
    for (const [silenceSeconds, thresholdDb] of [
      [0.1, -120],
      [60, 0],
    ] as const) {
      const code = await arm(record({ silenceSeconds, thresholdDb }), new Lines());
      t.rec.gate = 'done';
      expect(await finish(code)).toBe(CliExit.ok);
    }
  });

  it('#140/AK14: Ctrl-C while armed cancels: no title, no file, exit code 130', async () => {
    const o = new Lines();
    const c = ctrlC();
    const code = await arm(record({ title: 'Nothing' }), o, c.interrupt);
    const path = t.rec.path as string;
    expect(await t.rec.exists(path)).toBe(true);
    c.press();
    expect(await finish(code)).toBe(CliExit.cancelled);
    expect(o.stderr).toEqual(['Cancelled, nothing was recorded.']);
    expect(t.rec.recording).toBe(false);
    expect(t.app.library.tracks).toEqual([]);
    expect(await t.rec.exists(path)).toBe(false);
    expect(t.recording.phase).toBe('idle');
  });

  it('#140/AK14: Ctrl-C while recording stops and saves like a stop', async () => {
    const o = new Lines();
    const c = ctrlC();
    const code = await arm(record({ title: 'Kept' }), o, c.interrupt);
    t.rec.gate = 'recording';
    await t.until(() => o.stdout.length === 2, 'recording reported');
    // reported once, however often the recording changes
    for (let i = 0; i < 5; i++) {
      t.rec.seconds = i;
      t.tick();
    }
    expect(o.stdout).toHaveLength(2);
    c.press();
    expect(await finish(code)).toBe(CliExit.ok);
    expect(t.app.library.tracks[0]?.title).toBe('Kept');
    expect(o.stdout.at(-1)).toBe('Saved "Kept", 00:30.');
  });

  it('#140/AK14: Ctrl-C before the recording is armed cancels it as soon as it is', async () => {
    const o = new Lines();
    expect(await finish(handler.run(record(), o, Promise.resolve()))).toBe(CliExit.cancelled);
    expect(t.app.library.tracks).toEqual([]);
  });

  it('#140/AK14: a Ctrl-C after the end does not stop the next recording', async () => {
    const c = ctrlC();
    const code = await arm(record(), new Lines(), c.interrupt);
    t.rec.gate = 'done';
    expect(await finish(code)).toBe(CliExit.ok);
    expect(await t.recording.start(de)).toBeNull();
    c.press();
    await t.until(() => t.recording.phase === 'recording', 'recording');
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 1));
    expect(t.rec.recording).toBe(true);
    let stopped = false;
    void t.recording.stop().then(() => (stopped = true));
    await t.until(() => stopped, 'stopped');
  });

  it('#140/AK15: refused microphone names the place in System Settings, exit code 1', async () => {
    t.app.files.microphoneGranted = false;
    const o = new Lines();
    expect(await run(record({ source: 'mic' }), o)).toBe(CliExit.failed);
    expect(o.stderr).toEqual([
      'Woodshed Player may not use the microphone. Allow it in System Settings > Privacy & Security > Microphone, ' +
        'then try again.',
    ]);
    expect(o.stdout).toEqual([]);
    expect(t.rec.recording).toBe(false);
    expect(t.app.library.tracks).toEqual([]);
  });

  it('#140/AK15: only digital silence while armed names the place of the system audio permission, once', async () => {
    const o = new Lines();
    const c = ctrlC();
    const code = await arm(record(), o, c.interrupt);
    t.rec.seconds = 4;
    t.rec.onlySilence = true;
    await t.until(() => o.stderr.length > 0, 'silence reported');
    expect(o.stderr).toEqual([
      'Only silence so far. If something is playing, allow Woodshed Player in ' +
        'System Settings > Privacy & Security > Screen & System Audio Recording.',
    ]);
    for (let i = 0; i < 20; i++) t.tick();
    expect(o.stderr).toHaveLength(1);
    c.press();
    expect(await finish(code)).toBe(CliExit.cancelled);
  });

  it('#140/AK15: only silence from the microphone points to its input and permission', async () => {
    const o = new Lines();
    const c = ctrlC();
    const code = await arm(record({ source: 'mic' }), o, c.interrupt);
    t.rec.seconds = 4;
    t.rec.onlySilence = true;
    await t.until(() => o.stderr.length > 0, 'silence reported');
    expect(o.stderr).toEqual([
      'Only silence from the microphone so far. Check the input in System Settings > Sound > Input, and the ' +
        'permission in System Settings > Privacy & Security > Microphone.',
    ]);
    c.press();
    expect(await finish(code)).toBe(CliExit.cancelled);
  });

  it('#140/AK15: silence while recording is no hint', async () => {
    const o = new Lines();
    const c = ctrlC();
    const code = await arm(record(), o, c.interrupt);
    t.rec.gate = 'recording';
    t.rec.seconds = 4;
    t.rec.onlySilence = true;
    await t.until(() => t.recording.silent, 'silent');
    expect(o.stderr).toEqual([]);
    c.press();
    expect(await finish(code)).toBe(CliExit.ok);
  });

  it('#140/AK17: a running recording refuses record with a message', async () => {
    const c = ctrlC();
    const code = await arm(record({ title: 'First' }), new Lines(), c.interrupt);
    const o2 = new Lines();
    expect(await run(record({ title: 'Second' }), o2)).toBe(CliExit.failed);
    expect(o2.stderr).toEqual(['A recording is already running.']);
    // also one started with the button
    c.press();
    expect(await finish(code)).toBe(CliExit.cancelled);
    expect(await t.recording.start(de)).toBeNull();
    const o3 = new Lines();
    expect(await run(record(), o3)).toBe(CliExit.failed);
    expect(o3.stderr).toEqual(['A recording is already running.']);
    let stopped = false;
    void t.recording.stop().then(() => (stopped = true));
    await t.until(() => stopped, 'stopped');
  });

  it('#147/AK11: «Armed» holds the recording: record names the switch', async () => {
    const owner = {};
    expect(t.recording.reserve(owner)).toBe(true);
    const o = new Lines();
    expect(await run(record(), o)).toBe(CliExit.failed);
    expect(o.stderr).toEqual(['The armed practice recording («Armed») is on. Switch it off in the app first.']);
    t.recording.release(owner);
  });

  it('#140: a failed start of the core is reported with exit code 1', async () => {
    t.rec.failWith = { code: -11, osStatus: 0, message: 'No input device' };
    const o = new Lines();
    expect(await run(record({ source: 'mic' }), o)).toBe(CliExit.failed);
    expect(o.stderr).toEqual(['Recording not possible: No input device (code -11).']);
    expect(t.recording.busy).toBe(false);
  });

  it('#140: without a recordings folder or without recording there is none', async () => {
    t.app.files.recordings = null;
    const o = new Lines();
    expect(await run(record(), o)).toBe(CliExit.failed);
    expect(o.stderr).toEqual(['There is no folder for recordings.']);
    const none = new CommandHandler({ app: t.app.controller, texts: () => de });
    expect(none.recording).toBeNull();
    const o2 = new Lines();
    expect(await none.run(record(), o2, never)).toBe(CliExit.failed);
    expect(o2.stderr).toEqual(['Recording is not supported on this platform.']);
  });

  it('#140: a saved recording the library cannot take is an error', async () => {
    const o = new Lines();
    const code = await arm(record({ title: 'Lost' }), o);
    sources.delete(t.rec.path as string); // the file is gone before the library takes it
    t.rec.gate = 'done';
    expect(await finish(code)).toBe(CliExit.failed);
    expect(o.stderr).toEqual(['The recording could not be added to the library.']);
    expect(t.app.library.tracks).toEqual([]);
  });
});

describe('#140 request', () => {
  it('#140: the JSON of the program becomes a request', () => {
    const r = parseRequest(
      JSON.parse(
        '{"version":1,"command":"record","title":"T","artist":"A","source":"mic","silence":3,"threshold":-40.5,"year":1937}',
      ),
    );
    expect(r).toEqual({
      command: 'record',
      title: 'T',
      artist: 'A',
      source: 'mic',
      silenceSeconds: 3,
      thresholdDb: -40.5,
      year: 1937,
    });
    expect(parseRequest({ version: 1, command: 'play' })).toEqual({ command: 'play' });
    expect(
      parseRequest({
        version: 1,
        command: 'play',
        title: null,
        artist: null,
        year: null,
        source: null,
        silence: null,
        threshold: null,
      }),
    ).toEqual({ command: 'play' });
    expect(cliProtocolVersion).toBe(1);
  });

  it('#140: requests of another version or with wrong types are refused', () => {
    for (const json of [
      null,
      'play',
      [1],
      { command: 'play' },
      { version: 2, command: 'play' },
      { version: '1', command: 'play' },
      { version: 1 },
      { version: 1, command: 3 },
      { version: 1, command: 'play', title: 3 },
      { version: 1, command: 'play', artist: 3 },
      { version: 1, command: 'record', source: 1 },
      { version: 1, command: 'record', year: '1937' },
      { version: 1, command: 'record', year: 1937.5 },
      { version: 1, command: 'record', silence: '3' },
      { version: 1, command: 'record', threshold: '3' },
    ]) {
      expect(parseRequest(json), JSON.stringify(json)).toBeNull();
    }
    expect(cliSource('system')).toBe('system');
    expect(cliSource('mic')).toBe('microphone');
    expect(cliSource('microphone')).toBeNull();
  });

  it('#140: the exit codes of wp_cli.h', () => {
    expect(CliExit).toEqual({ ok: 0, failed: 1, usage: 2, unreachable: 3, cancelled: 130 });
  });
});
