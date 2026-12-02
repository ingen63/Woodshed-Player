// Damaged JSON files for the robustness tests (#10/AK3, AK7, AK8), ported from app/test/property/corrupt.dart:
// changed types, missing fields, wrong references, extreme values, foreign version numbers and truncated files, chosen
// by a Random.
import { pick } from '@woodshed/test-kit/property';
import type { Random } from './random.ts';

type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
type JsonMap = { [key: string]: JsonValue };

const isMap = (j: unknown): j is JsonMap => typeof j === 'object' && j !== null && !Array.isArray(j);

/** Every container (map or list) in `json` with its path, root first. */
export function containers(json: unknown, path = '$'): [JsonMap | JsonValue[], string][] {
  const out: [JsonMap | JsonValue[], string][] = [];
  if (isMap(json)) {
    out.push([json, path]);
    for (const [k, v] of Object.entries(json)) out.push(...containers(v, `${path}.${k}`));
  } else if (Array.isArray(json)) {
    out.push([json as JsonValue[], path]);
    json.forEach((v, i) => out.push(...containers(v, `${path}[${i}]`)));
  }
  return out;
}

/** Values of another type, extreme values included (no NaN or infinity: JSON has none, see `extremeText`). */
export function otherValue(r: Random, old: JsonValue | undefined): JsonValue {
  switch (r.nextInt(14)) {
    case 0:
      return null;
    case 1:
      return !(old === true);
    case 2:
      return -1;
    case 3:
      return 0;
    case 4:
      return 1e308;
    case 5:
      return -1e308;
    case 6:
      // 2^53 + 1 in Dart; JavaScript reads it as 2^53 (the text of `extremeText` covers numbers beyond 53 bits)
      return 9007199254740993;
    case 7:
      return 'x'.repeat(1 + r.nextInt(3) * 5000);
    case 8:
      return '';
    case 9:
      return [old ?? null];
    case 10:
      return { value: old ?? null };
    case 11:
      return 3.5;
    case 12:
      return '1763560000000-0-';
    default:
      return `${old === undefined || old === null ? '' : typeof old === 'object' ? JSON.stringify(old) : String(old)}-`;
  }
}

/** The kinds of damage, for the failure message and the statistics of a test. */
export const damages = [
  'typeChange',
  'missingField',
  'wrongReference',
  'extremeValue',
  'versionNumber',
  'missingStamp',
  'truncated',
] as const;
export type Damage = (typeof damages)[number];

const encode = (j: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(j));

/** Damages `json` once; returns the bytes of the damaged file and the kind of damage. */
export function corrupt(r: Random, json: unknown, o: { ids?: readonly string[] } = {}): [Uint8Array, Damage] {
  const ids = o.ids ?? [];
  const damage = pick(r, damages);
  const j = JSON.parse(JSON.stringify(json)) as JsonValue;
  const nodes = containers(j);
  const [node] = pick(r, nodes);
  switch (damage) {
    case 'typeChange':
      if (isMap(node) && Object.keys(node).length > 0) {
        const k = pick(r, Object.keys(node));
        node[k] = otherValue(r, node[k]);
      } else if (Array.isArray(node) && node.length > 0) {
        const i = r.nextInt(node.length);
        node[i] = otherValue(r, node[i]);
      }
      break;
    case 'missingField':
      if (isMap(node) && Object.keys(node).length > 0) {
        delete node[pick(r, Object.keys(node))];
      } else if (Array.isArray(node) && node.length > 0) {
        node.splice(r.nextInt(node.length), 1);
      }
      break;
    case 'wrongReference': {
      // a folder, loop or track that does not exist, or the ID of another one
      const maps = nodes.map(([n]) => n).filter(isMap);
      const m = pick(r, maps);
      const key = pick(r, ['folderId', 'folderID', 'activeLoop', 'id', 'fileName']);
      m[key] = ids.length > 0 && r.nextBool() ? pick(r, ids) : `FFFFFFFF-0000-4000-8000-${r.nextInt(1 << 30)}`;
      break;
    }
    case 'extremeValue':
      return [extremeText(r, JSON.stringify(j)), damage];
    case 'versionNumber':
      if (isMap(j)) j['formatVersion'] = pick(r, [0, 1, 3, 99, -2, '2', 2.5, null]);
      break;
    case 'missingStamp': {
      const stamps = nodes
        .map(([n]) => n)
        .filter(isMap)
        .map((n) => n['stamps'])
        .filter((s): s is JsonMap => isMap(s) && Object.keys(s).length > 0);
      if (stamps.length > 0) {
        const s = pick(r, stamps);
        if (r.nextBool()) {
          delete s[pick(r, Object.keys(s))];
        } else {
          s[pick(r, Object.keys(s))] = pick(r, [
            '99999999999999999999-0-a',
            '-5-0-a',
            '1-x-a',
            '8640000000000001-0-a',
            '1-2147483648-a',
            '',
          ]);
        }
      }
      break;
    }
    case 'truncated': {
      const b = encode(j);
      return [b.slice(0, r.nextInt(b.length)), damage];
    }
  }
  return [encode(j), damage];
}

/** Replaces a number in `text` with an extreme one that JSON allows but is read as infinity, as a value beyond 64 bits
 *  or as a huge negative number. */
export function extremeText(r: Random, text: string): Uint8Array {
  const numbers = [...text.matchAll(/(?<=[:[,]\s*)-?\d+(\.\d+)?(e[+-]?\d+)?/g)];
  if (numbers.length === 0) return new TextEncoder().encode(text);
  const m = pick(r, numbers);
  const value = pick(r, ['1e400', '-1e400', '123456789012345678901234567890', '-9223372036854775809', '1e-400']);
  return new TextEncoder().encode(text.slice(0, m.index) + value + text.slice(m.index + m[0].length));
}
