// Ported from the pure tree tests of app/test/subfolders_test.dart (#146/AK9, #146/AK8): same cases, same expected
// values.
import { describe, expect, it } from 'vitest';
import { folderSubtree, folderTreeOrder, validFolderTree } from './folder-tree.ts';
import { Hlc } from './stamps.ts';
import { TrackFolder } from './track.ts';

const f = (id: string, parent: string | null = null) => new TrackFolder({ id, name: id, parentId: parent });
const parents = (folders: TrackFolder[]) => Object.fromEntries(folders.map((x) => [x.id, x.parentId]));
const h = (millis: number, device = 'a') => new Hlc(millis, 0, device);

describe('#146/AK9 tree', () => {
  it('order: each folder followed by its subfolders, siblings by name', () => {
    const order = folderTreeOrder([f('a'), f('a1', 'a'), f('a2', 'a'), f('b'), f('b1', 'b'), f('x', 'a1')]);
    expect(order.map((e) => `${e.depth}${e.folder.id}`)).toEqual(['0a', '1a1', '2x', '1a2', '0b', '1b1']);
  });

  it('a folder whose parent is not in the list shows on the top level', () => {
    const order = folderTreeOrder([f('a', 'gone'), f('b', 'a')]);
    expect(order.map((e) => [e.folder.id, e.depth])).toEqual([
      ['a', 0],
      ['b', 1],
    ]);
  });

  it('subtree: the folder and all folders below it, at any depth', () => {
    const all = [f('a'), f('b', 'a'), f('c', 'b'), f('d'), f('e', 'd')];
    expect(folderSubtree(all, 'a')).toEqual(new Set(['a', 'b', 'c']));
    expect(folderSubtree(all, 'c')).toEqual(new Set(['c']));
    expect(folderSubtree(all, 'd')).toEqual(new Set(['d', 'e']));
  });

  it('valid tree: missing parent and own parent go to the top level', () => {
    const r = validFolderTree([f('a', 'gone'), f('b', 'b'), f('c', 'a')], () => null);
    expect(parents(r)).toEqual({ a: null, b: null, c: 'a' });
  });

  it('valid tree: a valid tree stays as it is', () => {
    const input = [f('a'), f('b', 'a'), f('c', 'b')];
    const r = validFolderTree(input, () => h(1));
    expect(parents(r)).toEqual(parents(input));
    input.forEach((x, i) => expect(r[i]).toBe(x));
  });
});

describe('#146/AK8 cycles from moves on two devices', () => {
  it('valid tree: equal stamps break the tie by ID, a missing stamp counts as oldest', () => {
    const tie = validFolderTree([f('y', 'x'), f('x', 'y')], () => h(1));
    expect(parents(tie)).toEqual({ y: 'x', x: null });
    const none = validFolderTree([f('x', 'y'), f('y', 'x')], (id) => (id === 'x' ? h(1) : undefined));
    expect(parents(none)).toEqual({ x: 'y', y: null });
    const none2 = validFolderTree([f('y', 'x'), f('x', 'y')], (id) => (id === 'y' ? h(1) : undefined));
    expect(parents(none2)).toEqual({ y: 'x', x: null });
    // #173: without any stamp the tie is broken by ID as well
    expect(parents(validFolderTree([f('y', 'x'), f('x', 'y')], () => null))).toEqual({ y: 'x', x: null });
  });

  it('valid tree: the same result in any order of the folders', () => {
    const all = [f('a', 'b'), f('b', 'c'), f('c', 'a'), f('d', 'e'), f('e', 'd')];
    const stamps: Record<string, Hlc> = { a: h(4), b: h(1), c: h(7), d: h(2), e: h(3) };
    const stamp = (id: string) => stamps[id];
    const expected = { a: 'b', b: null, c: 'a', d: null, e: 'd' };
    expect(parents(validFolderTree(all, stamp))).toEqual(expected);
    expect(parents(validFolderTree([...all].reverse(), stamp))).toEqual(expected);
  });
});
