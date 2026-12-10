// #170 (docs/UMBAUPLAN-TAURI.md, M3): @woodshed/audio-web, the audio core in the browser: the TypeScript
// interface AudioCore (shared with tauri-audio, R-A2) and its WASM implementation over the AudioWorklet and
// the workers in ../wasm/.
export const packageName = '@woodshed/audio-web';

export type { AudioCore, MetronomeBackend, SequencerBackend } from './audio-core.ts';
export { setAudioSessionType, type AudioSessionType } from './audio-session.ts';
export { Rpc, type Endpoint } from './rpc.ts';
export {
  packSeqEvents,
  TRIM_MIN_SECONDS,
  WpCode,
  WpRecArming,
  WpRecCode,
  WpRecGate,
  WpRecSource,
  WpSampleRate,
  WpSeq,
  WpSeqCurve,
  type SeqEvent,
  type SeqRamp,
  type SeqTiming,
  type Trimmed,
  type Waveform,
} from './types.ts';
export { WaveformSummary } from './waveform-summary.ts';
export {
  browserEnv,
  supportedContext,
  WebAudioCore,
  type CoreContext,
  type CoreNode,
  type DecodedAudio,
  type FileBytes,
  type WebAudioEnv,
  type WebCoreState,
} from './web-audio-core.ts';
export {
  browserRecorderEnv,
  MICROPHONE_CONSTRAINTS,
  RECORDING_CHANNELS,
  RECORDINGS_FOLDER,
  WebRecorder,
  type MicNode,
  type MicrophoneProblem,
  type MicStream,
  type RecorderEnv,
  type RecordingStatus,
  type SourceNode,
  type TakeOptions,
  type TakeResult,
} from './web-recorder.ts';
