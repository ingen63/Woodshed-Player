// #175: the glue between the views and the app: dialogs and menus (Overlays), the keyboard presence, opening the
// help (#148), the fill of the sliders and the cloud account without a provider.
import { translator } from '@woodshed/i18n';
import { describe, expect, it, vi } from 'vitest';
import { noCloud } from '../app/cloud-account.ts';
import { type FakeFiles, loadedApp } from '../app/testing/test-app.ts';
import type { AppContext } from './app-context.ts';
import { openHelp, openShortcuts } from './help-open.ts';
import { icons } from './icons.ts';
import { KeyboardPresence } from './keyboard.svelte.ts';
import { heldDialogs, Overlays } from './overlays.svelte.ts';
import { rangeFill } from './range-fill.ts';

describe('#175 Overlays', () => {
  it('ask shows a dialog until it is closed with the answer; several stay in order', async () => {
    const o = new Overlays();
    expect(o.dialogs).toEqual([]);
    const first = o.ask({ kind: 'message', text: 'one' });
    const second = o.ask({ kind: 'name', title: 't', initial: '' });
    expect(o.dialogs.map((d) => d.spec)).toEqual([
      { kind: 'message', text: 'one' },
      { kind: 'name', title: 't', initial: '' },
    ]);
    o.dialogs[1]?.close('x');
    expect(await second).toBe('x');
    expect(o.dialogs.map((d) => d.spec.kind)).toEqual(['message']);
    o.dialogs[0]?.close(null);
    expect(await first).toBeNull();
    expect(o.dialogs).toEqual([]);
  });

  it('show keeps a dialog until the returned function closes it', () => {
    const o = new Overlays();
    o.show({ kind: 'about' });
    const close = o.show({ kind: 'shortcuts' });
    expect(o.dialogs.map((d) => d.spec.kind)).toEqual(['about', 'shortcuts']);
    close();
    expect(o.dialogs.map((d) => d.spec.kind)).toEqual(['about']);
    o.dialogs[0]?.close(null);
    expect(o.dialogs).toEqual([]);
  });

  it('confirm is true only for the action; askName asks with the initial name', async () => {
    const o = new Overlays();
    const yes = o.confirm('T', 'X', 'A');
    expect(o.dialogs[0]?.spec).toEqual({ kind: 'confirm', title: 'T', text: 'X', action: 'A' });
    o.dialogs[0]?.close(true);
    expect(await yes).toBe(true);
    const no = o.confirm('T', 'X', 'A');
    o.dialogs[0]?.close(null);
    expect(await no).toBe(false);
    const other = o.confirm('T', 'X', 'A');
    o.dialogs[0]?.close('true');
    expect(await other).toBe(false);
    const name = o.askName('N');
    expect(o.dialogs[0]?.spec).toEqual({ kind: 'name', title: 'N', initial: '' });
    o.dialogs[0]?.close('n');
    expect(await name).toBe('n');
    void o.askName('N', 'old');
    expect(o.dialogs[0]?.spec).toEqual({ kind: 'name', title: 'N', initial: 'old' });
  });

  it('#107/AK2, AK3, AK5: the question about held entries answers keep, remove or later', async () => {
    const o = new Overlays();
    for (const answer of [true, false, null]) {
      const asked = o.askHeld(['x', 'y']);
      expect(o.dialogs[0]?.spec).toEqual({ kind: 'held', names: ['x', 'y'] });
      o.dialogs[0]?.close(answer);
      expect(await asked).toBe(answer);
    }
  });

  it('opens and closes a menu at a position', () => {
    const o = new Overlays();
    expect(o.menu).toBeNull();
    o.openMenu(['divider'], 3, 4);
    expect(o.menu).toEqual({ items: ['divider'], x: 3, y: 4 });
    o.closeMenu();
    expect(o.menu).toBeNull();
  });

  it('only the export progress and the folder choice are held', () => {
    expect([...heldDialogs]).toEqual(['exportProgress', 'syncFolders']);
  });
});

describe('#175 (#148) KeyboardPresence', () => {
  it('desktop platforms always have a keyboard, touch platforms once a key was pressed', () => {
    for (const p of ['mac', 'windows', 'linux'] as const) expect(new KeyboardPresence(p).available).toBe(true);
    for (const p of ['ios', 'android'] as const) {
      const k = new KeyboardPresence(p);
      expect(k.available).toBe(false);
      k.keyPressed();
      expect(k.available).toBe(true);
      expect(new KeyboardPresence(p, true).available).toBe(true);
    }
  });
});

describe('#148 opening the help and the shortcuts', () => {
  async function context(o: Partial<AppContext> = {}): Promise<AppContext> {
    const a = await loadedApp();
    return {
      c: a.controller,
      l: translator('en'),
      platform: 'mac',
      hint: 'desktop',
      keyboard: new KeyboardPresence('mac'),
      overlays: new Overlays(),
      cacheControls: false,
      artworkUrl: () => null,
      installHint: false,
      recording: null,
      practiceRecording: null,
      ...o,
    } as AppContext;
  }
  const topicsOf = (ctx: AppContext): unknown => {
    const d = ctx.overlays.dialogs[0]?.spec;
    return d?.kind === 'help' ? d.topics : d;
  };

  it('#148/AK13 the help gets the topics of the platform', async () => {
    const ctx = await context();
    void openHelp(ctx);
    await vi.waitFor(() => expect(ctx.overlays.dialogs).toHaveLength(1));
    expect(topicsOf(ctx)).toEqual({ recording: false, export: false, commandLine: false, web: false, keyboard: true });

    const rec = {} as NonNullable<AppContext['recording']>;
    const web = await context({
      hint: 'browser',
      platform: 'ios',
      keyboard: new KeyboardPresence('ios'),
      recording: rec,
    });
    void openHelp(web);
    await vi.waitFor(() => expect(web.overlays.dialogs).toHaveLength(1));
    expect(topicsOf(web)).toEqual({ recording: true, export: false, commandLine: false, web: true, keyboard: false });

    const practice = {} as NonNullable<AppContext['practiceRecording']>;
    const mac = await context({ practiceRecording: practice });
    (mac.c.files as FakeFiles).socket = '/tmp/socket';
    (mac.c as { exporter: unknown }).exporter = { run: () => Promise.reject(new Error('not run')) };
    void openHelp(mac);
    await vi.waitFor(() => expect(mac.overlays.dialogs).toHaveLength(1));
    expect(topicsOf(mac)).toEqual({ recording: true, export: true, commandLine: true, web: false, keyboard: true });

    // recording only where it is shown: not in the app on iPhone or Android
    const ios = await context({ hint: 'mobile', platform: 'ios', recording: rec });
    void openHelp(ios);
    await vi.waitFor(() => expect(ios.overlays.dialogs).toHaveLength(1));
    expect(topicsOf(ios)).toMatchObject({ recording: false });
  });

  it('while the help is open, a second call does not even ask for the topics', async () => {
    const ctx = await context();
    void openHelp(ctx);
    await vi.waitFor(() => expect(ctx.overlays.dialogs).toHaveLength(1));
    const asked = vi.spyOn(ctx.c.files, 'commandSocket');
    await openHelp(ctx);
    expect(asked).not.toHaveBeenCalled();
  });

  it('neither opens while the help or the shortcuts are open, also when one opens meanwhile', async () => {
    const ctx = await context();
    void openHelp(ctx);
    await vi.waitFor(() => expect(ctx.overlays.dialogs).toHaveLength(1));
    await Promise.race([openHelp(ctx), Promise.resolve()]);
    await openShortcuts(ctx);
    expect(ctx.overlays.dialogs).toHaveLength(1);
    ctx.overlays.dialogs[0]?.close(null);

    void openShortcuts(ctx);
    expect(ctx.overlays.dialogs.map((d) => d.spec)).toEqual([{ kind: 'shortcuts' }]);
    await openHelp(ctx);
    await openShortcuts(ctx);
    expect(ctx.overlays.dialogs).toHaveLength(1);
    ctx.overlays.dialogs[0]?.close(null);

    // two calls at once: the second finds the first open after asking for the topics
    const twice = [openHelp(ctx), openHelp(ctx)];
    await vi.waitFor(() => expect(ctx.overlays.dialogs).toHaveLength(1));
    await Promise.resolve();
    expect(ctx.overlays.dialogs).toHaveLength(1);
    ctx.overlays.dialogs[0]?.close(null);
    await Promise.all(twice);

    // other dialogs do not keep them closed
    void ctx.overlays.ask({ kind: 'about' });
    void openShortcuts(ctx);
    expect(ctx.overlays.dialogs.map((d) => d.spec.kind)).toEqual(['about', 'shortcuts']);
  });
});

describe('#175 rangeFill', () => {
  /** An input with value, bounds and listeners, as much of HTMLInputElement as the action uses. */
  function input(value: string, min: string, max: string) {
    const props = new Map<string, string>();
    const listeners = new Map<string, () => void>();
    const node = {
      value,
      min,
      max,
      style: { setProperty: (k: string, v: string) => props.set(k, v) },
      addEventListener: (k: string, f: () => void) => listeners.set(k, f),
      removeEventListener: (k: string, f: () => void) => {
        if (listeners.get(k) === f) listeners.delete(k);
      },
    };
    return { node, props, listeners, el: node as unknown as HTMLInputElement };
  }

  it('sets --fill at once, on input and after an update; stops on destroy', async () => {
    const i = input('25', '0', '50');
    const action = rangeFill(i.el, 25);
    expect(i.props.get('--fill')).toBe('50%');
    i.node.value = '50';
    i.listeners.get('input')?.();
    expect(i.props.get('--fill')).toBe('100%');
    i.node.value = '0';
    action.update(0);
    expect(i.props.get('--fill')).toBe('100%');
    await Promise.resolve();
    expect(i.props.get('--fill')).toBe('0%');
    action.destroy();
    expect(i.listeners.size).toBe(0);
  });

  it('without bounds the range is 0 to 100', () => {
    const i = input('30', '', '');
    rangeFill(i.el);
    expect(i.props.get('--fill')).toBe('30%');
    const j = input('30', '20', '');
    rangeFill(j.el);
    expect(j.props.get('--fill')).toBe('12.5%');
  });
});

describe('#175 icons', () => {
  it('the chevrons are single lines', () => {
    expect(icons.chevronDown).toEqual({ stroke: ['M6 9l6 6 6-6'] });
    expect(icons.chevronRight).toEqual({ stroke: ['M9 6l6 6-6 6'] });
    expect(icons.chevronLeft).toEqual({ stroke: ['M15 6l-6 6 6 6'] });
  });
});

describe('#175 the cloud account without a provider', () => {
  it('stays off and does nothing', async () => {
    const { addListener, removeListener, choose, signIn, cancelSignIn, signOut, syncNow, backups, restore, ...rest } =
      noCloud;
    const { folderSizes, space, confirmFolders, open, dispose, ...state } = rest;
    expect(state).toEqual({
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
    });
    expect(addListener(() => undefined)).toBeUndefined();
    expect(removeListener(() => undefined)).toBeUndefined();
    expect(cancelSignIn()).toBeUndefined();
    // #177: nothing to load at start and nothing to end
    expect(dispose()).toBeUndefined();
    const opened = open();
    expect(opened).toBeInstanceOf(Promise);
    expect(await opened).toBeUndefined();
    const answers = [
      choose('google'),
      signIn({ doneText: '' }),
      signOut(),
      syncNow(),
      backups(),
      restore({} as never),
      folderSizes(),
      space(),
      confirmFolders(new Map()),
    ];
    for (const p of answers) expect(p).toBeInstanceOf(Promise);
    expect(await Promise.all(answers)).toEqual([
      undefined,
      false,
      undefined,
      undefined,
      [],
      false,
      [],
      null,
      undefined,
    ]);
  });

  it('the controller uses it when it gets no account', async () => {
    const a = await loadedApp();
    expect(a.controller.cloud).toBe(noCloud);
  });
});
