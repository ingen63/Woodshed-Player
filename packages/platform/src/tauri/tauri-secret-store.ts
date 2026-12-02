// #172/AK3: the token store of the system (keychain, Credential Manager, Secret Service) through the commands of the
// app (src/secrets.rs), with the entries of the Flutter app.
import type { SecretStore } from '../types.ts';
import type { Ipc } from './ipc.ts';

export class TauriSecretStore implements SecretStore {
  readonly #ipc: Ipc;

  constructor(ipc: Ipc) {
    this.#ipc = ipc;
  }

  /** #161/AK2: whether the store can be used here (false on Linux without a Secret Service). */
  async available(): Promise<boolean> {
    try {
      return (await this.#ipc.invoke('secret_available')) as boolean;
    } catch {
      return false;
    }
  }

  async read(key: string): Promise<string | null> {
    return (await this.#ipc.invoke('secret_read', { key })) as string | null;
  }

  async write(key: string, value: string): Promise<void> {
    await this.#ipc.invoke('secret_write', { key, value });
  }

  async delete(key: string): Promise<void> {
    await this.#ipc.invoke('secret_delete', { key });
  }
}
