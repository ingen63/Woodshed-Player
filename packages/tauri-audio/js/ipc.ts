// #171: the IPC of Tauri as TauriAudioCore needs it; tauriIpc() is the real one, the tests pass a stand-in.
import { Channel, invoke } from '@tauri-apps/api/core';

/** Arguments of a command: named values, or the bytes of a binary request (BP3). */
export type InvokeArgs = Record<string, unknown> | Uint8Array;

export interface TauriIpc {
  /** Calls the command `plugin:audio|<cmd>`; rejects with the code of the core (< 0). */
  invoke(cmd: string, args?: InvokeArgs, headers?: Record<string, string>): Promise<unknown>;
  /** A Channel to pass to a command; `onMessage` gets what the plugin sends over it. */
  channel(onMessage: (message: unknown) => void): unknown;
}

/** Name of the plugin (src/lib.rs, PLUGIN_NAME). */
export const PLUGIN = 'audio';

export function tauriIpc(): TauriIpc {
  return {
    invoke: (cmd, args, headers) => invoke(`plugin:${PLUGIN}|${cmd}`, args, headers ? { headers } : undefined),
    channel: (onMessage) => {
      const channel = new Channel<unknown>();
      channel.onmessage = onMessage;
      return channel;
    },
  };
}
