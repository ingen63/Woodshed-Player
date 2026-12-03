// #140 (#176): one call of the command line over the connections of the platform, as the groups «socket» and
// «channel (Windows, #60)» of app/test/command_line_test.dart. The socket itself (stale file, path length): the tests
// of src-tauri/src/cli.rs.
import type { CommandConnections, CommandEvents } from '@woodshed/platform';
import type { Track } from '@woodshed/storage';
import { beforeEach, describe, expect, it } from 'vitest';
import { CliExit, CommandHandler } from './command-line.ts';
import { CommandServer, LineFeed, serveLines } from './command-server.ts';
import { de, recordingTest, type RecordingTest } from './testing/recording-fakes.ts';
import { src } from './testing/test-app.ts';

/** The connections of the app: the program's side is `send`, `hangUp` and what came back in `got`. */
class FakeConnections implements CommandConnections {
  events: CommandEvents | null = null;
  listening = true;
  readonly got = new Map<number, string[]>();
  readonly closed: number[] = [];
  #next = 0;

  listen(events: CommandEvents): Promise<boolean> {
    this.events = events;
    return Promise.resolve(this.listening);
  }
  write(id: number, text: string): Promise<void> {
    this.got.get(id)?.push(text);
    return Promise.resolve();
  }
  close(id: number): Promise<void> {
    this.closed.push(id);
    return Promise.resolve();
  }
  /** A new call of the program that sends `lines`; returns its id. */
  call(...lines: string[]): number {
    const id = this.#next++;
    this.got.set(id, []);
    this.events?.open(id);
    for (const l of lines) this.events?.line(id, l);
    return id;
  }
  send(id: number, line: string): void {
    this.events?.line(id, line);
  }
  hangUp(id: number): void {
    this.events?.closed(id);
  }
  answer(id: number): string[] {
    return this.got.get(id) ?? [];
  }
}

let t: RecordingTest;
let handler: CommandHandler;
let c: FakeConnections;

beforeEach(async () => {
  t = await recordingTest();
  handler = new CommandHandler({ app: t.app.controller, recording: t.recording, texts: () => de });
  c = new FakeConnections();
});

async function add(title: string, artist: string): Promise<void> {
  const r = await t.app.library.importFiles([src(`${title}-${artist}.mp3`, `audio ${title} ${artist}`)]);
  t.app.library.editMetadata((r.imported[0] as Track).id, { title, artist });
}

/** Waits until the call `id` is closed. */
const ended = (id: number) => t.until(() => c.closed.includes(id), `call ${String(id)} closed`);

describe('#140 the connections of the command line', () => {
  it('#140/AK1, AK3, AK19: a request is answered line by line, then the connection closes', async () => {
    const server = await CommandServer.start(c, handler);
    expect(server).not.toBeNull();
    const a = c.call('{"version":1,"command":"play","title":"Solar","artist":"Trio"}');
    await ended(a);
    expect(c.answer(a)).toEqual(['err No title "Solar" by Trio in the library.', 'exit 1']);
    await add('Solar', 'Trio');
    const b = c.call('{"version":1,"command":"play","title":"solar"}');
    await ended(b);
    expect(c.answer(b)).toEqual(['out Playing "Solar" by Trio.', 'exit 0']);
    expect(t.app.player.isPlaying).toBe(true);
    expect(server?.openConnections).toBe(0);
  });

  it('#140/AK14: the line «stop» is Ctrl-C, other lines are not', async () => {
    const server = (await CommandServer.start(c, handler)) as CommandServer;
    const id = c.call('{"version":1,"command":"record","title":"T"}');
    await t.until(() => c.answer(id).length === 1, 'armed');
    expect(c.answer(id)[0]).toMatch(/^out Armed:/);
    expect(server.openConnections).toBe(1);
    c.send(id, 'hello');
    for (let i = 0; i < 10; i++) t.tick();
    await new Promise((r) => setTimeout(r, 5));
    expect(t.recording.phase).toBe('armed');
    c.send(id, ' stop ');
    await ended(id);
    expect(c.answer(id).slice(1)).toEqual(['err Cancelled, nothing was recorded.', 'exit 130']);
    expect(t.app.library.tracks).toEqual([]);
    expect(server.openConnections).toBe(0);
  });

  it('#140/AK14: a program that goes away (closed terminal) counts as Ctrl-C', async () => {
    await CommandServer.start(c, handler);
    const id = c.call('{"version":1,"command":"record"}');
    await t.until(() => t.recording.phase === 'armed', 'armed');
    c.hangUp(id);
    await ended(id);
    expect(t.recording.phase).toBe('idle');
    expect(c.answer(id).at(-1)).toBe(`exit ${String(CliExit.cancelled)}`);
    expect(t.app.library.tracks).toEqual([]);
  });

  it('#140: a request the app does not understand ends with a message and code 2', async () => {
    await CommandServer.start(c, handler);
    const notUnderstood = [
      'err The app did not understand the request; are the app and the command the same version?',
      'exit 2',
    ];
    const a = c.call('not json');
    await ended(a);
    expect(c.answer(a)).toEqual(notUnderstood);
    const b = c.call('{"version":9,"command":"play"}');
    await ended(b);
    expect(c.answer(b)).toEqual(notUnderstood);
    // a program that sends nothing and closes
    const d = c.call();
    c.hangUp(d);
    await ended(d);
    expect(c.answer(d)).toEqual(notUnderstood);
    // lines of a call that is not open are dropped
    c.send(99, 'stop');
    c.hangUp(99);
  });

  it('#140: messages with line breaks become several lines', async () => {
    await CommandServer.start(c, handler);
    await add('Solar', 'Trio');
    await add('Solar', 'Quartet');
    const id = c.call('{"version":1,"command":"play","title":"Solar"}');
    await ended(id);
    const got = c.answer(id);
    expect(got[0]).toBe('err 2 titles match; add --artist to choose one:');
    expect(got).toHaveLength(4);
    expect(got.at(-1)).toBe('exit 1');
  });

  it('#140: an error inside the app ends the call with code 1', async () => {
    const broken = new CommandHandler({ app: t.app.controller, texts: () => de });
    broken.run = () => Promise.reject(new Error('boom'));
    const got: string[] = [];
    let closed = 0;
    const lines = new LineFeed();
    lines.push('{"version":1,"command":"play","title":"x"}');
    await serveLines(
      lines,
      (l) => got.push(l),
      () => {
        closed++;
        return Promise.resolve();
      },
      broken,
    );
    expect(got).toEqual(['err Internal error: Error: boom', 'exit 1']);
    expect(closed).toBe(1);
  });

  it('#60: no command line when the platform cannot listen', async () => {
    c.listening = false;
    expect(await CommandServer.start(c, handler)).toBeNull();
  });
});

describe('#140 LineFeed', () => {
  it('keeps the lines until someone listens; after the end nothing more', () => {
    const f = new LineFeed();
    f.push('a');
    f.push('b');
    f.end();
    f.push('c');
    f.end();
    const seen: string[] = [];
    f.attach({ line: (l) => seen.push(l), end: () => seen.push('<end>') });
    expect(seen).toEqual(['a', 'b', '<end>']);
  });

  it('passes lines straight on once attached; the end once', () => {
    const f = new LineFeed();
    const seen: string[] = [];
    f.attach({ line: (l) => seen.push(l), end: () => seen.push('<end>') });
    f.push('a');
    f.end();
    f.end();
    f.push('b');
    expect(seen).toEqual(['a', '<end>']);
  });
});
