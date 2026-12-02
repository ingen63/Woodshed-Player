// Ported from app/test/export_test.dart, groups #141/AK8 and #141/AK9 (same cases, same expected values).
import { describe, expect, it } from 'vitest';
import { id3v2Tag, mp3Frames } from './id3-tag.ts';
import { readMetadata } from './metadata.ts';
import { ape, codeUnits, id3, id3v1Filled as id3v1, mpegFrames as frames, text } from './testing/metadata-files.ts';

const bytes = (...parts: ArrayLike<number>[]) => new Uint8Array(parts.flatMap((p) => Array.from(p)));

describe('#141/AK8 id3v2Tag', () => {
  it('is read back with title, artist, album and year', () => {
    const tag = id3v2Tag({ title: 'Minor Swing', artist: 'Trío', album: 'Live', year: 1937 });
    expect([...tag.subarray(0, 5)]).toEqual([0x49, 0x44, 0x33, 3, 0]);
    const m = readMetadata(bytes(tag, frames));
    expect(m.title).toBe('Minor Swing');
    expect(m.artist).toBe('Trío');
    expect(m.album).toBe('Live');
    expect(m.year).toBe(1937);
  });
  it('fields that are not set are left out', () => {
    const tag = id3v2Tag({ title: 'T', artist: ' ', year: null });
    const m = readMetadata(bytes(tag, frames));
    expect(m.title).toBe('T');
    expect(m.artist).toBeNull();
    expect(m.album).toBeNull();
    expect(m.year).toBeNull();
    expect(String.fromCharCode(...tag).includes('TPE1')).toBe(false);
    expect(id3v2Tag().length).toBe(10);
  });
  it('the size in the header is the size of the frames', () => {
    const tag = id3v2Tag({ title: 'Title' });
    const size =
      ((tag[6] as number) << 21) | ((tag[7] as number) << 14) | ((tag[8] as number) << 7) | (tag[9] as number);
    expect(size).toBe(tag.length - 10);
  });
});

describe('#141/AK9 mp3Frames', () => {
  it('without tags the file stays', () => {
    expect(mp3Frames(frames)).toEqual(frames);
  });
  it('takes off ID3v2, ID3v1 and APEv2', () => {
    const tagged = bytes(id3(3, [['TIT2', text(0, 'Old')]]).subarray(0, 10 + 20 + 11), frames, ape(), id3v1());
    const withTag = bytes(id3v2Tag({ title: 'Old' }), frames, ape(), id3v1());
    expect(mp3Frames(withTag)).toEqual(frames);
    expect(mp3Frames(bytes(id3v2Tag({ title: 'X' }), frames, id3v1(), ape(false)))).toEqual(frames);
    expect(tagged.length).toBeGreaterThan(frames.length);
  });
  it('several ID3v2 tags and a v2.4 footer', () => {
    const v24 = [...codeUnits('ID3'), 4, 0, 0x10, 0, 0, 0, 2, 0, 0, ...codeUnits('3DI'), 4, 0, 0x10, 0, 0, 0, 2];
    expect(mp3Frames(bytes(id3v2Tag({ title: 'A' }), v24, frames))).toEqual(frames);
  });
  it('a tag claiming more than the file is left as it is', () => {
    const b = bytes(codeUnits('ID3'), [3, 0, 0, 0x7f, 0x7f, 0x7f, 0x7f], frames);
    expect(mp3Frames(b)).toEqual(b);
  });
  it('a tag exactly at the bounds', () => {
    // only an empty ID3v2 header, only ID3v1, only an APE footer: nothing remains
    expect(mp3Frames(id3v2Tag()).length).toBe(0);
    expect(mp3Frames(bytes(id3v1())).length).toBe(0);
    const apeFooterOnly = ape(false).slice(40); // no items: size 32
    apeFooterOnly[12] = 32;
    expect(mp3Frames(bytes(apeFooterOnly)).length).toBe(0);
    // a file shorter than any tag at the end stays
    const short = new Uint8Array([0xff, 0xfb, 0x90, 0]);
    expect(mp3Frames(short)).toEqual(short);
  });
  it('ID3v2.4 without a footer, v2.3 with the footer bit', () => {
    for (const version of [3, 4]) {
      const noFooter = [...codeUnits('ID3'), version, 0, version === 3 ? 0x10 : 0, 0, 0, 0, 2, 0, 0];
      expect(mp3Frames(bytes(noFooter, frames)), `v2.${version}`).toEqual(frames);
    }
  });
  it('an APE tag claiming more than the file, or less than its footer, stays', () => {
    const big = ape(false);
    big[big.length - 32 + 13] = 0x10; // size 4096 + …
    const b = bytes(frames, big);
    expect(mp3Frames(b)).toEqual(b);
    const tiny = ape(false);
    tiny[tiny.length - 32 + 12] = 0; // size 0
    const t = bytes(frames, tiny);
    expect(mp3Frames(t)).toEqual(t);
  });
  it('only tags give nothing', () => {
    expect(mp3Frames(bytes(id3v2Tag({ title: 'A' }), id3v1())).length).toBe(0);
  });
});

// #173: rules the cases above leave implicit (found by mutation testing of the port, make mutants-ts).
describe('#173 ID3 rules', () => {
  it('the bytes of a tag: UTF-16 LE with byte order mark, the year with four digits', () => {
    expect([...id3v2Tag({ title: 'A', year: 7 })]).toEqual([
      ...codeUnits('ID3'),
      3,
      0,
      0,
      0,
      0,
      0,
      36,
      ...codeUnits('TIT2'),
      0,
      0,
      0,
      5,
      0,
      0,
      1,
      0xff,
      0xfe,
      0x41,
      0,
      ...codeUnits('TYER'),
      0,
      0,
      0,
      11,
      0,
      0,
      1,
      0xff,
      0xfe,
      0x30,
      0,
      0x30,
      0,
      0x30,
      0,
      0x37,
      0,
    ]);
    expect(id3v2Tag({ title: 'A' }).length).toBe(25);
    expect(id3v2Tag({ title: 'A', year: null })).toEqual(id3v2Tag({ title: 'A' }));
  });

  it('only «ID3» starts a tag', () => {
    for (const mark of ['XD3', 'IX3', 'IDX']) {
      const b = bytes(codeUnits(mark), [3, 0, 0, 0, 0, 0, 0], frames);
      expect(mp3Frames(b), mark).toEqual(b);
    }
  });

  it('the size of an ID3v2 tag uses all four bytes', () => {
    for (const size of [1 << 14, 1 << 21]) {
      const b = new Uint8Array(10 + size + frames.length);
      b.set([...codeUnits('ID3'), 3, 0, 0, (size >> 21) & 0x7f, (size >> 14) & 0x7f, (size >> 7) & 0x7f, size & 0x7f]);
      b.set(frames, 10 + size);
      expect(mp3Frames(b)).toEqual(frames);
    }
  });

  it('a «TAG» or «APETAGEX» inside the ID3v2 tag is not taken off', () => {
    const audio = frames.subarray(0, 16);
    for (const [mark, back] of [
      ['TAG', 128],
      ['APETAGEX', 32],
    ] as const) {
      const inner = new Array<number>(200).fill(0);
      const at = 200 + audio.length - back;
      inner.splice(at, mark.length, ...codeUnits(mark));
      inner[at + 12] = 32;
      const b = bytes(codeUnits('ID3'), [3, 0, 0, 0, 0, 1, 0x48], inner, audio);
      expect(b.length).toBe(226);
      expect(mp3Frames(b), mark).toEqual(audio);
    }
  });

  it('the last 32 bytes are an APE footer only with «APETAGEX»', () => {
    const tail = new Array<number>(32).fill(0);
    tail[12] = 32;
    const b = bytes(frames, tail);
    expect(mp3Frames(b)).toEqual(b);
  });

  it('the size of an APE tag uses all four bytes', () => {
    const size = 0x01010140;
    const b = new Uint8Array(frames.length + size);
    b.set(frames);
    b.set([...codeUnits('APETAGEX'), 0xd0, 0x07, 0, 0, 0x40, 0x01, 0x01, 0x01, 0, 0, 0, 0, 0, 0, 0, 0], b.length - 32);
    expect(mp3Frames(b)).toEqual(frames);
  });
});
