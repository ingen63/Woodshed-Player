// #177 (M10): the Google Drive part of the sync, as app/lib/sync/google_sync.dart with google_platform_io.dart and
// google_platform_web.dart (#54), loaded only once Google Drive is chosen on this device (dynamic import, AK6): sign-in,
// GoogleDriveProvider and the engine (CloudSync) together, as the settings see them. The platform parts (HTTP, token
// store, sign-in window, receiver on 127.0.0.1, page) come in as ports.
import { ChangeNotifier, type Library } from '@woodshed/storage';
import { CloudSpace, type CloudBackend, type CloudBackup } from '../cloud-account.ts';
import { CloudSync } from '../sync-engine.ts';
import type { CloudFile } from '../cloud-provider.ts';
import type { SyncService } from '../sync-service.ts';
import {
  googleDesktopClientId,
  googleMacClientId,
  type GoogleAuth,
  type SecretStore,
  type SystemSignIn,
} from './google-auth.ts';
import { DesktopGoogleAuth, type LoopbackReceiver } from './google-auth-desktop.ts';
import { WebGoogleAuth, redirectUriOf } from './google-auth-web.ts';
import { GoogleDriveProvider } from './google-drive-provider.ts';
import type { HttpTransport } from './http-transport.ts';

export interface GoogleBackendOptions {
  readonly auth: GoogleAuth;
  readonly transport: HttpTransport;
  readonly library: Library;
  /** Download every audio file right away (desktop); otherwise only when played (browser cache, #39). */
  readonly eagerDownload: boolean;
}

export class GoogleBackend extends ChangeNotifier implements CloudBackend {
  readonly auth: GoogleAuth;
  readonly provider: GoogleDriveProvider;
  readonly library: Library;
  readonly engine: CloudSync;
  readonly #notify = (): void => this.notifyListeners();

  constructor(o: GoogleBackendOptions) {
    super();
    this.auth = o.auth;
    this.library = o.library;
    this.provider = new GoogleDriveProvider({ transport: o.transport, auth: o.auth });
    this.engine = new CloudSync(this.provider, o.library, { eagerDownload: o.eagerDownload });
    this.auth.addListener(this.#notify);
    this.engine.addListener(this.#notify);
  }

  get sync(): SyncService {
    return this.engine;
  }

  load(): Promise<void> {
    return this.auth.load();
  }

  get signedIn(): boolean {
    return this.auth.signedIn;
  }

  get needsSignIn(): boolean {
    return this.auth.needsSignIn;
  }

  async signIn(o: { doneText: string }): Promise<boolean | null> {
    const result = await this.auth.signIn(o.doneText);
    return result === 'redirected' ? null : result === 'signedIn';
  }

  cancelSignIn(): void {
    this.auth.cancelSignIn();
  }

  /** AK11: no more timers and requests; the tokens are revoked (if reachable) and removed. */
  async signOut(): Promise<void> {
    this.engine.dispose(); // also ends its listeners; a second dispose changes nothing
    await this.auth.signOut();
    this.provider.close();
  }

  get lastSync(): Date | null {
    return this.engine.lastSync;
  }

  get devices(): ReadonlyMap<string, Date | null> {
    return this.engine.devices;
  }

  get errors(): readonly string[] {
    return this.engine.failed.map(
      (t) => `${t.key}: ${t.lastError instanceof Error ? t.lastError.message : String(t.lastError)}`,
    );
  }

  async space(): Promise<CloudSpace | null> {
    const q = await this.provider.quota();
    return new CloudSpace(q.used, q.total);
  }

  /** AK9: the backups of this device (`backup/<device>/state-<n>.json`); unreadable ones are left out. */
  async backups(): Promise<readonly CloudBackup[]> {
    const me = this.library.device.deviceId;
    const out: CloudBackup[] = [];
    for (const e of await this.provider.list(`backup/${me}/`)) {
      const f = await this.provider.get(e.name);
      try {
        // gone in the meantime (null), damaged or newer: not offered
        const d = CloudSync.decodeDevice(CloudSync.deviceName(me), (f as CloudFile).bytes);
        out.push({ name: e.name, written: d.written, state: d.state });
      } catch {
        // left out
      }
    }
    return out;
  }

  override dispose(): void {
    this.engine.dispose();
    this.auth.removeListener(this.#notify);
    super.dispose();
  }
}

export interface DesktopGoogleOptions {
  readonly library: Library;
  /** The token store of the system (keychain, Credential Manager, libsecret). */
  readonly secrets: SecretStore;
  readonly transport: HttpTransport;
  /** Opens a URL in the system browser. */
  readonly openUrl: (url: string) => Promise<void>;
  /** The receiver on 127.0.0.1 (Windows, Linux). */
  readonly loopback?: LoopbackReceiver | undefined;
  /** The sign-in window of the system (macOS). */
  readonly systemSignIn?: SystemSignIn | undefined;
  /** The secret of the desktop client, given at build time; none in the repository. */
  readonly clientSecret?: string | undefined;
}

/** The Google part on the desktop (google_platform_io.dart): on macOS the sign-in window of the system with the client
 *  of type «iOS» (it has no secret, none is sent); elsewhere the system browser with a receiver on 127.0.0.1. Every file
 *  is downloaded right away (eager). */
export function openDesktopGoogle(o: DesktopGoogleOptions): GoogleBackend {
  return new GoogleBackend({
    auth: new DesktopGoogleAuth({
      transport: o.transport,
      secrets: o.secrets,
      openBrowser: o.openUrl,
      loopback: o.loopback,
      systemSignIn: o.systemSignIn,
      clientSecret: o.clientSecret,
      clientId: o.systemSignIn === undefined ? googleDesktopClientId : googleMacClientId,
    }),
    transport: o.transport,
    library: o.library,
    eagerDownload: true,
  });
}

export interface WebGoogleOptions {
  readonly library: Library;
  /** IndexedDB of this origin. */
  readonly store: SecretStore;
  readonly transport: HttpTransport;
  /** `location.origin` and `location.pathname` of the app's page. */
  readonly origin: string;
  readonly pathname: string;
  /** Leaves the page for a URL (`location.assign`). */
  readonly navigate: (url: string) => void;
  /** Something plays: no redirect now. */
  readonly playing: () => boolean;
  /** Google's answer taken from the address at start (`takeStartAnswer`). */
  readonly fragment?: string | undefined;
}

/** The Google part in the browser (google_platform_web.dart): sign-in by redirect, token in IndexedDB. Audio is loaded
 *  only when played (cache, #39). */
export function openWebGoogle(o: WebGoogleOptions): GoogleBackend {
  return new GoogleBackend({
    auth: new WebGoogleAuth({
      transport: o.transport,
      store: o.store,
      redirectUri: redirectUriOf(o.origin, o.pathname),
      navigate: o.navigate,
      playing: o.playing,
      fragment: o.fragment,
    }),
    transport: o.transport,
    library: o.library,
    eagerDownload: false,
  });
}
