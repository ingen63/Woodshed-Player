// #122: several tracks selected together (TrackSelection), as app/test/track_selection_test.dart; #129: the width of
// the sidebar, as the unit tests of app/test/sidebar_width_test.dart.
import { describe, expect, it } from 'vitest';
import { TrackSelection } from './track-selection.ts';
import {
  playerMinWidth,
  sidebarDefaultWidth,
  sidebarMaxWidth,
  sidebarMinWidth,
  sidebarWidth,
} from './sidebar-width.ts';

const order = ['a', 'b', 'c', 'd', 'e'];

function counted(s: TrackSelection): () => number {
  let told = 0;
  s.addListener(() => told++);
  return () => told;
}

describe('TrackSelection', () => {
  it('#122/AK1 ⌘-click adds a track and takes it out again', () => {
    const s = new TrackSelection();
    const told = counted(s);
    s.toggle('b');
    s.toggle('d');
    expect([...s.ids]).toEqual(['b', 'd']);
    expect(s.length).toBe(2);
    expect(s.contains('b')).toBe(true);
    expect(s.anchor).toBe('d');
    s.toggle('b');
    expect([...s.ids]).toEqual(['d']);
    expect(s.contains('b')).toBe(false);
    expect(told()).toBe(3);
  });

  it('#122/AK1 ⇧-click selects the range from the anchor, both ways', () => {
    const s = new TrackSelection();
    s.toggle('b');
    s.extend('d', order);
    expect(s.inOrder(order)).toEqual(['b', 'c', 'd']);
    expect(s.anchor).toBe('b');
    const up = new TrackSelection();
    up.toggle('d');
    up.extend('a', order);
    expect(up.inOrder(order)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('#122/AK1 a new selection is empty and not in the selection mode', () => {
    const s = new TrackSelection();
    expect(s.isEmpty).toBe(true);
    expect(s.mode).toBe(false);
    expect(s.anchor).toBeNull();
  });

  it('#122/AK1 ⇧-click from the first row of the list', () => {
    const s = new TrackSelection();
    s.click('a');
    s.extend('c', order);
    expect(s.inOrder(order)).toEqual(['a', 'b', 'c']);
  });

  it('#122/AK1 ⇧-click keeps the tracks chosen with ⌘-click', () => {
    const s = new TrackSelection();
    s.toggle('a');
    s.toggle('c');
    s.extend('d', order);
    expect(s.inOrder(order)).toEqual(['a', 'c', 'd']);
  });

  it('#122/AK1 ⇧-click without an anchor selects the track only', () => {
    const s = new TrackSelection();
    const told = counted(s);
    s.extend('c', order);
    expect([...s.ids]).toEqual(['c']);
    expect(s.anchor).toBe('c');
    expect(told()).toBe(1);
    const gone = new TrackSelection();
    gone.click('x');
    gone.extend('b', order);
    expect([...gone.ids]).toEqual(['b']);
    expect(gone.anchor).toBe('b');
  });

  it('#122/AK1 a plain click ends the selection and is the anchor of ⇧-click', () => {
    const s = new TrackSelection();
    s.toggle('a');
    s.toggle('b');
    const told = counted(s);
    s.click('d');
    expect(s.isEmpty).toBe(true);
    expect(s.anchor).toBe('d');
    expect(told()).toBe(1);
    s.click('e');
    expect(told()).toBe(1);
    s.extend('c', order);
    expect(s.inOrder(order)).toEqual(['c', 'd', 'e']);
  });

  it('#122/AK2 long press or «Select» starts the selection mode', () => {
    const s = new TrackSelection();
    const told = counted(s);
    s.start('c');
    expect(s.mode).toBe(true);
    expect([...s.ids]).toEqual(['c']);
    expect(s.anchor).toBe('c');
    expect(told()).toBe(1);
    s.start();
    expect([...s.ids]).toEqual(['c']);
    expect(told()).toBe(2);
    const empty = new TrackSelection();
    empty.start();
    expect(empty.mode).toBe(true);
    expect(empty.isEmpty).toBe(true);
    expect(empty.anchor).toBeNull();
    empty.click('a');
    expect(empty.mode).toBe(false);
  });

  it('#122/AK2 a plain click ends the mode even without selected tracks', () => {
    const s = new TrackSelection();
    s.start();
    const told = counted(s);
    s.click('a');
    expect(s.mode).toBe(false);
    expect(told()).toBe(1);
  });

  it('#122/AK3 the selected tracks in the order of the list', () => {
    const s = new TrackSelection();
    for (const id of ['d', 'x', 'a', 'y']) s.toggle(id);
    expect(s.inOrder(order)).toEqual(['a', 'd', 'x', 'y']);
    expect([...s.ids]).toEqual(['d', 'x', 'a', 'y']);
  });

  it('#122/AK6 Escape or a click on an empty area ends the selection', () => {
    const s = new TrackSelection();
    s.start('a');
    s.toggle('b');
    const told = counted(s);
    s.clear();
    expect(s.isEmpty).toBe(true);
    expect(s.mode).toBe(false);
    expect(told()).toBe(1);
    s.clear();
    expect(told()).toBe(1);
    const mode = new TrackSelection();
    mode.start();
    mode.clear();
    expect(mode.mode).toBe(false);
  });

  it('#184/AK1 after Escape the ⌘-click is the anchor, not the track clicked last before', () => {
    const s = new TrackSelection();
    s.toggle('b');
    s.toggle('e');
    s.clear();
    s.toggle('b');
    expect(s.anchor).toBe('b');
    s.extend('c', order);
    expect([...s.ids]).toEqual(['b', 'c']);
  });

  it('ids is a copy', () => {
    const s = new TrackSelection();
    s.toggle('a');
    (s.ids as Set<string>).add('b');
    expect(s.contains('b')).toBe(false);
  });

  it('tracks no longer in the library leave the selection', () => {
    const s = new TrackSelection();
    s.toggle('a');
    s.toggle('b');
    const told = counted(s);
    s.retain((id) => id !== 'a');
    expect([...s.ids]).toEqual(['b']);
    expect(told()).toBe(1);
    s.retain(() => true);
    expect(told()).toBe(1);
  });
});

describe('#129/AK2 the width of the sidebar stays within its limits', () => {
  it('the default without a chosen width, the chosen width in between', () => {
    expect(sidebarWidth(null, 1200)).toBe(sidebarDefaultWidth);
    expect(sidebarDefaultWidth).toBe(280);
    expect(sidebarWidth(350, 1200)).toBe(350);
    expect(sidebarWidth(sidebarMinWidth, 1200)).toBe(sidebarMinWidth);
    expect(sidebarWidth(sidebarMaxWidth, 1200)).toBe(sidebarMaxWidth);
  });

  it('never narrower than the minimum, never wider than the maximum', () => {
    expect(sidebarWidth(sidebarMinWidth - 1, 1200)).toBe(sidebarMinWidth);
    expect(sidebarWidth(0, 1200)).toBe(sidebarMinWidth);
    expect(sidebarWidth(sidebarMaxWidth + 1, 3000)).toBe(sidebarMaxWidth);
    expect(sidebarWidth(2000, 3000)).toBe(sidebarMaxWidth);
    expect(sidebarMinWidth).toBeLessThan(sidebarDefaultWidth);
    expect(sidebarMaxWidth).toBeGreaterThan(sidebarDefaultWidth);
  });

  it('a narrower window makes the sidebar narrower, the player keeps its width', () => {
    expect(sidebarWidth(sidebarMaxWidth, 1050)).toBe(1050 - playerMinWidth);
    expect(sidebarWidth(1050 - playerMinWidth, 1050)).toBe(1050 - playerMinWidth);
    expect(sidebarWidth(1050 - playerMinWidth - 1, 1050)).toBe(449);
    expect(sidebarWidth(sidebarMaxWidth, 800)).toBe(sidebarMinWidth);
    expect(sidebarWidth(sidebarMaxWidth, sidebarMinWidth + playerMinWidth)).toBe(sidebarMinWidth);
    expect(sidebarWidth(null, 700)).toBe(sidebarMinWidth);
    expect(sidebarWidth(sidebarMaxWidth, 1200)).toBe(sidebarMaxWidth);
  });
});

describe('TrackSelection in detail', () => {
  it('is empty only without a selected track', () => {
    const s = new TrackSelection();
    expect(s.isEmpty).toBe(true);
    s.toggle('a');
    expect(s.isEmpty).toBe(false);
  });

  it('#122/AK1 ⇧-click without an anchor selects only that track and makes it the anchor', () => {
    const s = new TrackSelection();
    s.extend('c', order);
    expect([...s.ids]).toEqual(['c']);
    expect(s.anchor).toBe('c');
  });

  it('#122/AK6 clearing a selection outside the selection mode empties it and tells the listeners', () => {
    const s = new TrackSelection();
    s.toggle('a');
    const told = counted(s);
    s.clear();
    expect(s.isEmpty).toBe(true);
    expect(told()).toBe(1);
    s.clear();
    expect(told()).toBe(1);
  });
});

describe('TrackSelection with a track that is not listed', () => {
  it('#122/AK1 ⇧-click on a track outside the list selects only it, whatever the anchor', () => {
    const s = new TrackSelection();
    s.toggle('a');
    s.extend('z', order);
    expect([...s.ids]).toEqual(['a', 'z']);
    expect(s.anchor).toBe('z');
  });
});
