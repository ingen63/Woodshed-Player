// #171 (docs/UMBAUPLAN-TAURI.md, M4): @woodshed/tauri-audio, the native audio core in the desktop app: the
// AudioCore of @woodshed/audio-web over the commands of the Tauri plugin (Rust in ../src).
export const packageName = '@woodshed/tauri-audio';

export { PLUGIN, tauriIpc, type InvokeArgs, type TauriIpc } from './ipc.ts';
export { parseTrimmed, parseWaveform, TauriAudioCore, type CoreState, type RecState } from './tauri-audio-core.ts';
export {
  TauriRecorder,
  type TauriArmed,
  type TauriInputChoice,
  type TauriInputDevice,
  type TauriRecordingError,
} from './tauri-recorder.ts';
export { MP3_KBPS, mp3Available, tauriMp3Encode } from './tauri-mp3.ts';
