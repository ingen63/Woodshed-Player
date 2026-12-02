// Migration of the former `library.json` (format 1, compatible with the Swift app) to format 2 (#36/AK3), as
// app/lib/library/migration.dart. The track ID becomes the SHA-256 of the audio file, and the files in `Tracks/`
// (audio and artwork) are renamed to `<hash>.<ext>`. Runs on every FileStore.
//
// Safe to repeat after an interruption: the old file is kept as `library.v1.json` and the mapping old ID → hash is
// written to `library.v1-ids.json` before any file is renamed. Both stay as the backup. Only the final write of
// `library.json` in format 2 completes the migration.
import type { FileStore } from '@woodshed/platform';
import { asString } from './dart.ts';
import type { Json } from './stamps.ts';
import { Track, TrackFolder } from './track.ts';

export interface LegacyLibrary {
  folders: TrackFolder[];
  /** Tracks with their new ID and file name. */
  tracks: Track[];
  /** Entries whose audio file was missing (dropped, as before when opening). */
  missing: number;
}

export const legacyBackupName = 'library.v1.json';
export const legacyIdsName = 'library.v1-ids.json';

const HEX64 = /^[0-9a-f]{64}$/;

type JsonMap = { readonly [key: string]: Json };

function asMap(v: unknown): JsonMap {
  // Stryker disable next-line ConditionalExpression,StringLiteral: null fails at its first field as well, and the
  // message is never shown (the library reports the file as damaged)
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new TypeError('not a Map');
  return v as JsonMap;
}

function asList(v: unknown): readonly unknown[] {
  if (v == null) return [];
  // Stryker disable next-line ConditionalExpression,StringLiteral,CallExpression: any other value fails at `map` as
  // well, and the message is never shown
  if (!Array.isArray(v)) throw new TypeError('not a List');
  return v;
}

/** Reads `{folders, tracks}` or the oldest format `[Track]`; throws on unreadable contents. */
export function readLegacyIndex(json: unknown): [TrackFolder[], Track[]] {
  const maps = (l: unknown) => asList(l).map(asMap);
  if (Array.isArray(json)) return [[], maps(json).map((j) => Track.fromLegacyJson(j))];
  const map = asMap(json);
  return [
    maps(map['folders']).map((j) => TrackFolder.fromLegacyJson(j)),
    maps(map['tracks']).map((j) => Track.fromLegacyJson(j)),
  ];
}

/** Legacy `contentHash` (#35) of each entry, by old ID. */
function storedHashes(json: unknown): Map<string, string> {
  const list = Array.isArray(json) ? json : asList(asMap(json)['tracks']);
  const hashes = new Map<string, string>();
  for (const e of list.map(asMap)) {
    const h = e['contentHash'];
    if (typeof h === 'string' && HEX64.test(h.toLowerCase()))
      hashes.set(asString(e['id']).toUpperCase(), h.toLowerCase());
  }
  return hashes;
}

function ext(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.substring(dot + 1) : 'mp3';
}

async function move(store: FileStore, from: string, to: string): Promise<void> {
  // the same name exists as target too
  if (!(await store.exists(from)) || (await store.exists(to))) return;
  await store.rename(from, to);
}

/** Converts the format 1 index `raw` in `store`: backup, ID mapping, renamed files. The caller writes the new
 *  `library.json`. */
export async function migrateLegacyLibrary(store: FileStore, raw: Uint8Array): Promise<LegacyLibrary> {
  const json: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw));
  const [folders, oldTracks] = readLegacyIndex(json);
  if (!(await store.exists(legacyBackupName))) await store.write(legacyBackupName, raw);

  // Mapping old ID → hash; from an interrupted run if there is one. Values are checked when used, as the lazy cast
  // of Dart does.
  let ids = new Map<string, unknown>();
  try {
    const j = await store.read(legacyIdsName);
    // Stryker disable next-line ConditionalExpression: no file decodes to '', which JSON.parse rejects (caught)
    if (j !== null)
      ids = new Map(Object.entries(asMap(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(j)))));
  } catch {
    // start a new mapping
  }
  const idOf = (id: string) => (ids.has(id) ? asString(ids.get(id)) : null);
  const stored = storedHashes(json);
  let added = false;
  for (const t of oldTracks) {
    if (ids.has(t.id)) continue;
    const h = stored.get(t.id) ?? (await store.sha256(LibraryFiles.trackName(t.fileName)));
    if (h === null) continue; // audio missing
    ids.set(t.id, h);
    added = true;
  }
  if (added) {
    const text = JSON.stringify(Object.fromEntries([...ids].map(([k, v]) => [k, asString(v)])), null, 2);
    await store.write(legacyIdsName, new TextEncoder().encode(text));
  }

  const tracks: Track[] = [];
  const seen = new Set<string>();
  let missing = 0;
  for (const t of oldTracks) {
    const h = idOf(t.id);
    if (h === null || seen.has(h)) {
      // Missing audio, or a second entry with the same contents: its file stays under the old name.
      if (h === null) missing++;
      continue;
    }
    seen.add(h);
    const fileName = `${h}.${ext(t.fileName)}`;
    await move(store, LibraryFiles.trackName(t.fileName), LibraryFiles.trackName(fileName));
    await move(store, LibraryFiles.artworkName(t.id), LibraryFiles.artworkName(h));
    if (!(await store.exists(LibraryFiles.trackName(fileName)))) {
      missing++;
      continue;
    }
    tracks.push(t.copyWith({ id: h, fileName }));
  }
  return { folders, tracks, missing };
}

/** File names in the library folder. */
export const LibraryFiles = {
  trackName: (fileName: string) => `Tracks/${fileName}`,
  artworkName: (id: string) => `Tracks/${id}.artwork`,
};
