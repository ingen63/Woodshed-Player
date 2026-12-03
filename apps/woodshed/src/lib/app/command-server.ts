// #140 (#176, BP7): the connections of the command line, as serveLines of app/lib/app/command_server.dart and
// ChannelCommandServer of command_channel.dart. The desktop app hands each call of the program to the page
// (CommandConnections of @woodshed/platform); each one is served line by line here and answered by CommandHandler.
import type { CommandConnections } from '@woodshed/platform';
import { CliExit, type CommandHandler, type CommandOutput, parseRequest } from './command-line.ts';

/** The lines of one call; it may end before anyone listens. */
export class LineFeed {
  readonly #buffer: string[] = [];
  #ended = false;
  #sink: { line(text: string): void; end(): void } | null = null;

  push(text: string): void {
    if (this.#ended) return;
    if (this.#sink === null) this.#buffer.push(text);
    else this.#sink.line(text);
  }

  end(): void {
    if (this.#ended) return;
    this.#ended = true;
    this.#sink?.end();
  }

  attach(sink: { line(text: string): void; end(): void }): void {
    this.#sink = sink;
    for (const text of this.#buffer.splice(0)) sink.line(text);
    if (this.#ended) sink.end();
  }
}

/** Lines to the client: `out` and `err` with one line each, newlines split. */
function lineOutput(line: (text: string) => void): CommandOutput {
  return {
    out: (text) => text.split('\n').forEach((l) => line(`out ${l}`)),
    err: (text) => text.split('\n').forEach((l) => line(`err ${l}`)),
  };
}

/** One call of the command line: reads the request from `lines`, answers with `write` (one line each, without the
 *  newline) and finally `close`s. A `stop` line after the request is Ctrl-C; the end of `lines` means the program
 *  went away. */
export async function serveLines(
  lines: LineFeed,
  write: (line: string) => void,
  close: () => Promise<void>,
  handler: CommandHandler,
): Promise<void> {
  let requested = false;
  let answer: (line: string | null) => void = () => undefined;
  const request = new Promise<string | null>((r) => (answer = r));
  let interrupted: () => void = () => undefined;
  const interrupt = new Promise<void>((r) => (interrupted = r));
  const first = (line: string | null): void => {
    requested = true;
    answer(line);
  };
  lines.attach({
    line: (text) => {
      if (!requested) first(text);
      else if (text.trim() === 'stop') interrupted();
    },
    // the program went away (closed, or the connection broke): no request (a second answer is ignored), or Ctrl-C
    end: () => {
      first(null);
      interrupted();
    },
  });
  const out = lineOutput(write);
  let code: number = CliExit.usage;
  try {
    const r = parseRequest(parseJson(await request));
    if (r === null) out.err('The app did not understand the request; are the app and the command the same version?');
    else code = await handler.run(r, out, interrupt);
  } catch (e) {
    out.err(`Internal error: ${String(e)}`);
    code = CliExit.failed;
  }
  write(`exit ${String(code)}`);
  await close();
}

/** The JSON of a line; null for none or no JSON. */
// Stryker disable BlockStatement: an empty catch gives undefined, which is no request either
function parseJson(line: string | null): unknown {
  try {
    return JSON.parse(String(line));
  } catch {
    return null;
  }
}
// Stryker restore BlockStatement

/** #140: the command line of the app over the connections of the platform. */
export class CommandServer {
  readonly #connections: CommandConnections;
  readonly #handler: CommandHandler;
  readonly #open = new Map<number, LineFeed>();

  private constructor(connections: CommandConnections, handler: CommandHandler) {
    this.#connections = connections;
    this.#handler = handler;
  }

  /** Listens for the program; null if the platform cannot (the app works without it). */
  static async start(connections: CommandConnections, handler: CommandHandler): Promise<CommandServer | null> {
    const s = new CommandServer(connections, handler);
    const listening = await connections.listen({
      open: (id) => s.#opened(id),
      line: (id, text) => s.#open.get(id)?.push(text),
      closed: (id) => s.#closed(id),
    });
    return listening ? s : null;
  }

  /** Connections that are open now. */
  get openConnections(): number {
    return this.#open.size;
  }

  #opened(id: number): void {
    const lines = new LineFeed();
    this.#open.set(id, lines);
    void serveLines(
      lines,
      (text) => void this.#connections.write(id, text),
      async () => {
        this.#open.delete(id);
        await this.#connections.close(id);
      },
      this.#handler,
    );
  }

  #closed(id: number): void {
    this.#open.get(id)?.end();
  }
}
