// #177 (M10): what the app sees of the sync, as app/lib/sync/sync_service.dart (#37). Without an account the app uses
// `noSync` (apps/woodshed/src/lib/app/app-controller.ts): it sends nothing and loads no provider (#37/AK2).
import type { Track } from '@woodshed/storage';

export type SyncStatus =
  /** No account: everything stays on this device. */
  | 'off'
  | 'idle'
  | 'syncing'
  /** No connection; the changes wait and are sent later. */
  | 'offline'
  /** Some files failed several times and are no longer retried on their own. */
  | 'failed'
  /** The cloud holds a newer format than this app writes; nothing is written. */
  | 'tooNew'
  /** A source holds another library (`format.json`, #53/AK9); it is neither merged nor written. */
  | 'foreignLibrary';

export interface SyncService {
  readonly status: SyncStatus;
  /** The app was started (library loaded). */
  start(): Promise<void>;
  /** The app came back to the foreground. */
  resumed(): void;
  /** The library saved a change; syncs after a short delay, several changes together. */
  localChanged(): void;
  /** Syncs now, also retrying files that gave up (button «Sync now», #40). */
  syncNow(): Promise<void>;
  /** The audio file of the track is in the cloud (as far as the last sync knows). */
  inCloud(trackId: string): boolean;
  /** Loads the audio file of a track that is not on this device from the cloud; false if it is not there or the
   *  download failed. */
  fetchAudio(track: Track): Promise<boolean>;
  /** Hears every change of the status; returns how to stop. */
  listen(onChange: () => void): () => void;
  /** Stops timers and requests. */
  dispose(): void;
}
