// Audio files with tags for the tests, built here (no foreign audio): the helpers of app/test/metadata_test.dart,
// app/test/year_test.dart and app/test/export_test.dart.

export type Bytes = number[];

export const cover = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 1, 2, 3, 0xff, 0xd9]);
export const backCover = new Uint8Array([9, 9, 9]);

export const codeUnits = (s: string): Bytes => Array.from({ length: s.length }, (_, i) => s.charCodeAt(i));
export const latin1 = (s: string): Bytes => codeUnits(s).map((c) => c & 0xff);
export const utf8 = (s: string): Bytes => [...new TextEncoder().encode(s)];

export const syncsafe = (v: number): Bytes => [(v >> 21) & 0x7f, (v >> 14) & 0x7f, (v >> 7) & 0x7f, v & 0x7f];
export const be = (v: number, n: number): Bytes =>
  Array.from({ length: n }, (_, k) => Math.floor(v / 2 ** (8 * (n - 1 - k))) & 0xff);
export const le32 = (v: number): Bytes => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >> 24) & 255];

export const utf16leRaw = (s: string): Bytes => codeUnits(s).flatMap((c) => [c & 0xff, c >> 8]);
export const utf16le = (s: string): Bytes => [0xff, 0xfe, ...utf16leRaw(s)];
export const utf16be = (s: string): Bytes => codeUnits(s).flatMap((c) => [c >> 8, c & 0xff]);

export const padRight = (s: string, n: number, c: string) => s.padEnd(n, c);

function unsync(d: Bytes): Bytes {
  const out: Bytes = [];
  for (let i = 0; i < d.length; i++) {
    out.push(d[i] as number);
    const next = d[i + 1];
    if (d[i] === 0xff && (next === undefined || next === 0 || (next & 0xe0) === 0xe0)) out.push(0);
  }
  return out;
}

/** ID3v2 tag; frames as [id, data]; MP3 data follows. */
export function id3(
  major: number,
  frames: [string, Bytes][],
  { unsync: withUnsync = false, padding = 20 }: { unsync?: boolean; padding?: number } = {},
): Uint8Array {
  const body: Bytes = [];
  for (const [id, data] of frames) {
    let d = data;
    let flags = 0;
    if (withUnsync && major === 4) {
      d = unsync(d);
      flags = 0x02;
    }
    body.push(
      ...codeUnits(id),
      ...(major === 2 ? be(d.length, 3) : major === 3 ? be(d.length, 4) : syncsafe(d.length)),
    );
    if (major > 2) body.push(0, flags);
    body.push(...d);
  }
  let tag = [...body, ...new Array<number>(padding).fill(0)];
  if (withUnsync && major === 3) tag = unsync(tag);
  return new Uint8Array([
    ...codeUnits('ID3'),
    major,
    0,
    withUnsync && major === 3 ? 0x80 : 0,
    ...syncsafe(tag.length),
    ...tag,
    0xff,
    0xfb,
    0x90,
    0x00,
  ]);
}

export const text = (enc: number, s: string): Bytes => [
  enc,
  ...(enc === 0 ? latin1(s) : enc === 1 ? utf16le(s) : utf8(s)),
];

export const apic = (type: number, data: Uint8Array, enc = 0): Bytes => [
  enc,
  ...codeUnits('image/jpeg'),
  0,
  type,
  ...(enc === 1 ? [...utf16le('Bild'), 0, 0] : [...codeUnits('Bild'), 0]),
  ...data,
];

export function flac({
  comments = [],
  pictures = [],
}: {
  comments?: string[];
  pictures?: [number, Uint8Array][];
} = {}): Uint8Array {
  const blocks: Bytes[] = [];
  blocks.push([0, ...be(34, 3), ...new Array<number>(34).fill(0)]); // STREAMINFO
  const vendor = utf8('Testencoder');
  const vc = [...le32(vendor.length), ...vendor, ...le32(comments.length)];
  for (const c of comments) {
    const b = utf8(c);
    vc.push(...le32(b.length), ...b);
  }
  blocks.push([4, ...be(vc.length, 3), ...vc]);
  for (const [type, data] of pictures) {
    const mime = codeUnits('image/jpeg');
    const pic = [
      ...be(type, 4),
      ...be(mime.length, 4),
      ...mime,
      ...be(0, 4),
      ...new Array<number>(16).fill(0),
      ...be(data.length, 4),
      ...data,
    ];
    blocks.push([6, ...be(pic.length, 3), ...pic]);
  }
  const lastBlock = blocks[blocks.length - 1] as Bytes;
  lastBlock[0] = (lastBlock[0] as number) | 0x80;
  return new Uint8Array([...codeUnits('fLaC'), ...blocks.flat(), 0xff, 0xf8]);
}

/** ID3v2 tag with exactly these bytes after the header (frames written by hand). */
export const rawId3 = (major: number, body: Bytes, flags = 0): Uint8Array =>
  new Uint8Array([...codeUnits('ID3'), major, 0, flags, ...syncsafe(body.length), ...body]);

/** One ID3v2.3/2.4 frame with these format flags (second flag byte). */
export const frame = (major: number, id: string, data: Bytes, flags = 0): Bytes => [
  ...codeUnits(id),
  ...(major === 4 ? syncsafe(data.length) : be(data.length, 4)),
  0,
  flags,
  ...data,
];

/** RIFF/WAVE file with these chunks [id, data]; odd chunks get a pad byte. */
export function wav(chunks: [string, Bytes][], form = 'WAVE'): Uint8Array {
  const body: Bytes = [...codeUnits(form)];
  for (const [id, data] of chunks) {
    body.push(...codeUnits(id), ...le32(data.length), ...data);
    if (data.length % 2 === 1) body.push(0);
  }
  return new Uint8Array([...codeUnits('RIFF'), ...le32(body.length), ...body]);
}

/** LIST/INFO data with these sub-chunks [id, raw value]; odd values get a pad byte. */
export const info = (entries: [string, Bytes][]): Bytes => [
  ...codeUnits('INFO'),
  ...entries.flatMap(([id, v]) => [...codeUnits(id), ...le32(v.length), ...v, ...(v.length % 2 === 1 ? [0] : [])]),
];

export const fmtChunk = (): Bytes => [1, 0, 1, 0, ...le32(8000), ...le32(16000), 2, 0, 16, 0];

/** FLAC PICTURE block data. */
export function flacPicture(type: number, data: Uint8Array, desc = ''): Bytes {
  const mime = codeUnits('image/jpeg');
  const d = utf8(desc);
  return [
    ...be(type, 4),
    ...be(mime.length, 4),
    ...mime,
    ...be(d.length, 4),
    ...d,
    ...new Array<number>(16).fill(0),
    ...be(data.length, 4),
    ...data,
  ];
}

/** Vorbis comment block data; `count` defaults to the number of comments. */
export function vorbis(comments: Bytes[], count?: number): Bytes {
  const vendor = utf8('Testencoder');
  return [
    ...le32(vendor.length),
    ...vendor,
    ...le32(count ?? comments.length),
    ...comments.flatMap((c) => [...le32(c.length), ...c]),
  ];
}

/** FLAC from raw blocks [type, data]; `lastFlag` marks the last block. */
export const rawFlac = (blocks: [number, Bytes][], { lastFlag = true, tail = [] as Bytes } = {}): Uint8Array =>
  new Uint8Array([
    ...codeUnits('fLaC'),
    ...blocks.flatMap(([type, data], i) => [
      type | (lastFlag && i === blocks.length - 1 ? 0x80 : 0),
      ...be(data.length, 3),
      ...data,
    ]),
    ...tail,
  ]);

/** ID3v1 tag (128 bytes) with this title and year field. */
export function id3v1({ title = 'V1', year = '' }: { title?: string; year?: string } = {}): Bytes {
  const field = (s: string, n: number) => s.padEnd(n, '\u0000');
  return latin1(`TAG${field(title, 30)}${field('', 30)}${field('', 30)}${field(year, 4)}`.padEnd(128, '\u0000'));
}

export const atom = (type: string, body: Bytes): Bytes => [...be(8 + body.length, 4), ...latin1(type), ...body];

/** M4A with ftyp and moov/udta/meta/ilst/©day/data holding `day`; `before` goes ahead of moov. */
export const m4a = (day: string | null, before: Bytes = []): Uint8Array =>
  new Uint8Array([
    ...atom('ftyp', [...codeUnits('M4A '), 0, 0, 0, 0]),
    ...before,
    ...atom('moov', [
      ...atom('mvhd', new Array<number>(20).fill(0)),
      ...atom(
        'udta',
        atom('meta', [
          0,
          0,
          0,
          0, // version and flags
          ...atom('hdlr', new Array<number>(25).fill(0)),
          ...atom('ilst', [
            ...atom('©nam', atom('data', [0, 0, 0, 1, 0, 0, 0, 0, ...codeUnits('T')])),
            ...(day === null ? [] : atom('©day', atom('data', [0, 0, 0, 1, 0, 0, 0, 0, ...utf8(day)]))),
          ]),
        ]),
      ),
    ]),
    ...atom('mdat', [1, 2, 3]),
  ]);

/** Two MPEG frame headers with some bytes: what an MP3 file holds besides its tags. */
export const mpegFrames = new Uint8Array([
  0xff,
  0xfb,
  0x90,
  0x00,
  ...new Array<number>(20).fill(7),
  0xff,
  0xfb,
  0x90,
  0x00,
  ...new Array<number>(20).fill(9),
]);

/** ID3v1 tag of 128 bytes «TAG» and 125 × «A». */
export const id3v1Filled = (): Bytes => [...codeUnits('TAG'), ...new Array<number>(125).fill(0x41)];

/** APEv2 tag with 40 bytes of items, with or without its header. */
export function ape(header = true): Bytes {
  const items = new Array<number>(40).fill(0x55);
  const block = (isHeader: boolean): Bytes => [
    ...codeUnits('APETAGEX'),
    0xd0,
    0x07,
    0,
    0, // version 2000
    (items.length + 32) & 0xff,
    0,
    0,
    0, // size: items + footer
    1,
    0,
    0,
    0, // one item
    0,
    0,
    0,
    isHeader ? 0xa0 : header ? 0x80 : 0, // flags
    ...new Array<number>(8).fill(0),
  ];
  return [...(header ? block(true) : []), ...items, ...block(false)];
}
