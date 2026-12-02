// Title, artist, album, artwork and year of audio files (#16, #141), as app/lib/library/metadata.dart, without
// dependencies: MP3 (ID3v2.2/2.3/2.4, ID3v1), FLAC (Vorbis comments, PICTURE), WAV (LIST/INFO, id3 chunk) and the
// year of M4A (`©day`). Damaged or missing fields give empty fields, never an exception. A damaged WAV chunk or FLAC
// block keeps the fields read before it (#91); a damaged ID3v2 tag keeps its earlier frames, FLAC blocks and ID3v1
// (#96).
//
// Byte access throws outside the bounds as in Dart (`at`, `sub`): the readers rely on it to stop at damaged data.
import { dartTrim } from './dart.ts';

export class TrackMetadata {
  readonly title: string | null;
  readonly artist: string | null;
  readonly album: string | null;
  readonly artwork: Uint8Array | null;
  /** #141: year of the recording (four digits), null if there is none. */
  readonly year: number | null;

  constructor(o: Partial<Pick<TrackMetadata, 'title' | 'artist' | 'album' | 'artwork' | 'year'>> = {}) {
    this.title = o.title ?? null;
    this.artist = o.artist ?? null;
    this.album = o.album ?? null;
    this.artwork = o.artwork ?? null;
    this.year = o.year ?? null;
  }

  get isEmpty(): boolean {
    return (
      this.title === null && this.artist === null && this.album === null && this.artwork === null && this.year === null
    );
  }

  /** Fills missing fields from `other`. */
  fillFrom(other: TrackMetadata): TrackMetadata {
    return new TrackMetadata({
      title: this.title ?? other.title,
      artist: this.artist ?? other.artist,
      album: this.album ?? other.album,
      artwork: this.artwork ?? other.artwork,
      year: this.year ?? other.year,
    });
  }
}

const EMPTY = new TrackMetadata();

/** #141/AK2: the year at the start of `text` (`1937`, `1937-05-12`, `1937-05-12T20:00`); null without four digits
 *  there or for `0000`. */
export function parseYear(text: string | null | undefined): number | null {
  // Stryker disable next-line StringLiteral: any other text without four digits gives null as well
  const m = /^\s*(\d{4})(?!\d)/.exec(text ?? '');
  if (m === null) return null;
  const year = Number(m[1]);
  return year > 0 ? year : null;
}

export function readMetadata(bytes: Uint8Array): TrackMetadata {
  try {
    const id3 = starts(bytes, 0, 'ID3');
    if (starts(bytes, 0, 'fLaC') || (id3 && flacAfterId3(bytes))) {
      const start = id3 ? 10 + syncsafe(bytes, 6) : 0;
      return readFlac(bytes, start).fillFrom(id3 ? readId3v2(bytes) : EMPTY);
    }
    if (starts(bytes, 0, 'RIFF') && starts(bytes, 8, 'WAVE')) return readWav(bytes);
    if (starts(bytes, 4, 'ftyp')) return readMp4(bytes);
    return (id3 ? readId3v2(bytes) : EMPTY).fillFrom(readId3v1(bytes));
  } catch {
    return EMPTY;
  }
}

// ---------------------------------------------------------------------------
// Helpers

function at(b: Uint8Array, i: number): number {
  const v = b[i];
  // Stryker disable next-line StringLiteral: the message is never shown (a damaged file has no metadata)
  if (v === undefined) throw new RangeError(`index ${i}`);
  return v;
}

function sub(b: Uint8Array, start: number, end = b.length): Uint8Array {
  // Stryker disable next-line ConditionalExpression,CallExpression,StringLiteral: no caller passes a negative start; the message is never shown
  if (start < 0) throw new RangeError(`range ${start}…${end}`);
  // Stryker disable next-line StringLiteral: the message is never shown
  if (end < start || end > b.length) throw new RangeError(`range ${start}…${end}`);
  return b.subarray(start, end);
}

function starts(b: Uint8Array, pos: number, s: string): boolean {
  // a byte beyond the file is undefined, which is no character of `s`
  for (let i = 0; i < s.length; i++) if (b[pos + i] !== s.charCodeAt(i)) return false;
  return true;
}

function syncsafe(b: Uint8Array, pos: number): number {
  return (
    (at(b, pos) & 0x7f) * 0x200000 +
    (at(b, pos + 1) & 0x7f) * 0x4000 +
    (at(b, pos + 2) & 0x7f) * 0x80 +
    (at(b, pos + 3) & 0x7f)
  );
}

function be(b: Uint8Array, pos: number, n: number): number {
  let v = 0;
  for (let i = 0; i < n; i++) v = v * 256 + at(b, pos + i);
  return v;
}

function le32(b: Uint8Array, pos: number): number {
  return at(b, pos) + at(b, pos + 1) * 0x100 + at(b, pos + 2) * 0x10000 + at(b, pos + 3) * 0x1000000;
}

function latin1(b: Uint8Array): string {
  let s = '';
  for (const c of b) s += String.fromCharCode(c);
  return s;
}

const utf8Decoder = new TextDecoder('utf-8', { ignoreBOM: true });
const utf8 = (b: Uint8Array) => utf8Decoder.decode(b);

function flacAfterId3(b: Uint8Array): boolean {
  // a file too short for the size of the tag throws, as reading the tag would
  return starts(b, 10 + syncsafe(b, 6), 'fLaC');
}

function clean(s: string): string | null {
  const t = dartTrim(s.replaceAll('\u0000', ''));
  return t === '' ? null : t;
}

/** Takes off the ID3 «unsynchronisation» (0xFF 0x00 -> 0xFF). */
function deunsync(b: Uint8Array): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < b.length; i++) {
    out.push(at(b, i));
    if (b[i] === 0xff && b[i + 1] === 0x00) i++;
  }
  return new Uint8Array(out);
}

/** Text in ID3 encoding 0 (Latin-1), 1 (UTF-16 with BOM), 2 (UTF-16BE), 3 (UTF-8). */
function decode(encoding: number, b: Uint8Array): string {
  if (encoding === 3) return utf8(b);
  if (encoding !== 1 && encoding !== 2) return latin1(b);
  let bigEndian = encoding === 2;
  let start = 0;
  if (b[0] === 0xff && b[1] === 0xfe) {
    bigEndian = false;
    start = 2;
  } else if (b[0] === 0xfe && b[1] === 0xff) {
    bigEndian = true;
    start = 2;
  }
  let s = '';
  for (let i = start; i + 1 < b.length; i += 2) {
    const hi = bigEndian ? at(b, i) : at(b, i + 1);
    const lo = bigEndian ? at(b, i + 1) : at(b, i);
    s += String.fromCharCode(hi * 256 + lo);
  }
  return s;
}

/** End of a zero-terminated text from `pos` in `encoding` (index of the terminator). */
function terminator(b: Uint8Array, pos: number, encoding: number): number {
  if (encoding === 1 || encoding === 2) {
    // Stryker disable next-line EqualityOperator,ArithmeticOperator: a byte beyond the end is undefined, never a terminator
    for (let i = pos; i + 1 < b.length; i += 2) if (b[i] === 0 && b[i + 1] === 0) return i;
    return b.length;
  }
  // Stryker disable next-line EqualityOperator: a byte beyond the end is undefined, never a terminator
  for (let i = pos; i < b.length; i++) if (b[i] === 0) return i;
  return b.length;
}

// ---------------------------------------------------------------------------
// ID3v2

function readId3v2(bytes: Uint8Array): TrackMetadata {
  const major = at(bytes, 3);
  const flags = at(bytes, 5);
  const size = syncsafe(bytes, 6);
  if (major < 2 || major > 4) return EMPTY;
  let tag = sub(bytes, 10, Math.min(10 + size, bytes.length));
  if ((flags & 0x80) !== 0 && major < 4) tag = deunsync(tag);

  let title: string | null = null;
  let artist: string | null = null;
  let album: string | null = null;
  let year: number | null = null;
  let artwork: { data: Uint8Array; type: number } | null = null;
  const idLen = major === 2 ? 3 : 4;
  const headerLen = major === 2 ? 6 : 10;
  // A damaged extended header or frame ends the tag (#96): the fields read so far stay, and the caller still reads
  // FLAC blocks or the ID3v1 tag.
  try {
    let pos = 0;
    if ((flags & 0x40) !== 0 && major >= 3) pos = major === 3 ? 4 + be(tag, 0, 4) : syncsafe(tag, 0);
    // Stryker disable next-line EqualityOperator,ArithmeticOperator: a frame header that does not fit has no data, and reading past the
    // end throws, which ends the tag as well
    while (pos + headerLen <= tag.length) {
      const id = latin1(sub(tag, pos, pos + idLen));
      if (id.charCodeAt(0) === 0) break; // padding
      const frameSize = major === 2 ? be(tag, pos + 3, 3) : major === 3 ? be(tag, pos + 4, 4) : syncsafe(tag, pos + 4);
      const formatFlags = major === 2 ? 0 : at(tag, pos + 9);
      const dataStart = pos + headerLen;
      const dataEnd = dataStart + frameSize;
      if (frameSize <= 0) break;
      // Stryker disable next-line ConditionalExpression: a frame beyond the tag throws below, which ends the tag too
      if (dataEnd > tag.length) break;
      pos = dataEnd;

      let data = sub(tag, dataStart, dataEnd);
      if (major === 4) {
        if ((formatFlags & 0x0c) !== 0) continue; // compressed or encrypted
        if ((formatFlags & 0x01) !== 0) data = sub(data, 4); // data length indicator
        if ((formatFlags & 0x02) !== 0) data = deunsync(data);
      } else if ((formatFlags & 0xc0) !== 0) {
        continue; // v2.3: compressed or encrypted (the format flags of v2.2 are 0)
      }
      if (data.length === 0) continue;

      switch (id) {
        case 'TIT2':
        case 'TT2':
          title ??= text(data);
          break;
        case 'TPE1':
        case 'TP1':
          artist ??= text(data);
          break;
        case 'TALB':
        case 'TAL':
          album ??= text(data);
          break;
        case 'TYER':
        case 'TYE':
        case 'TDRC':
          year ??= parseYear(text(data));
          break;
        case 'APIC':
        case 'PIC': {
          const pic = picture(data, id === 'PIC');
          if (pic !== null && (artwork === null || (artwork.type !== 3 && pic.type === 3))) artwork = pic;
        }
      }
    }
  } catch {
    // keep the fields read before the damaged part
  }
  return new TrackMetadata({ title, artist, album, artwork: artwork?.data ?? null, year });
}

/** First value of a text frame (v2.4 separates several values with zero). */
function text(data: Uint8Array): string | null {
  const enc = at(data, 0);
  const body = sub(data, 1);
  return clean(decode(enc, sub(body, 0, terminator(body, 0, enc))));
}

/** Picture data and picture type of APIC or PIC (v2.2). */
function picture(d: Uint8Array, v22: boolean): { data: Uint8Array; type: number } | null {
  const enc = at(d, 0);
  let p = 1;
  if (v22) {
    p += 3; // format, e.g. "JPG"
  } else {
    // Stryker disable next-line EqualityOperator: a byte beyond the end is undefined, and the check below sees the end
    while (p < d.length && d[p] !== 0) p++;
    p++; // MIME type
  }
  if (p >= d.length) return null;
  const type = at(d, p++);
  p = terminator(d, p, enc) + (enc === 1 || enc === 2 ? 2 : 1);
  if (p >= d.length) return null;
  return { data: sub(d, p).slice(), type };
}

function readId3v1(b: Uint8Array): TrackMetadata {
  // in a shorter file the position is negative, where no byte is
  if (!starts(b, b.length - 128, 'TAG')) return EMPTY;
  const base = b.length - 128;
  const field = (off: number) => clean(latin1(sub(b, base + off, base + off + 30)));
  return new TrackMetadata({
    title: field(3),
    artist: field(33),
    album: field(63),
    year: parseYear(latin1(sub(b, b.length - 35, b.length - 31))),
  });
}

// ---------------------------------------------------------------------------
// FLAC

function readFlac(b: Uint8Array, start0: number): TrackMetadata {
  let p = start0 + 4;
  let title: string | null = null;
  let artist: string | null = null;
  let album: string | null = null;
  let year: number | null = null;
  let artwork: { data: Uint8Array; type: number } | null = null;
  // Stryker disable next-line EqualityOperator: a block header right at the end has no data
  while (p + 4 <= b.length) {
    const header = at(b, p);
    const last = (header & 0x80) !== 0;
    const type = header & 0x7f;
    const len = be(b, p + 1, 3);
    const start = p + 4;
    if (start + len > b.length) break;
    try {
      if (type === 4) {
        let q = start;
        q += 4 + le32(b, q); // vendor
        const count = le32(b, q);
        q += 4;
        // Stryker disable next-line EqualityOperator: an entry with only its length field is empty and has no field name
        for (let i = 0; i < count && q + 4 <= start + len; i++) {
          const l = le32(b, q);
          q += 4;
          const entry = utf8(sub(b, q, q + l));
          q += l;
          const eq = entry.indexOf('=');
          // Stryker disable next-line ConditionalExpression,EqualityOperator: without «=» (or with it first) the name is empty, no field
          if (eq < 0) continue;
          const value = clean(entry.substring(eq + 1));
          switch (entry.substring(0, eq).toUpperCase()) {
            case 'TITLE':
              title ??= value;
              break;
            case 'ARTIST':
              artist ??= value;
              break;
            case 'ALBUM':
              album ??= value;
              break;
            case 'DATE':
            case 'YEAR':
              year ??= parseYear(value);
          }
        }
      } else if (type === 6) {
        let q = start;
        const picType = be(b, q, 4);
        q += 4;
        q += 4 + be(b, q, 4); // MIME
        q += 4 + be(b, q, 4); // description
        q += 16; // width, height, colour depth, colours
        const dataLen = be(b, q, 4);
        q += 4;
        if (q + dataLen <= start + len && (artwork === null || (artwork.type !== 3 && picType === 3))) {
          artwork = { data: sub(b, q, q + dataLen).slice(), type: picType };
        }
      }
    } catch {
      break; // damaged block (#91): keep the fields read so far
    }
    p = start + len;
    if (last) break;
  }
  return new TrackMetadata({ title, artist, album, artwork: artwork?.data ?? null, year });
}

// ---------------------------------------------------------------------------
// MP4 / M4A (#141): only the year, from moov/udta/meta/ilst/©day/data.

function readMp4(b: Uint8Array): TrackMetadata {
  const day = mp4Path(b, ['moov', 'udta', 'meta', 'ilst', '©day', 'data']);
  // Stryker disable next-line ConditionalExpression,LogicalOperator,EqualityOperator,ArithmeticOperator: a missing or too short atom
  // throws below as well, which gives no metadata either
  if (day === null || day[1] - day[0] < 8) return EMPTY;
  // data: type (4 bytes) and locale (4 bytes), then the text
  return new TrackMetadata({ year: parseYear(utf8(sub(b, day[0] + 8, day[1]))) });
}

/** Contents (start, end) of the atom reached by `path`; null if it is missing. */
function mp4Path(b: Uint8Array, path: string[]): [number, number] | null {
  let range: [number, number] = [0, b.length];
  for (const name of path) {
    const found = mp4Child(b, range[0], range[1], name);
    // Stryker disable next-line ConditionalExpression: null throws on the next line, which gives no metadata either
    if (found === null) return null;
    // `meta` is a full atom: version and flags come before its children
    range = name === 'meta' ? [found[0] + 4, found[1]] : found;
  }
  return range;
}

function mp4Child(b: Uint8Array, start: number, end: number, name: string): [number, number] | null {
  let p = start;
  // Stryker disable next-line EqualityOperator,ArithmeticOperator: an atom of only a header has no content, and reading past the end
  // throws, which gives no metadata either
  while (p + 8 <= end) {
    let size = be(b, p, 4);
    let header = 8;
    if (size === 1) {
      // Stryker disable next-line ConditionalExpression,EqualityOperator,ArithmeticOperator: the size beyond the atom is checked below,
      // beyond the file it throws
      if (p + 16 > end) return null;
      size = be(b, p + 8, 8);
      header = 16;
    } else if (size === 0) {
      size = end - p; // to the end
    }
    if (size < header || p + size > end) return null;
    if (latin1(sub(b, p + 4, p + 8)) === name) return [p + header, p + size];
    p += size;
  }
  return null;
}

// ---------------------------------------------------------------------------
// WAV

function readWav(b: Uint8Array): TrackMetadata {
  let meta = EMPTY;
  let p = 12;
  // Stryker disable next-line EqualityOperator: a chunk header right at the end has no data
  while (p + 8 <= b.length) {
    const id = latin1(sub(b, p, p + 4));
    const len = le32(b, p + 4);
    const start = p + 8;
    const end = Math.min(start + len, b.length);
    if (id === 'LIST' && starts(b, start, 'INFO')) {
      let title: string | null = null;
      let artist: string | null = null;
      let album: string | null = null;
      let q = start + 4;
      // Stryker disable next-line EqualityOperator: a sub-chunk header right at the end has no value
      while (q + 8 <= end) {
        const subId = latin1(sub(b, q, q + 4));
        const l = le32(b, q + 4);
        const v = q + 8 + l <= end ? clean(utf8(sub(b, q + 8, q + 8 + l))) : null;
        switch (subId) {
          case 'INAM':
            title ??= v;
            break;
          case 'IART':
            artist ??= v;
            break;
          case 'IPRD':
            album ??= v;
        }
        q += 8 + l + (l & 1);
      }
      meta = meta.fillFrom(new TrackMetadata({ title, artist, album }));
    } else if ((id === 'id3 ' || id === 'ID3 ') && starts(b, start, 'ID3')) {
      try {
        meta = readId3v2(sub(b, start, end)).fillFrom(meta);
      } catch {
        // damaged or cut ID3 tag (#91): keep the fields from LIST/INFO
      }
    }
    p = start + len + (len & 1);
  }
  return meta;
}
