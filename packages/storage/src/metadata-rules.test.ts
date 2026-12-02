// #173: rules of the metadata reader (#16/AK4, #91, #96, #141) that the tests of the Flutter app leave implicit (found
// by mutation testing of the port, make mutants-ts). Each states the behaviour of the Dart code it checks. Generated
// bytes only, no real audio.
import { describe, expect, it } from 'vitest';
import { readMetadata } from './metadata.ts';
import {
  type Bytes,
  backCover,
  be,
  codeUnits,
  cover,
  flac,
  frame,
  id3,
  id3v1,
  info,
  latin1,
  le32,
  m4a,
  rawFlac,
  rawId3,
  syncsafe,
  text,
  utf8,
  vorbis,
  wav,
} from './testing/metadata-files.ts';

const x = text(0, 'x');

describe('#173 file types and damaged files', () => {
  it('«WAVE» without «RIFF» is no WAV file', () => {
    const b = new Uint8Array([...codeUnits('XXXX'), 0, 0, 0, 0, ...codeUnits('WAVE'), ...id3v1({ title: 'V1' })]);
    expect(readMetadata(b).title).toBe('V1');
  });

  it('a file cut within the ID3 header has no metadata', () => {
    for (const b of [codeUnits('ID3'), [...codeUnits('ID3'), 3, 0, 0]]) {
      const m = readMetadata(new Uint8Array(b));
      expect([m.title, m.artist, m.album, m.year, m.artwork]).toEqual([null, null, null, null, null]);
    }
  });

  it('#91 a FLAC block whose lengths point beyond the file ends the reading', () => {
    const second = vorbis([utf8('TITLE=x')]);
    const vendorTooLong = [...le32(0x7fffffff)];
    const entryTooLong = [...le32(0), ...le32(1), ...le32(0x7fffffff)];
    for (const first of [vendorTooLong, entryTooLong]) {
      expect(
        readMetadata(
          rawFlac([
            [4, first],
            [4, second],
          ]),
        ).title,
      ).toBeNull();
    }
  });

  it('FLAC: nothing after the last block, nor a block longer than the file', () => {
    const tail = vorbis([utf8('TITLE=x')]);
    const after = rawFlac([[4, vorbis([])]], { tail: [4 | 0x80, ...be(tail.length, 3), ...tail] });
    expect(readMetadata(after).title).toBeNull();
    const long = rawFlac([[4, tail]]);
    long.set(be(tail.length + 1, 3), 5);
    expect(readMetadata(long).title).toBeNull();
  });

  it('a field name with a byte order mark is another name', () => {
    expect(readMetadata(flac({ comments: ['﻿TITLE=x'] })).title).toBeNull();
  });
});

describe('#173 ID3v2', () => {
  it('only versions 2 to 4 are read', () => {
    for (const major of [1, 5])
      expect(readMetadata(rawId3(major, frame(4, 'TIT2', x))).title, String(major)).toBeNull();
  });

  it('an empty text frame is no value, the next frame is read', () => {
    const m = readMetadata(
      id3(3, [
        ['TIT2', [0]],
        ['TPE1', text(0, 'y')],
      ]),
    );
    expect([m.title, m.artist]).toEqual([null, 'y']);
  });

  it('frames of more than 255 bytes (v2.3 sizes are not syncsafe)', () => {
    const long = 'a'.repeat(300);
    const m = readMetadata(
      id3(3, [
        ['TIT2', text(0, long)],
        ['TPE1', text(0, 'y')],
      ]),
    );
    expect([m.title, m.artist]).toEqual([long, 'y']);
  });

  it('the tag size uses all four bytes', () => {
    const big = (1 << 21) + (1 << 14);
    const size = 10 + big + 10 + x.length;
    const b = new Uint8Array(10 + size);
    b.set([...codeUnits('ID3'), 3, 0, 0, ...syncsafe(size)]);
    b.set([...codeUnits('PRIV'), ...be(big, 4), 0, 0], 10);
    b.set([...codeUnits('TIT2'), ...be(x.length, 4), 0, 0, ...x], 20 + big);
    expect(readMetadata(b).title).toBe('x');
  });

  it('a tag claiming more than the file is read as far as it goes', () => {
    const b = rawId3(3, frame(3, 'TIT2', x));
    b.set(syncsafe(1000), 6);
    expect(readMetadata(b).title).toBe('x');
  });

  it('v2.2: flag 0x40 is no extended header, the last frame may be short', () => {
    const tt2 = [...codeUnits('TT2'), ...be(2, 3), 0, 0x78];
    expect(readMetadata(rawId3(2, tt2, 0x40)).title).toBe('x');
    expect(readMetadata(rawId3(2, tt2)).title).toBe('x');
  });

  it('padding ends the tag, as does a frame of size 0', () => {
    const fake = [0, ...codeUnits('xxx'), ...be(2, 4), 0, 0, 0, 0];
    expect(readMetadata(rawId3(3, [...fake, ...frame(3, 'TIT2', x)])).title).toBeNull();
    const empty = [...codeUnits('TPE1'), 0, 0, 0, 0, 0, 0];
    expect(readMetadata(rawId3(3, [...empty, ...frame(3, 'TIT2', x)])).title).toBeNull();
  });

  it('v2.4: a frame that is only its data length indicator is skipped', () => {
    const b = rawId3(4, [...frame(4, 'TPE1', [0, 0, 0, 0], 0x01), ...frame(4, 'TIT2', x)]);
    expect(readMetadata(b).title).toBe('x');
  });

  it('a picture frame that cannot be read is skipped, the picture before stays', () => {
    const back = [0, ...codeUnits('image/jpeg'), 0, 0, 0, ...backCover];
    const mimeOnly = [0, ...codeUnits('img'), 0];
    const m = readMetadata(
      id3(3, [
        ['APIC', back],
        ['APIC', mimeOnly],
        ['TIT2', x],
      ]),
    );
    expect(m.title).toBe('x');
    expect(m.artwork).toEqual(backCover);
  });

  it('v2.2 PIC and a UTF-16BE description', () => {
    const pic = [0, ...codeUnits('JPG'), 3, 0, ...cover];
    expect(readMetadata(rawId3(2, [...codeUnits('PIC'), ...be(pic.length, 3), ...pic])).artwork).toEqual(cover);
    // the front cover wins over a back cover before it
    const back = [0, ...codeUnits('JPG'), 0, 0, ...backCover];
    const both = [
      ...codeUnits('PIC'),
      ...be(back.length, 3),
      ...back,
      ...codeUnits('PIC'),
      ...be(pic.length, 3),
      ...pic,
    ];
    expect(readMetadata(rawId3(2, both)).artwork).toEqual(cover);
    expect(
      readMetadata(
        flac({
          pictures: [
            [3, cover],
            [0, backCover],
          ],
        }),
      ).artwork,
    ).toEqual(cover);
    // of two front covers the first one wins
    expect(
      readMetadata(
        flac({
          pictures: [
            [3, cover],
            [3, backCover],
          ],
        }),
      ).artwork,
    ).toEqual(cover);
    // a picture that is not the front cover keeps the first one
    expect(
      readMetadata(
        flac({
          pictures: [
            [0, backCover],
            [4, cover],
          ],
        }),
      ).artwork,
    ).toEqual(backCover);
    const be16 = [2, ...codeUnits('image/jpeg'), 0, 3, 0, 0, ...cover];
    expect(readMetadata(id3(3, [['APIC', be16]])).artwork).toEqual(cover);
  });

  it('the artwork is a copy, not a view of the file', () => {
    const b = id3(3, [['APIC', [0, ...codeUnits('image/jpeg'), 0, 3, 0, ...cover]]]);
    const fromFlac = flac({ pictures: [[3, cover]] });
    const m = readMetadata(b);
    const f = readMetadata(fromFlac);
    b.fill(0);
    fromFlac.fill(0);
    expect(m.artwork).toEqual(cover);
    expect(f.artwork).toEqual(cover);
  });
});

describe('#173 WAV and MP4', () => {
  it('chunk sizes use all four bytes', () => {
    const len = 0x01010101;
    const list = info([['INAM', [...latin1('x'), 0]]]);
    const b = new Uint8Array(12 + 8 + len + 1 + 8 + list.length);
    // the skipped data are no chunks of length 0 (0xff: lengths beyond the file)
    b.fill(0xff);
    b.set([...codeUnits('RIFF'), ...le32(b.length - 8), ...codeUnits('WAVE'), ...codeUnits('junk'), ...le32(len)]);
    b.set([...codeUnits('LIST'), ...le32(list.length), ...list], 20 + len + 1);
    expect(readMetadata(b).title).toBe('x');
  });

  it('only LIST/INFO holds INFO fields; «ID3 » in capitals holds a tag', () => {
    const entries: [string, Bytes][] = [['INAM', [...latin1('x'), 0]]];
    expect(readMetadata(wav([['junk', info(entries)]])).title).toBeNull();
    expect(readMetadata(wav([['LIST', [...codeUnits('adtl'), ...info(entries).slice(4)]]])).title).toBeNull();
    expect(readMetadata(wav([['ID3 ', [...rawId3(3, frame(3, 'TIT2', x))]]])).title).toBe('x');
    const noMagic = [...rawId3(3, frame(3, 'TIT2', x))];
    noMagic[0] = 0x58;
    expect(readMetadata(wav([['id3 ', noMagic]])).title).toBeNull();
  });

  it('an atom smaller than its header ends the search', () => {
    expect(readMetadata(m4a('1999', [0, 0, 0, 4])).year).toBeNull();
    expect(readMetadata(m4a('1999')).year).toBe(1999);
  });
});
