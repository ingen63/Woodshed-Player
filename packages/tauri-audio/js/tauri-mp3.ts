// #141 (#176): the MP3 encoder of the native core (LAME, Mac) for the export, as WpMp3.export of the Flutter plugin: the
// plugin command `mp3_export` encodes a file into another and reports the progress over a Channel; `mp3_cancel` stops
// it after the current block. The result is a WpCode, as the Flutter app's encoder gives it.
import { WpCode } from '@woodshed/audio-web';
import type { TauriIpc } from './ipc.ts';

/** 192 kbit/s, as the export of the Flutter app (#141/AK10). */
export const MP3_KBPS = 192;

/** The code of a rejected command; a failed IPC call itself counts as an invalid argument (TauriAudioCore). */
function codeOf(error: unknown): number {
  return typeof error === 'number' && error < 0 ? error : WpCode.invalidArgument;
}

/** Whether the app has its LAME (the Mac app brings it, #141/AK16). */
export async function mp3Available(ipc: TauriIpc): Promise<boolean> {
  try {
    return (await ipc.invoke('mp3_available')) === true;
  } catch {
    return false;
  }
}

/** Encodes `input` to the MP3 frames in `output`; resolves with a WpCode. */
export function tauriMp3Encode(
  ipc: TauriIpc,
): (
  input: string,
  output: string,
  o: { cancel: Promise<void>; onProgress: (fraction: number) => void },
) => Promise<number> {
  return async (input, output, o) => {
    let running = true;
    void o.cancel.then(() => {
      if (running) void ipc.invoke('mp3_cancel').catch(() => undefined);
    });
    const onProgress = ipc.channel((m) => {
      if (typeof m === 'number') o.onProgress(m);
    });
    try {
      await ipc.invoke('mp3_export', { input, output, kbps: MP3_KBPS, onProgress });
      return WpCode.ok;
    } catch (e) {
      return codeOf(e);
    } finally {
      running = false;
    }
  };
}
