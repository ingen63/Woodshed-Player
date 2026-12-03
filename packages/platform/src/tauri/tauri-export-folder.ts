// #141 (#176): the folder of an export in the desktop app, through the commands of src-tauri/src/export.rs (only a
// folder picked with `pickFolder`). Contents travel as raw bytes (BP3); the path of a write goes in the header `x-path`.
import type { ExportFolder } from '../types.ts';
import type { Ipc } from './ipc.ts';

export class TauriExportFolder implements ExportFolder {
  readonly #ipc: Ipc;
  readonly caseInsensitive: boolean;

  /** `caseInsensitive`: the file system of macOS and Windows. */
  constructor(ipc: Ipc, caseInsensitive: boolean) {
    this.#ipc = ipc;
    this.caseInsensitive = caseInsensitive;
  }

  async list(folder: string): Promise<string[]> {
    return (await this.#ipc.invoke('export_list', { folder })) as string[];
  }

  async read(path: string): Promise<Uint8Array> {
    return new Uint8Array((await this.#ipc.invoke('export_read', { path })) as ArrayBuffer);
  }

  async write(path: string, bytes: Uint8Array): Promise<void> {
    await this.#ipc.invoke('export_write', bytes, { 'x-path': encodeURIComponent(path) });
  }

  async remove(path: string): Promise<void> {
    await this.#ipc.invoke('export_remove', { path });
  }
}
