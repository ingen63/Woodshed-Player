// ID3 tags of the MP3 export (#141/AK8, AK9), as app/lib/library/id3_tag.dart: writes an ID3v2.3 tag and takes the
// tags off an MP3 file so that only its MPEG frames remain. ID3v2.3 with UTF-16 is what Finder, Music and other
// programs read most widely; the year goes into TYER.
import { dartTrim } from './dart.ts';

const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0) & 0xff);

const be32 = (v: number) => [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];

const syncsafe = (v: number) => [(v >>> 21) & 0x7f, (v >>> 14) & 0x7f, (v >>> 7) & 0x7f, v & 0x7f];

/** ID3v2.3 tag with the fields that are set (empty ones are left out); no padding. */
export function id3v2Tag(
  o: {
    title?: string | null;
    artist?: string | null;
    album?: string | null;
    year?: number | null;
  } = {},
): Uint8Array {
  const frames: number[] = [];
  const frame = (id: string, value: string | null | undefined) => {
    const v = dartTrim(value ?? '');
    if (v === '') return;
    // encoding 1: UTF-16 with byte order mark (little endian), no terminator
    const data = [1, 0xff, 0xfe];
    for (let i = 0; i < v.length; i++) {
      const unit = v.charCodeAt(i);
      data.push(unit & 0xff, unit >> 8);
    }
    frames.push(...ascii(id), ...be32(data.length), 0, 0, ...data);
  };
  frame('TIT2', o.title);
  frame('TPE1', o.artist);
  frame('TALB', o.album);
  frame('TYER', o.year === null || o.year === undefined ? null : String(o.year).padStart(4, '0'));
  return new Uint8Array([...ascii('ID3'), 3, 0, 0, ...syncsafe(frames.length), ...frames]);
}

/** #141/AK9: the MPEG frames of an MP3 file without its tags: ID3v2 at the start (also several, and a v2.4 footer),
 *  ID3v1 and APEv2 at the end. The audio stays byte for byte (a view of `b`). */
export function mp3Frames(b: Uint8Array): Uint8Array {
  const u = (i: number) => b[i] as number;
  let start = 0;
  // a header beyond the end reads undefined, and a tag that does not fit ends the loop below
  while (u(start) === 0x49 && u(start + 1) === 0x44 && u(start + 2) === 0x33) {
    const size =
      ((u(start + 6) & 0x7f) << 21) |
      ((u(start + 7) & 0x7f) << 14) |
      ((u(start + 8) & 0x7f) << 7) |
      (u(start + 9) & 0x7f);
    const footer = u(start + 3) === 4 && (u(start + 5) & 0x10) !== 0 ? 10 : 0;
    const next = start + 10 + size + footer;
    if (next > b.length) break;
    start = next;
  }
  let end = b.length;
  // `s` at `pos`; the callers make sure it lies within start … end
  const at = (pos: number, s: string) => {
    for (let i = 0; i < s.length; i++) if (u(pos + i) !== s.charCodeAt(i)) return false;
    return true;
  };
  // ID3v1 and APEv2 may come in either order
  for (;;) {
    if (end - 128 >= start && at(end - 128, 'TAG')) {
      end -= 128;
      continue;
    }
    // before `start` (or the file) it is no tag: `end - total >= start` below fails for every total of 32 or more
    if (at(end - 32, 'APETAGEX')) {
      const p = end - 32;
      // footer: size of the tag (items and footer), flags bit 31: there is a header as well
      const size = u(p + 12) + u(p + 13) * 0x100 + u(p + 14) * 0x10000 + u(p + 15) * 0x1000000;
      const total = size + ((u(p + 23) & 0x80) !== 0 ? 32 : 0);
      if (total >= 32 && end - total >= start) {
        end -= total;
        continue;
      }
    }
    break;
  }
  return b.subarray(start, end);
}
