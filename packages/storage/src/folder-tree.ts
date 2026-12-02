// #146: folders nest, as app/lib/library/folder_tree.dart. Pure helpers for the tree: a valid tree from any set of
// parent links (missing parents and cycles from concurrent moves on two devices resolved), descendants, and the
// order of the list.
import type { Hlc } from './stamps.ts';
import type { TrackFolder } from './track.ts';

/** Every folder with a parent that exists and no cycle. A folder whose parent is missing (deleted, maybe on another
 *  device) or itself lies on the top level. #146/AK8: a cycle can only come from moves on two devices at once; the
 *  later move wins, so the folder of the cycle whose parent was set first (oldest `parentStamp`, ties by ID) goes to
 *  the top level. The result depends only on the folders and stamps, so every device ends with the same tree. */
export function validFolderTree(
  folders: readonly TrackFolder[],
  parentStamp: (id: string) => Hlc | null | undefined,
): TrackFolder[] {
  const ids = new Set(folders.map((f) => f.id));
  const parent = new Map<string, string | null>(
    folders.map((f) => [f.id, f.parentId !== null && ids.has(f.parentId) && f.parentId !== f.id ? f.parentId : null]),
  );
  // Each folder has at most one parent, so every cycle is its own; walking up from each folder finds it.
  const done = new Set<string>();
  for (const start of [...parent.keys()].sort()) {
    const path: string[] = [];
    let at: string | null = start;
    while (at !== null && !done.has(at) && !path.includes(at)) {
      path.push(at);
      at = parent.get(at) ?? null;
    }
    if (at !== null && !done.has(at)) {
      const cycle = path.slice(path.indexOf(at));
      let oldest = cycle[0] as string;
      for (const id of cycle.slice(1)) if (older(id, oldest, parentStamp)) oldest = id;
      parent.set(oldest, null);
    }
    for (const id of path) done.add(id);
  }
  return folders.map((f) => {
    const p = parent.get(f.id) ?? null;
    return f.parentId === p ? f : f.copyWith({ parentId: p });
  });
}

/** The parent link of `a` was set before the one of `b`; a link without stamp counts as oldest. */
function older(a: string, b: string, stamp: (id: string) => Hlc | null | undefined): boolean {
  const sa = stamp(a) ?? null;
  const sb = stamp(b) ?? null;
  if (sa === null) return sb !== null || a < b;
  if (sb === null) return false;
  return sa.equals(sb) ? a < b : sa.lt(sb);
}

/** `id` and every folder below it, at any depth. */
export function folderSubtree(folders: readonly TrackFolder[], id: string): Set<string> {
  const children = new Map<string | null, string[]>();
  for (const f of folders) children.set(f.parentId, [...(children.get(f.parentId) ?? []), f.id]);
  const found = new Set<string>();
  const todo = [id];
  for (let next = todo.pop(); next !== undefined; next = todo.pop()) {
    if (!found.has(next)) {
      found.add(next);
      todo.push(...(children.get(next) ?? []));
    }
  }
  return found;
}

/** The folders as the library lists them: each followed by its subfolders, siblings in `sorted` order (already
 *  sorted by name); depth 0 for the top level. A folder whose parent is not among them shows on the top level. */
export function folderTreeOrder(sorted: readonly TrackFolder[]): { folder: TrackFolder; depth: number }[] {
  const ids = new Set(sorted.map((f) => f.id));
  const children = new Map<string | null, TrackFolder[]>();
  for (const f of sorted) {
    const p = f.parentId !== null && ids.has(f.parentId) ? f.parentId : null;
    children.set(p, [...(children.get(p) ?? []), f]);
  }
  const out: { folder: TrackFolder; depth: number }[] = [];
  const add = (p: string | null, depth: number) => {
    for (const f of children.get(p) ?? []) {
      out.push({ folder: f, depth });
      add(f.id, depth + 1);
    }
  };
  add(null, 0);
  return out;
}
