// #194: the return to the foreground triggers exactly one sync; a fake page stands in for document and window.
import { describe, expect, it } from 'vitest';
import { followForeground, type PageEvents } from './foreground.ts';

class FakePage implements PageEvents {
  visibilityState = 'visible';
  readonly handlers = new Map<string, (() => void)[]>();
  onDocument(type: string, handler: () => void): void {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), handler]);
  }
  onWindow(type: string, handler: () => void): void {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), handler]);
  }
  fire(type: string): void {
    for (const h of this.handlers.get(type) ?? []) h();
  }
  hide(): void {
    this.visibilityState = 'hidden';
    this.fire('visibilitychange');
  }
  show(): void {
    this.visibilityState = 'visible';
    this.fire('visibilitychange');
  }
}

const followed = () => {
  const page = new FakePage();
  let syncs = 0;
  followForeground(page, () => syncs++);
  return { page, syncs: () => syncs };
};

describe('#194 return to the foreground', () => {
  it('#194/AK1: the page visible again syncs', () => {
    const { page, syncs } = followed();
    page.hide();
    expect(syncs()).toBe(0);
    page.show();
    expect(syncs()).toBe(1);
  });

  it("#194/AK1: a page back from the browser's page cache syncs", () => {
    const { page, syncs } = followed();
    page.fire('pagehide');
    page.fire('pageshow');
    expect(syncs()).toBe(1);
  });

  it('#194/AK2: the window focused again syncs', () => {
    const { page, syncs } = followed();
    page.fire('blur');
    page.fire('focus');
    expect(syncs()).toBe(1);
  });

  it('#194/AK3: one return is one sync, however many events tell it', () => {
    const { page, syncs } = followed();
    page.fire('blur');
    page.hide();
    page.fire('pagehide');
    page.fire('pageshow');
    page.show();
    page.fire('focus');
    expect(syncs()).toBe(1);
    page.fire('blur');
    page.fire('focus');
    expect(syncs()).toBe(2);
  });

  it('#194/AK3: the start and focus without having been away do not sync', () => {
    const { page, syncs } = followed();
    page.fire('focus');
    page.show();
    page.fire('pageshow');
    expect(syncs()).toBe(0);
  });
});
