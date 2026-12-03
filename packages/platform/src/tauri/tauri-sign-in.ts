// #54/AK1, #161 (#177, M10): the cloud sign-in of the desktop app through its commands: the sign-in window of the system
// on macOS (src-tauri/src/web_auth.rs, ASWebAuthenticationSession) and the receiver on 127.0.0.1 for the system browser
// on Windows and Linux (src-tauri/src/loopback.rs). They fit SystemSignIn and LoopbackReceiver of @woodshed/sync/google.
import type { Ipc } from './ipc.ts';

/** The sign-in window of the system (macOS). */
export class TauriSystemSignIn {
  readonly #ipc: Ipc;

  constructor(ipc: Ipc) {
    this.#ipc = ipc;
  }

  /** Opens `url` and waits for the redirect to `callbackScheme`: the full redirect URL, null if the window was closed. */
  async authenticate(url: string, callbackScheme: string): Promise<string | null> {
    return (await this.#ipc.invoke('web_auth_start', { url, scheme: callbackScheme })) as string | null;
  }

  async cancel(): Promise<void> {
    await this.#ipc.invoke('web_auth_cancel');
  }
}

/** A request of the browser to the receiver. */
export interface TauriLoopbackRequest {
  readonly target: string;
  respond(status: number, html: string): Promise<void>;
}

/** The open receiver: its port and its requests one by one (null once closed). */
export interface TauriLoopbackServer {
  readonly port: number;
  next(): Promise<TauriLoopbackRequest | null>;
  close(): Promise<void>;
}

/** The receiver on a free port of 127.0.0.1 (Windows, Linux). */
export class TauriLoopbackReceiver {
  readonly #ipc: Ipc;

  constructor(ipc: Ipc) {
    this.#ipc = ipc;
  }

  async start(): Promise<TauriLoopbackServer> {
    const ipc = this.#ipc;
    const port = (await ipc.invoke('loopback_open')) as number;
    return {
      port,
      async next() {
        const r = (await ipc.invoke('loopback_next')) as { id: number; target: string } | null;
        if (r === null) return null;
        return {
          target: r.target,
          respond: async (status, html) => {
            await ipc.invoke('loopback_respond', { id: r.id, status, html });
          },
        };
      },
      async close() {
        await ipc.invoke('loopback_close');
      },
    };
  }
}
