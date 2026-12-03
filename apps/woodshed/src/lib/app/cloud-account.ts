// #54/AK7–AK10 (#175): what the app and the settings «Sync» need of the cloud account (cloud_account.dart). The account
// itself is CloudAccount of @woodshed/sync (#177, M10); `noCloud` serves the demo and the tests: no provider to choose,
// so the settings say that the sync stays off.

/** Something that tells listeners of changes. */
interface Listenable {
  addListener(listener: () => void): void;
  removeListener(listener: () => void): void;
}

export type CloudChoice = 'none' | 'google';

/** The state of the sync engine (SyncStatus of sync_service.dart). */
export type CloudSyncStatus = 'off' | 'idle' | 'syncing' | 'offline' | 'failed' | 'tooNew' | 'foreignLibrary';

/** A backup of the own state at the provider. */
export interface CloudBackup {
  readonly name: string;
  /** When it was written; null if unknown. */
  readonly written: Date | null;
}

/** Used and granted bytes (total null: unlimited). */
export interface CloudSpace {
  readonly used: number;
  readonly total: number | null;
}

/** A folder of the library with the size of its files (AK10). */
export interface FolderSize {
  readonly folder: { readonly id: string; readonly name: string; readonly sync: boolean };
  readonly bytes: number;
}

export interface CloudAccount extends Listenable {
  readonly choice: CloudChoice;
  /** Google Drive can be chosen on this device. */
  readonly googleAvailable: boolean;
  /** #161/AK2: no token store for the sign-in (Linux without libsecret). */
  readonly secretStoreMissing: boolean;
  readonly signedIn: boolean;
  readonly needsSignIn: boolean;
  readonly signingIn: boolean;
  /** Desktop: the first sign-in asks which folders to sync (AK10). */
  readonly needsFolderChoice: boolean;
  readonly status: CloudSyncStatus;
  readonly lastSync: Date | null;
  /** Last sync per device ID. */
  readonly devices: ReadonlyMap<string, Date | null>;
  readonly errors: readonly string[];
  readonly deviceId: string;
  choose(c: CloudChoice): Promise<void>;
  /** True signed in, false failed, null cancelled. */
  signIn(o: { doneText: string }): Promise<boolean | null>;
  cancelSignIn(): void;
  signOut(): Promise<void>;
  syncNow(): Promise<void>;
  backups(): Promise<readonly CloudBackup[]>;
  restore(b: CloudBackup): Promise<boolean>;
  folderSizes(): Promise<readonly FolderSize[]>;
  space(): Promise<CloudSpace | null>;
  confirmFolders(sync: ReadonlyMap<string, boolean>): Promise<void>;
  /** At start, before the first sync: loads the provider only if one was chosen here (#54/AK6). */
  open(): Promise<void>;
  dispose(): void;
}

/** No provider on this device: the sync stays off. */
export const noCloud: CloudAccount = {
  choice: 'none',
  googleAvailable: false,
  secretStoreMissing: false,
  signedIn: false,
  needsSignIn: false,
  signingIn: false,
  needsFolderChoice: false,
  status: 'off',
  lastSync: null,
  devices: new Map(),
  errors: [],
  deviceId: '',
  addListener: () => undefined,
  removeListener: () => undefined,
  choose: () => Promise.resolve(),
  signIn: () => Promise.resolve(false),
  cancelSignIn: () => undefined,
  signOut: () => Promise.resolve(),
  syncNow: () => Promise.resolve(),
  backups: () => Promise.resolve([]),
  restore: () => Promise.resolve(false),
  folderSizes: () => Promise.resolve([]),
  space: () => Promise.resolve(null),
  confirmFolders: () => Promise.resolve(),
  open: () => Promise.resolve(),
  dispose: () => undefined,
};
