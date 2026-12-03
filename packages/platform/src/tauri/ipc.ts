// #172: the IPC of Tauri as the platform needs it; tauriIpc() is the real one, the tests pass a stand-in. The commands
// are those of the app (apps/woodshed/src-tauri/src/platform.rs).
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

/** Arguments of a command: named values, or the bytes of a binary request (BP3). */
export type InvokeArgs = Record<string, unknown> | Uint8Array;

export interface Ipc {
  invoke(cmd: string, args?: InvokeArgs, headers?: Record<string, string>): Promise<unknown>;
}

export function tauriIpc(): Ipc {
  return { invoke: (cmd, args, headers) => invoke(cmd, args, headers ? { headers } : undefined) };
}

/** Hears the events of the app named `event` (their payload); the promise gives the function that stops it. */
export type Listen = (event: string, handler: (payload: unknown) => void) => Promise<() => void>;

export function tauriListen(): Listen {
  return (event, handler) => listen(event, (e) => handler(e.payload));
}

/** The binary answer of `files_read` and `read_picked`: a first byte 1 and the contents, or 0 if missing. */
export function parseFound(data: ArrayBuffer): Uint8Array | null {
  const bytes = new Uint8Array(data);
  return bytes[0] === 1 ? bytes.subarray(1) : null;
}
