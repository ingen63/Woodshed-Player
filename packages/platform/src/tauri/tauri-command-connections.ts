// #140 (#176, BP7): the connections of the command line in the desktop app. The app listens on a local Unix domain
// socket (src-tauri/src/cli.rs, never TCP, never the network) and hands every connection to the page with the events
// below, as the channel «woodshed/commands» of the Flutter app on Windows (command_channel.dart).
import type { CommandConnections, CommandEvents } from '../types.ts';
import type { Ipc, Listen } from './ipc.ts';

/** Events of src-tauri/src/cli.rs. */
export const CLI_EVENTS = { open: 'cli-open', line: 'cli-line', closed: 'cli-closed' } as const;

export class TauriCommandConnections implements CommandConnections {
  readonly #ipc: Ipc;
  readonly #listen: Listen;

  constructor(ipc: Ipc, listen: Listen) {
    this.#ipc = ipc;
    this.#listen = listen;
  }

  /** The events are heard before the app opens the socket, so no connection goes unseen. */
  async listen(events: CommandEvents): Promise<boolean> {
    await Promise.all([
      this.#listen(CLI_EVENTS.open, (id) => {
        if (typeof id === 'number') events.open(id);
      }),
      this.#listen(CLI_EVENTS.line, (p) => {
        const { id, text } = (p ?? {}) as { id?: unknown; text?: unknown };
        if (typeof id === 'number' && typeof text === 'string') events.line(id, text);
      }),
      this.#listen(CLI_EVENTS.closed, (id) => {
        if (typeof id === 'number') events.closed(id);
      }),
    ]);
    try {
      return (await this.#ipc.invoke('cli_listen')) === true;
    } catch {
      return false;
    }
  }

  /** A program that went away is no error. */
  async write(id: number, text: string): Promise<void> {
    await this.#ipc.invoke('cli_write', { id, text }).catch(() => undefined);
  }

  async close(id: number): Promise<void> {
    await this.#ipc.invoke('cli_close', { id }).catch(() => undefined);
  }
}
