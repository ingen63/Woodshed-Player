// #175: dialogs and menus of the views, as showDialog and MenuAnchor in Flutter: a view asks, the host
// (ui/Overlays.svelte) draws the open one and gives the answer back.
import type { Track } from '@woodshed/storage';
import type { CloudBackup } from '../app/cloud-account.ts';
import type { ValueNotifier } from '../app/value-notifier.ts';
import type { ExportState } from './export-flow.ts';
import type { HelpTopics } from './help.ts';
import type { IconName } from './icons.ts';

/** The dialogs of the library and the player. */
export type DialogSpec =
  | { kind: 'message'; text: string }
  | { kind: 'confirm'; title: string; text: string; action: string }
  | { kind: 'name'; title: string; initial: string }
  | { kind: 'editTrack'; track: Track }
  | { kind: 'trim'; trackId: string }
  | { kind: 'exportProgress'; titles: readonly string[]; state: ValueNotifier<ExportState>; cancel: () => void }
  | { kind: 'exportResult'; lines: readonly string[] }
  | { kind: 'syncSettings' }
  | { kind: 'syncRestore' }
  | { kind: 'syncFolders' }
  | { kind: 'held'; names: readonly string[] }
  | { kind: 'help'; topics: HelpTopics }
  | { kind: 'shortcuts' }
  | { kind: 'about' };

/** Dialogs that neither Escape nor a click beside them closes (barrierDismissible: false). */
export const heldDialogs: ReadonlySet<DialogSpec['kind']> = new Set(['exportProgress', 'syncFolders']);

/** What each dialog answers; null: cancelled. */
export interface DialogAnswer {
  message: true;
  confirm: true;
  name: string;
  editTrack: { title: string; artist: string };
  trim: true;
  exportProgress: true;
  exportResult: true;
  syncSettings: true;
  syncRestore: CloudBackup;
  syncFolders: true;
  /** #107: true keep, false remove (null: later). */
  held: boolean;
  help: true;
  shortcuts: true;
  about: true;
}

export interface OpenDialog {
  readonly spec: DialogSpec;
  close(answer: unknown): void;
}

/** One entry of a menu. */
export interface MenuItem {
  /** `data-testid` of the entry (the Key of the Flutter app). */
  readonly id?: string;
  readonly label: string;
  /** Second, smaller line (e.g. why the entry is off). */
  readonly hint?: string;
  readonly icon?: IconName;
  readonly disabled?: boolean;
  /** A check box entry: on or off. */
  readonly checked?: boolean;
  readonly onSelect?: () => void;
  readonly children?: readonly MenuEntry[];
}
export type MenuEntry = MenuItem | 'divider';

export interface OpenMenu {
  readonly items: readonly MenuEntry[];
  readonly x: number;
  readonly y: number;
}

export class Overlays {
  // raw: the dialogs are compared by identity when they close (a deep proxy would never equal the original)
  dialogs = $state.raw<OpenDialog[]>([]);
  menu = $state.raw<OpenMenu | null>(null);

  /** Shows `spec` and waits for the answer (null: cancelled). */
  ask<S extends DialogSpec>(spec: S): Promise<DialogAnswer[S['kind']] | null> {
    return new Promise((resolve) => {
      const d: OpenDialog = {
        spec,
        close: (answer) => {
          this.dialogs = this.dialogs.filter((x) => x !== d);
          resolve(answer as DialogAnswer[S['kind']] | null);
        },
      };
      this.dialogs = [...this.dialogs, d];
    });
  }

  /** Shows `spec` until the returned function closes it (a dialog that waits for work, not for an answer). */
  show(spec: DialogSpec): () => void {
    const d: OpenDialog = {
      spec,
      close: () => {
        this.dialogs = this.dialogs.filter((x) => x !== d);
      },
    };
    this.dialogs = [...this.dialogs, d];
    return () => d.close(null);
  }

  /** Asks for a confirmation; true only for the action. */
  async confirm(title: string, text: string, action: string): Promise<boolean> {
    return (await this.ask({ kind: 'confirm', title, text, action })) === true;
  }

  /** #107: keep (true) or remove (false) the held tracks and folders; null for «Later» or closed. */
  askHeld(names: readonly string[]): Promise<boolean | null> {
    return this.ask({ kind: 'held', names });
  }

  /** Asks for a name; null when cancelled. */
  askName(title: string, initial = ''): Promise<string | null> {
    return this.ask({ kind: 'name', title, initial });
  }

  openMenu(items: readonly MenuEntry[], x: number, y: number): void {
    this.menu = { items, x, y };
  }

  closeMenu(): void {
    this.menu = null;
  }
}
