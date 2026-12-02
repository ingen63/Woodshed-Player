// #34, #35/AK3, #121, #157: the browser platform against a stand-in of the page (Node); the drag cases ported from
// app/test/web/web_file_drop_test.dart (same order, same expected values).
import { describe, expect, it } from 'vitest';
import { parseBuildInfo } from '../build-info.ts';
import type { FileDragEvent, Platform } from '../types.ts';
import { ACCEPT, BrowserPlatform, RECORDINGS, type Page } from './browser-platform.ts';

const file = (name: string, text: string) =>
  ({ name, arrayBuffer: async () => new TextEncoder().encode(text).buffer }) as unknown as File;

class FakeInput {
  type = '';
  multiple = false;
  accept = '';
  style = { display: '' };
  files: File[] | null = null;
  onchange: (() => void) | null = null;
  removed = false;
  clicked = 0;
  cancel: (() => void) | null = null;
  addEventListener(type: string, l: () => void) {
    if (type === 'cancel') this.cancel = l;
  }
  click() {
    this.clicked++;
  }
  remove() {
    this.removed = true;
  }
}

class FakePage implements Page {
  inputs: FakeInput[] = [];
  tags: string[] = [];
  removed: string[] = [];
  appended: unknown[] = [];
  opened: unknown[][] = [];
  listeners = new Map<string, (e: DragEvent) => void>();
  readonly document = {
    title: '',
    createElement: (tag: string) => {
      this.tags.push(tag);
      const i = new FakeInput();
      this.inputs.push(i);
      return i;
    },
    body: { append: (e: unknown) => this.appended.push(e) },
  } as unknown as Page['document'];
  addEventListener(type: string, l: (e: DragEvent) => void) {
    this.listeners.set(type, l);
  }
  removeEventListener(type: string, l: (e: DragEvent) => void) {
    this.removed.push(type);
    if (this.listeners.get(type) === l) this.listeners.delete(type);
  }
  open(...args: unknown[]) {
    this.opened.push(args);
  }
  /** Fires a drag event; returns whether the page prevented the default. */
  fire(type: string, o: { x?: number; y?: number; files?: File[]; types?: string[]; noTransfer?: boolean } = {}) {
    let prevented = false;
    const transfer = o.noTransfer ? null : { types: o.types ?? ['Files'], files: o.files ?? [], dropEffect: 'none' };
    const e = {
      clientX: o.x ?? 0,
      clientY: o.y ?? 0,
      dataTransfer: transfer,
      preventDefault: () => (prevented = true),
    } as unknown as DragEvent;
    this.listeners.get(type)?.(e);
    return { prevented, transfer };
  }
}

const build = parseBuildInfo('v1.0.0', '2026-12-02', 'abc1234');

function platform() {
  const page = new FakePage();
  const p = new BrowserPlatform(build, page);
  const events: FileDragEvent[] = [];
  return { page, p, events };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('#35/AK3 the web file picker', () => {
  it('reads the picked files under a key of their own, taken once', async () => {
    const { page, p } = platform();
    const picking = p.pickAudioFiles();
    const input = page.inputs[0] as FakeInput;
    expect(page.tags).toEqual(['input']);
    expect([input.type, input.multiple, input.accept, input.style.display]).toEqual(['file', true, ACCEPT, 'none']);
    expect(page.appended).toEqual([input]);
    expect(input.clicked).toBe(1);
    input.files = [file('a.mp3', 'aaa'), file('b.wav', 'bb')];
    input.onchange?.();
    const keys = await picking;
    expect(keys).toEqual(['web:1/a.mp3', 'web:2/b.wav']);
    expect(input.removed).toBe(true);
    expect(await p.readPicked('web:2/b.wav')).toEqual(new TextEncoder().encode('bb'));
    expect(await p.readPicked('web:2/b.wav')).toBeNull(); // taken
    expect(ACCEPT).toBe('audio/*,.mp3,.wav,.flac,.m4a,.aac');
  });

  it('cancelled: nothing picked', async () => {
    const { page, p } = platform();
    const picking = p.pickAudioFiles();
    page.inputs[0]?.cancel?.();
    expect(await picking).toEqual([]);
    const again = p.pickAudioFiles();
    const input = page.inputs[1] as FakeInput;
    input.onchange?.(); // no files list
    expect(await again).toEqual([]);
  });
});

describe('#157 recordings in the browser', () => {
  it('exist only where the browser can record', async () => {
    const { p } = platform();
    expect(await p.recordingsDir()).toBeNull();
    expect(await p.microphoneAccess()).toBe(false);
    p.microphone = async () => true;
    p.recording = async (path) => new TextEncoder().encode(path);
    expect(await p.recordingsDir()).toBe(RECORDINGS);
    expect(await p.microphoneAccess()).toBe(true);
    expect(await p.readPicked('recordings/take-1')).toEqual(new TextEncoder().encode('recordings/take-1'));
    expect(await p.readPicked('recordingsX/take-1')).toBeNull();
  });
});

describe('#121 files dragged over the page', () => {
  it('AK4: files over the page report their position; leaving the page ends the hover', () => {
    const { page, p, events } = platform();
    p.onFileDrag((e) => events.push(e));
    expect(page.fire('dragenter').prevented).toBe(true);
    page.fire('dragenter'); // a nested element
    const over = page.fire('dragover', { x: 12, y: 34 });
    expect(over.prevented).toBe(true);
    expect(over.transfer?.dropEffect).toBe('copy');
    expect(events).toEqual([{ kind: 'over', position: { x: 12, y: 34 } }]);
    page.fire('dragleave'); // left the nested element only
    expect(events).toHaveLength(1);
    page.fire('dragleave');
    expect(events.at(-1)).toEqual({ kind: 'leave' });
    page.fire('dragleave'); // a stray leave: reported once more, the count stays at zero
    page.fire('dragenter');
    page.fire('dragleave');
    expect(events.filter((e) => e.kind === 'leave')).toHaveLength(3);
  });

  it('AK1: dropped files are handed over in their order with the position, readable by the import', async () => {
    const { page, p, events } = platform();
    p.onFileDrag((e) => events.push(e));
    page.fire('dragenter');
    page.fire('dragenter');
    const drop = page.fire('drop', { x: 40, y: 50, files: [file('b.mp3', 'B'), file('a.wav', 'A')] });
    expect(drop.prevented).toBe(true);
    await settle();
    const dropped = events.at(-1) as Extract<FileDragEvent, { kind: 'drop' }>;
    expect(dropped.kind).toBe('drop');
    expect(dropped.position).toEqual({ x: 40, y: 50 });
    expect(dropped.paths.map((x) => x.split('/').at(-1))).toEqual(['b.mp3', 'a.wav']);
    expect(await p.readPicked(dropped.paths[0] as string)).toEqual(new TextEncoder().encode('B'));
    page.fire('dragenter'); // the count started again at zero
    page.fire('dragleave');
    expect(events.at(-1)).toEqual({ kind: 'leave' });
  });

  it('drags without files (text, links) are left to the page', () => {
    const { page, p, events } = platform();
    p.onFileDrag((e) => events.push(e));
    expect(page.fire('dragover', { types: ['text/plain'] }).prevented).toBe(false);
    expect(page.fire('drop', { types: [] }).prevented).toBe(false);
    expect(page.fire('dragover', { noTransfer: true }).prevented).toBe(false);
    expect(events).toEqual([]);
  });

  it('after dispose the page no longer reports drags; a new handler listens again', () => {
    const { page, p, events } = platform();
    p.onFileDrag((e) => events.push(e));
    p.onFileDrag((e) => events.push(e)); // listeners only once
    expect(page.listeners.size).toBe(4);
    p.dispose();
    expect(page.fire('dragover').prevented).toBe(false);
    expect(events).toEqual([]);
    p.onFileDrag(null);
    expect(page.listeners.size).toBe(0);
    p.onFileDrag((e) => events.push(e));
    page.fire('dragover', { x: 1, y: 2 });
    expect(events).toEqual([{ kind: 'over', position: { x: 1, y: 2 } }]);
    p.dispose();
    expect(page.removed).toEqual([
      'dragenter',
      'dragover',
      'dragleave',
      'drop',
      'dragenter',
      'dragover',
      'dragleave',
      'drop',
    ]);
    p.dispose(); // twice: no error, nothing more removed
    expect(page.removed).toHaveLength(8);
  });

  it('without a handler the listeners stay quiet', async () => {
    const { page, p, events } = platform();
    p.onFileDrag((e) => events.push(e));
    p.onFileDrag(null); // the listeners stay, the reports end
    page.fire('dragenter');
    expect(() => page.fire('dragover')).not.toThrow();
    expect(() => page.fire('dragleave')).not.toThrow();
    page.fire('drop', { files: [file('a.mp3', 'A')] });
    await settle();
    expect(events).toEqual([]);
  });
});

describe('services the browser has or has not', () => {
  it('no folder, no support folder, no command line, no menu bar', async () => {
    const p: Platform = platform().p;
    expect(await p.pickFolder('Export')).toBeNull();
    expect(await p.supportDir()).toBeNull();
    expect(await p.commandSocket()).toBeNull();
    expect(p.hasMenuBar).toBe(false);
    expect(() => p.keepAwake(true)).not.toThrow();
    expect(() => p.localizeMenuBar({})).not.toThrow();
    expect(() => p.showWindowAppearance('dark')).not.toThrow();
  });

  it('#50/AK6 build info, tab title and links', async () => {
    const { page, p } = platform();
    expect(await p.buildInfo()).toBe(build);
    p.showWindowTitle('Woodshed Player 1.0.0');
    expect(page.document.title).toBe('Woodshed Player 1.0.0');
    await p.openUrl('https://example.org/privacy');
    await p.openUrl('javascript:alert(1)');
    expect(page.opened).toEqual([['https://example.org/privacy', '_blank', 'noopener']]);
  });
});
