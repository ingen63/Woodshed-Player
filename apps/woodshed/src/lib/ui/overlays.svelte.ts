// #175: dialogs and menus of the views, as showDialog and MenuAnchor in Flutter: a view asks, the host
// (ui/Overlays.svelte) draws the open one and gives the answer back.
import type { Track } from '@woodshed/storage';
import type { IconName } from './icons.ts';

/** The dialogs of the library and the player. */
export type DialogSpec =
  | { kind: 'message'; text: string }
  | { kind: 'confirm'; title: string; text: string; action: string }
  | { kind: 'name'; title: string; initial: string }
  | { kind: 'editTrack'; track: Track }
  | { kind: 'trim'; trackId: string };

/** What each dialog answers; null: cancelled. */
export interface DialogAnswer {
  message: true;
  confirm: true;
  name: string;
  editTrack: { title: string; artist: string };
  trim: true;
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
  dialogs = $state<OpenDialog[]>([]);
  menu = $state<OpenMenu | null>(null);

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

  /** Asks for a confirmation; true only for the action. */
  async confirm(title: string, text: string, action: string): Promise<boolean> {
    return (await this.ask({ kind: 'confirm', title, text, action })) === true;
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
