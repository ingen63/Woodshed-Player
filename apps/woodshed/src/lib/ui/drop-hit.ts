// #121, #123/AK5 (#176): the hit test of files dragged in from outside (Finder, file explorer): the target under a
// position of the window is the nearest element with `data-drop` (DropZone.svelte), as FileDropRegion of the Flutter app.
import type { FileDropTarget, Point } from '@woodshed/platform';

/** The target `data-drop` names; null for none or anything else. */
export function parseDropTarget(data: string | null | undefined): FileDropTarget | null {
  let t: unknown;
  // Stryker disable StringLiteral,BlockStatement: anything that is no JSON leaves `t` undefined, which is no target either
  try {
    t = JSON.parse(data ?? '');
  } catch {
    return null;
  }
  // Stryker restore StringLiteral,BlockStatement
  const o = Object(t) as Record<string, unknown>;
  if (
    o['kind'] === 'playlist' &&
    typeof o['playlistId'] === 'string' &&
    (o['at'] === null || typeof o['at'] === 'number')
  ) {
    return { kind: 'playlist', playlistId: o['playlistId'], at: o['at'] as number | null };
  }
  if (o['kind'] === 'folder' && (o['folderId'] === null || typeof o['folderId'] === 'string')) {
    return { kind: 'folder', folderId: o['folderId'] as string | null };
  }
  return null;
}

/** What the hit test needs of the document. */
export interface HitDocument {
  elementFromPoint(
    x: number,
    y: number,
  ): { closest(selector: string): { getAttribute(name: string): string | null } | null } | null;
}

/** The target under `p` (CSS pixels of the window). */
export function dropTargetAt(doc: HitDocument, p: Point): FileDropTarget | null {
  return parseDropTarget(doc.elementFromPoint(p.x, p.y)?.closest('[data-drop]')?.getAttribute('data-drop'));
}
