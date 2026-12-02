// #121: drop targets as file_drop.dart (equality of the places).
import { describe, expect, it } from 'vitest';
import { sameDropTarget, type FileDropTarget } from './file-drop.ts';

const playlist = (playlistId: string, at: number | null = null): FileDropTarget => ({
  kind: 'playlist',
  playlistId,
  at,
});
const folder = (folderId: string | null): FileDropTarget => ({ kind: 'folder', folderId });

describe('#121 drop targets', () => {
  it('equal targets are the same place', () => {
    expect(sameDropTarget(playlist('p', 2), playlist('p', 2))).toBe(true);
    expect(sameDropTarget(playlist('p'), playlist('p'))).toBe(true);
    expect(sameDropTarget(folder('f'), folder('f'))).toBe(true);
    expect(sameDropTarget(folder(null), folder(null))).toBe(true);
    expect(sameDropTarget(null, null)).toBe(true);
  });

  it('others are not', () => {
    expect(sameDropTarget(playlist('p', 2), playlist('p', 3))).toBe(false);
    expect(sameDropTarget(playlist('p', 2), playlist('q', 2))).toBe(false);
    expect(sameDropTarget(playlist('p'), playlist('p', 0))).toBe(false);
    expect(sameDropTarget(folder('f'), folder('g'))).toBe(false);
    expect(sameDropTarget(folder(null), folder('f'))).toBe(false);
    expect(sameDropTarget(playlist('f'), folder('f'))).toBe(false);
    expect(sameDropTarget(folder('f'), playlist('f'))).toBe(false);
    expect(sameDropTarget(folder(null), null)).toBe(false);
    expect(sameDropTarget(null, folder(null))).toBe(false);
  });
});
