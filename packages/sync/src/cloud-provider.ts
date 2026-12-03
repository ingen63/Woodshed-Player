// #177 (M10): interface to a storage, as app/lib/sync/cloud_provider.dart (#37, #53): the sync engine knows no provider,
// only these five calls. Google Drive (#54) and later the direct connection (#56); tests use the InMemoryProvider.
// All names are relative to the app's own folder at the provider and separated by «/» («devices/<id>.json»,
// «audio/<hash>.mp3»).

/** One stored file: name, version tag (ETag / rev) and size in bytes. */
export interface CloudEntry {
  readonly name: string;
  readonly version: string;
  readonly size: number;
}

/** Contents of a file with the version tag they belong to. */
export interface CloudFile {
  readonly bytes: Uint8Array;
  readonly version: string;
}

/** Storage used and granted at the provider; `total` is null if unlimited or unknown. */
export interface CloudQuota {
  readonly used: number;
  readonly total: number | null;
}

/** No connection (offline, server not reachable): the engine stops this sync and tries again later. */
export class CloudOffline extends Error {
  readonly detail: string;
  constructor(detail = '') {
    super(`CloudOffline(${detail})`);
    this.name = 'CloudOffline';
    this.detail = detail;
  }
}

/** The sign-in at the provider is missing, expired or was revoked (#54/AK5): the engine waits as when offline and
 *  makes no request; the app asks the user to sign in again, never during playback. */
export class CloudSignInRequired extends CloudOffline {
  constructor(detail = '') {
    super(detail);
    this.message = `CloudSignInRequired(${detail})`;
    this.name = 'CloudSignInRequired';
  }
}

/** A conditional `put` failed: the file changed (or appeared) in the meantime. */
export class VersionConflict extends Error {
  readonly file: string;
  constructor(file: string) {
    super(`VersionConflict(${file})`);
    this.name = 'VersionConflict';
    this.file = file;
  }
}

/** Any other failure of a single request (aborted upload, server error); the engine retries the task. */
export class CloudError extends Error {
  readonly detail: string;
  constructor(detail: string) {
    super(`CloudError(${detail})`);
    this.name = 'CloudError';
    this.detail = detail;
  }
}

/** Conditions of a `put`. */
export interface PutOptions {
  /** Only if the stored version is still this one. */
  readonly ifVersion?: string | null;
  /** Only if there is no such file yet. */
  readonly ifAbsent?: boolean;
}

export interface CloudProvider {
  /** Files whose name starts with `prefix`. */
  list(prefix: string): Promise<CloudEntry[]>;

  /** Contents and version, or null if the file is missing. */
  get(name: string): Promise<CloudFile | null>;

  /** Writes the whole file and returns its new version. With `ifVersion` only if the stored version is still that one,
   *  with `ifAbsent` only if there is no such file yet; otherwise throws VersionConflict. An aborted upload leaves the
   *  previous contents (or nothing). Since #53 the sync engine never writes conditionally (one file per device), so a
   *  storage without versions may refuse both conditions. */
  put(name: string, bytes: Uint8Array, options?: PutOptions): Promise<string>;

  /** Deletes the file if it exists. */
  delete(name: string): Promise<void>;

  quota(): Promise<CloudQuota>;
}
