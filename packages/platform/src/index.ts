// #172 (docs/UMBAUPLAN-TAURI.md, M5): @woodshed/platform, the interface of the app to the place it runs in, with the
// implementations for the browser (browser/) and for Tauri (tauri/).
export type {
  Appearance,
  BuildInfo,
  CommandConnections,
  CommandEvents,
  ExportFolder,
  FileDragEvent,
  FileStore,
  MediaSessionApi,
  MenuCommand,
  Platform,
  Point,
  SecretStore,
  StorageInfo,
  WakeLockApi,
  WakeLockHandle,
} from './types.ts';
export { MediaAction } from './types.ts';
export { APP_NAME, parseBuildInfo, windowTitle } from './build-info.ts';
export { isIosBrowser, wantsInstallHint } from './install-hint.ts';
export { sameDropTarget, type FileDropTarget } from './file-drop.ts';
export { sha256Hex } from './sha256.ts';
export { MemoryFileStore, MemorySecretStore } from './memory.ts';
export { OPFS_DIR, OpfsFileStore } from './browser/opfs-file-store.ts';
export { IDB_DATABASE, IDB_STORE, IdbSecretStore } from './browser/idb-secret-store.ts';
export { WebMediaSession } from './browser/media-session.ts';
export { WebWakeLock } from './browser/wake-lock.ts';
export { BrowserPlatform, RECORDINGS } from './browser/browser-platform.ts';
export { tauriIpc, tauriListen, type Ipc, type Listen } from './tauri/ipc.ts';
export { TauriFileStore } from './tauri/tauri-file-store.ts';
export { TauriSecretStore } from './tauri/tauri-secret-store.ts';
export { TauriPlatform } from './tauri/tauri-platform.ts';
export { TauriExportFolder } from './tauri/tauri-export-folder.ts';
export { CLI_EVENTS, TauriCommandConnections } from './tauri/tauri-command-connections.ts';
export {
  TauriLoopbackReceiver,
  TauriSystemSignIn,
  type TauriLoopbackRequest,
  type TauriLoopbackServer,
} from './tauri/tauri-sign-in.ts';

export const packageName = '@woodshed/platform';
