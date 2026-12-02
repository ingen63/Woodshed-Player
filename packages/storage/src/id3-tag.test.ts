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
