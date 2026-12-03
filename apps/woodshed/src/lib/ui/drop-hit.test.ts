// #121, #123/AK5 (#176): the hit test of files dragged in from outside: the nearest `data-drop` under the position.
import { describe, expect, it } from 'vitest';
import { dropTargetAt, type HitDocument, parseDropTarget } from './drop-hit.ts';

/** A document whose elements at a height carry `data-drop` (or none). */
function page(rows: Record<number, string | null>): HitDocument & { asked: [number, number, string][] } {
  const asked: [number, number, string][] = [];
  return {
    asked,
    elementFromPoint: (x, y) =>
      y in rows
        ? {
            closest: (selector) => {
              asked.push([x, y, selector]);
              const data = rows[y] ?? null;
              return data === null ? null : { getAttribute: (n) => (n === 'data-drop' ? data : null) };
            },
          }
        : null,
  };
}

describe('#121 the target under dragged files', () => {
  it('playlists (at a row or at the end) and folders, «Without folder» included', () => {
    expect(parseDropTarget('{"kind":"playlist","playlistId":"p1","at":2}')).toEqual({
      kind: 'playlist',
      playlistId: 'p1',
      at: 2,
    });
    expect(parseDropTarget('{"kind":"playlist","playlistId":"p1","at":null}')).toEqual({
      kind: 'playlist',
      playlistId: 'p1',
      at: null,
    });
    expect(parseDropTarget('{"kind":"folder","folderId":"f1"}')).toEqual({ kind: 'folder', folderId: 'f1' });
    expect(parseDropTarget('{"kind":"folder","folderId":null}')).toEqual({ kind: 'folder', folderId: null });
  });

  it('anything else is no target', () => {
    for (const data of [
      null,
      undefined,
      '',
      'x',
      'null',
      '3',
      '{"kind":"track"}',
      '{"kind":"playlist","at":1}',
      '{"kind":"playlist","playlistId":3,"at":1}',
      '{"kind":"playlist","playlistId":"p","at":"1"}',
      '{"kind":"playlist","playlistId":"p"}',
      '{"kind":"folder"}',
      '{"kind":"folder","folderId":3}',
      '{"kind":"folder","playlistId":"p","at":1}',
      '{"kind":"track","folderId":null}',
    ]) {
      expect(parseDropTarget(data), String(data)).toBeNull();
    }
  });

  it('#123/AK5 the element under the position, or the nearest one around it that takes files', () => {
    const doc = page({ 10: '{"kind":"folder","folderId":null}', 20: null });
    expect(dropTargetAt(doc, { x: 3, y: 10 })).toEqual({ kind: 'folder', folderId: null });
    expect(doc.asked).toEqual([[3, 10, '[data-drop]']]);
    expect(dropTargetAt(doc, { x: 3, y: 20 })).toBeNull();
    expect(dropTargetAt(doc, { x: 3, y: 30 })).toBeNull(); // outside the window
  });
});
