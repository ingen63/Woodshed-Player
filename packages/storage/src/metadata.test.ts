// Ported from app/test/metadata_test.dart and the year cases of app/test/year_test.dart (same cases, same expected
// values). #16/AK4: title, artist, album and artwork from ID3, FLAC and WAV; #141/AK2: the year.
import { describe, expect, it } from 'vitest';
import { TrackMetadata, parseYear, readMetadata } from './metadata.ts';
import {
  type Bytes,
  apic,
  atom,
  backCover,
  be,
  codeUnits,
  cover,
  flac,
  flacPicture,
  fmtChunk,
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
  utf16be,
  utf16leRaw,
  utf8,
  vorbis,
  wav,
} from './testing/metadata-files.ts';

const read = (b: Bytes | Uint8Array) => readMetadata(b instanceof Uint8Array ? b : new Uint8Array(b));

/** Title of an ID3v2.3 tag with one TIT2 frame holding `data` (encoding byte first). */
const id3Title = (data: Bytes) => read(rawId3(3, frame(3, 'TIT2', data))).title;

const field = (s: string) => s.padEnd(30, '\u0000');
const v1Tag = () => latin1(`TAG${field('V1 Titel')}${field('V1 Band')}${field('V1 Album')}`.padEnd(128, '\u0000'));

describe('metadata', () => {
  it('ID3v2.3 mit UTF-16, Vorderseite bevorzugt', () => {
    const m = read(
      id3(3, [
        ['TIT2', text(1, 'Übung Nr. 1')],
        ['TPE1', text(1, 'Testband')],
        ['TALB', text(0, 'Testalbum')],
        ['APIC', apic(4, backCover, 1)],
        ['APIC', apic(3, cover, 1)],
      ]),
    );
    expect(m.title).toBe('Übung Nr. 1');
    expect(m.artist).toBe('Testband');
    expect(m.album).toBe('Testalbum');
    expect(m.artwork).toEqual(cover);
  });

  it('ID3v2.4 mit UTF-8, Synchsafe-Grössen, mehrere Werte und Unsynchronisation', () => {
    const long = 'L'.repeat(200); // > 127 bytes: syncsafe size needed
    const m = read(
      id3(
        4,
        [
          ['TIT2', text(3, `${long}\u0000Zweitwert`)],
          ['TPE1', text(3, 'Bänd')],
          ['APIC', apic(0, cover)],
        ],
        { unsync: true },
      ),
    );
    expect(m.title).toBe(long);
    expect(m.artist).toBe('Bänd');
    expect(m.artwork).toEqual(cover);
  });

  it('ID3v2.3 mit Unsynchronisation des ganzen Tags', () => {
    const m = read(
      id3(
        3,
        [
          ['TIT2', text(0, 'A')],
          ['APIC', apic(3, cover)],
        ],
        { unsync: true },
      ),
    );
    expect(m.title).toBe('A');
    expect(m.artwork).toEqual(cover);
  });

  it('ID3v2.2 (TT2, TP1, PIC)', () => {
    const m = read(
      id3(2, [
        ['TT2', text(0, 'Alt')],
        ['TP1', text(0, 'Künstler')],
        ['PIC', [0, ...codeUnits('JPG'), 3, 0, ...cover]],
      ]),
    );
    expect(m.title).toBe('Alt');
    expect(m.artist).toBe('Künstler');
    expect(m.artwork).toEqual(cover);
  });

  it('ID3v1 am Dateiende ergänzt fehlende Felder', () => {
    const m = read([...id3(3, [['TIT2', text(0, 'V2 Titel')]]), ...new Array<number>(100).fill(0), ...v1Tag()]);
    expect(m.title).toBe('V2 Titel');
    expect(m.artist).toBe('V1 Band');
    expect(m.album).toBe('V1 Album');
  });

  it('FLAC: Vorbis-Kommentare und PICTURE', () => {
    const m = read(
      flac({
        comments: ['title=Sinus', 'ARTIST=Testband', 'Album=Tests', 'kaputt'],
        pictures: [
          [4, backCover],
          [3, cover],
        ],
      }),
    );
    expect(m.title).toBe('Sinus');
    expect(m.artist).toBe('Testband');
    expect(m.album).toBe('Tests');
    expect(m.artwork).toEqual(cover);
  });

  it('FLAC mit vorangestelltem ID3', () => {
    const tag = id3(3, [['TPE1', text(0, 'Aus ID3')]]);
    const m = read([...tag.subarray(0, tag.length - 4), ...flac({ comments: ['TITLE=Aus FLAC'] })]);
    expect(m.title).toBe('Aus FLAC');
    expect(m.artist).toBe('Aus ID3');
  });

  it('ohne Angaben oder Unsinn: leer, keine Ausnahme', () => {
    expect(read([]).isEmpty).toBe(true);
    expect(read(Array.from({ length: 500 }, (_, i) => (i * 7) & 255)).isEmpty).toBe(true);
    // cut tag
    const cut = id3(3, [['TIT2', text(0, 'Abgeschnitten')]]);
    expect(() => readMetadata(cut.subarray(0, 15))).not.toThrow();
    // cut FLAC
    const f = flac({ comments: ['TITLE=x'], pictures: [[3, cover]] });
    expect(() => readMetadata(f.subarray(0, f.length - 8))).not.toThrow();
  });

  // #61: one rule per test, found by mutation testing (make mutants).
  describe('#16/AK4 metadata: general rules (#61)', () => {
    it('metadata is empty only without any field', () => {
      expect(new TrackMetadata().isEmpty).toBe(true);
      expect(new TrackMetadata({ title: 't' }).isEmpty).toBe(false);
      expect(new TrackMetadata({ artist: 'a' }).isEmpty).toBe(false);
      expect(new TrackMetadata({ album: 'b' }).isEmpty).toBe(false);
      expect(new TrackMetadata({ artwork: cover }).isEmpty).toBe(false);
      expect(new TrackMetadata({ year: 1937 }).isEmpty).toBe(false);
    });

    it('a RIFF file that is not WAVE is read for ID3v1 like any file', () => {
      const v1 = latin1(`TAG${field('V1')}`.padEnd(128, '\u0000'));
      expect(read([...wav([['data', new Array<number>(20).fill(1)]], 'AVI '), ...v1]).title).toBe('V1');
    });

    it('a file of exactly 128 bytes can be an ID3v1 tag', () => {
      const v1 = latin1(`TAG${'Kurz'.padEnd(30, ' ')}`.padEnd(128, ' '));
      expect(v1.length).toBe(128);
      expect(read(v1).title).toBe('Kurz');
    });
  });

  describe('#16/AK4 ID3v2 text encodings (#61)', () => {
    it('UTF-16 with little-endian BOM', () => {
      expect(id3Title([1, 0xff, 0xfe, ...utf16leRaw('Ab')])).toBe('Ab');
    });

    it('UTF-16 with big-endian BOM', () => {
      expect(id3Title([1, 0xfe, 0xff, ...utf16be('Ab')])).toBe('Ab');
    });

    it('encoding 1 without BOM is little endian', () => {
      expect(id3Title([1, ...utf16leRaw('Ab')])).toBe('Ab');
      // first character U+FF41: bytes 0x41 0xff, not a big-endian BOM
      expect(id3Title([1, ...utf16leRaw('ａb')])).toBe('ａb');
      // first character þ: bytes 0xfe 0x00, not a big-endian BOM
      expect(id3Title([1, ...utf16leRaw('þb')])).toBe('þb');
      // first character ÿ: bytes 0xff 0x00, not a little-endian BOM
      expect(id3Title([1, ...utf16leRaw('ÿb')])).toBe('ÿb');
    });

    it('encoding 2 is big endian; a BOM overrides it', () => {
      expect(id3Title([2, ...utf16be('Ab')])).toBe('Ab');
      // first character þ: bytes 0x00 0xfe, not a little-endian BOM
      expect(id3Title([2, ...utf16be('þb')])).toBe('þb');
      expect(id3Title([2, 0xff, 0xfe, ...utf16leRaw('Ab')])).toBe('Ab');
    });

    it('a UTF-16 text that is only a BOM is empty', () => {
      expect(id3Title([1, 0xfe, 0xff])).toBeNull();
      expect(id3Title([1, 0xff, 0xfe])).toBeNull();
      expect(id3Title([2, 0xff, 0xfe])).toBeNull();
    });

    it('an odd trailing byte of UTF-16 is ignored', () => {
      expect(id3Title([1, 0xff, 0xfe, ...utf16leRaw('Ab'), 0x00])).toBe('Ab');
    });

    it('UTF-16 ends at a double zero on a character boundary', () => {
      // Ā is 0x00 0x01 in little endian: its zero byte is no terminator
      expect(id3Title([1, 0xff, 0xfe, ...utf16leRaw('Ā'), 0, 0, ...utf16leRaw('B')])).toBe('Ā');
    });

    it('broken UTF-8 is read with replacement characters', () => {
      expect(id3Title([3, 0x41, 0xc3])).toBe('A�');
    });
  });

  describe('#16/AK4 ID3v2 structure (#61)', () => {
    it('versions other than 2.2 to 2.4 are not read', () => {
      const body = frame(4, 'TIT2', text(0, 'Neu'));
      expect(read(rawId3(5, body)).title).toBeNull();
      expect(read(rawId3(4, body)).title).toBe('Neu');
    });

    it('the last frame may end exactly at the end of the tag', () => {
      for (const major of [2, 3, 4]) {
        const m = read(
          id3(
            major,
            [
              [major === 2 ? 'TT2' : 'TIT2', text(0, 'T')],
              [major === 2 ? 'TAL' : 'TALB', text(0, 'Ende')],
            ],
            { padding: 0 },
          ),
        );
        expect(m.title, `v2.${major}`).toBe('T');
        expect(m.album, `v2.${major}`).toBe('Ende');
      }
    });

    it('a frame larger than the tag ends reading; earlier frames stay', () => {
      const body = [
        ...frame(3, 'TIT2', text(0, 'Davor')),
        ...codeUnits('TPE1'),
        ...be(1000, 4),
        0,
        0,
        0,
        ...codeUnits('x'),
      ];
      const m = read(rawId3(3, body));
      expect(m.title).toBe('Davor');
      expect(m.artist).toBeNull();
    });

    it('a frame of size 0 ends reading like padding', () => {
      const body = [...frame(3, 'TPE1', []), ...frame(3, 'TIT2', text(0, 'Danach'))];
      expect(read(rawId3(3, body)).title).toBeNull();
    });

    it('v2.3: the extended header is skipped', () => {
      const ext = [...be(6, 4), ...new Array<number>(6).fill(0)];
      expect(read(rawId3(3, [...ext, ...frame(3, 'TIT2', text(0, 'Erw'))], 0x40)).title).toBe('Erw');
    });

    it('v2.4: the extended header is skipped (size includes itself)', () => {
      const ext = [...syncsafe(6), 1, 0];
      expect(read(rawId3(4, [...ext, ...frame(4, 'TIT2', text(0, 'Erw4'))], 0x40)).title).toBe('Erw4');
    });

    it('v2.4 unsynchronises per frame, never the whole tag', () => {
      // header flag set, frame without its unsync flag: data stays as it is
      expect(read(rawId3(4, frame(4, 'APIC', apic(3, cover)), 0x80)).artwork).toEqual(cover);
    });

    it('v2.4 per-frame unsync: 0xff 0x00 inside and 0xff at the end', () => {
      const data = [0, 0x41, 0xff, 0x00, 0x42, 0xff];
      expect(read(rawId3(4, frame(4, 'TIT2', data, 0x02))).title).toBe('AÿBÿ');
    });

    it('v2.4: a data length indicator is skipped', () => {
      const data = [...syncsafe(2), ...text(0, 'L')];
      expect(read(rawId3(4, frame(4, 'TIT2', data, 0x01))).title).toBe('L');
    });

    it('compressed or encrypted frames are skipped', () => {
      for (const [major, flags] of [
        [3, 0x80],
        [3, 0x40],
        [4, 0x08],
        [4, 0x04],
      ] as const) {
        const body = [...frame(major, 'TIT2', text(0, 'Gepackt'), flags), ...frame(major, 'TIT2', text(0, 'Klar'))];
        expect(read(rawId3(major, body)).title, `v2.${major} flags ${flags}`).toBe('Klar');
      }
    });
  });

  describe('#16/AK4 ID3v2 pictures (#61)', () => {
    it('of two front covers the first one wins', () => {
      const m = read(
        id3(3, [
          ['APIC', apic(3, cover)],
          ['APIC', apic(3, backCover)],
        ]),
      );
      expect(m.artwork).toEqual(cover);
    });

    it('without a front cover the first picture wins', () => {
      const m = read(
        id3(3, [
          ['APIC', apic(4, cover)],
          ['APIC', apic(5, backCover)],
        ]),
      );
      expect(m.artwork).toEqual(cover);
    });

    it('a front cover after it replaces another picture', () => {
      const m = read(
        id3(3, [
          ['APIC', apic(4, backCover)],
          ['APIC', apic(3, cover)],
        ]),
      );
      expect(m.artwork).toEqual(cover);
    });

    it('a broken picture frame is skipped, other frames stay', () => {
      for (const broken of [
        [0, ...codeUnits('image')], // MIME type without end
        [0, ...codeUnits('image/jpeg'), 0], // no picture type
        [0, ...codeUnits('image/jpeg'), 0, 3, ...codeUnits('Bild'), 0], // no data
      ]) {
        const m = read(
          id3(3, [
            ['TIT2', text(0, 'Mit')],
            ['APIC', broken],
          ]),
        );
        expect(m.title, `${broken}`).toBe('Mit');
        expect(m.artwork, `${broken}`).toBeNull();
      }
    });
  });

  describe('#16/AK4 FLAC (#61)', () => {
    it('the last block may end exactly at the end of the file', () => {
      const f = rawFlac([
        [0, new Array<number>(34).fill(0)],
        [4, vorbis([utf8('TITLE=Ende')])],
      ]);
      expect(read(f).title).toBe('Ende');
    });

    it('without the last-block flag reading stops at the end of the file', () => {
      const f = rawFlac(
        [
          [0, new Array<number>(34).fill(0)],
          [4, vorbis([utf8('TITLE=Offen')])],
        ],
        { lastFlag: false },
      );
      expect(read(f).title).toBe('Offen');
    });

    it('a block larger than the file ends reading; earlier blocks stay', () => {
      const f = [
        ...rawFlac(
          [
            [0, new Array<number>(34).fill(0)],
            [4, vorbis([utf8('TITLE=Davor')])],
          ],
          { lastFlag: false },
        ),
        6,
        ...be(5000, 3),
        ...new Array<number>(12).fill(0xff),
      ];
      const m = read(f);
      expect(m.title).toBe('Davor');
      expect(m.artwork).toBeNull();
    });

    it('only as many comments as the block says are read', () => {
      const m = read(rawFlac([[4, vorbis([utf8('TITLE=Eins'), utf8('ARTIST=Zwei')], 1)]]));
      expect(m.title).toBe('Eins');
      expect(m.artist).toBeNull();
    });

    it('a comment count beyond the block stops at its end', () => {
      const m = read(
        rawFlac([
          [4, vorbis([utf8('TITLE=Eins')], 9)],
          [6, flacPicture(3, cover)],
        ]),
      );
      expect(m.title).toBe('Eins');
      expect(m.artwork).toEqual(cover);
    });

    it('broken UTF-8 in a comment is read with replacement characters', () => {
      expect(read(rawFlac([[4, vorbis([[...utf8('TITLE=A'), 0xc3]])]])).title).toBe('A�');
    });

    it('a picture with a description', () => {
      expect(read(rawFlac([[6, flacPicture(3, cover, 'Vorderseite')]])).artwork).toEqual(cover);
    });

    it('a single picture that is not the front cover is taken', () => {
      expect(read(rawFlac([[6, flacPicture(4, backCover)]])).artwork).toEqual(backCover);
    });

    it('of two pictures without front cover the first one wins', () => {
      const f = rawFlac([
        [6, flacPicture(4, cover)],
        [6, flacPicture(5, backCover)],
      ]);
      expect(read(f).artwork).toEqual(cover);
    });

    it('picture data longer than its block is not taken', () => {
      const pic = flacPicture(3, cover);
      // data length field claims 100 bytes more than the block holds
      const lenAt = pic.length - cover.length - 4;
      pic.splice(lenAt, 4, ...be(cover.length + 100, 4));
      const m = read(
        rawFlac([
          [6, pic],
          [4, vorbis([utf8(`TITLE=${'x'.repeat(200)}`)])],
        ]),
      );
      expect(m.artwork).toBeNull();
      expect(m.title).toBe('x'.repeat(200));
    });
  });

  describe('#16/AK4 WAV (#61)', () => {
    it('LIST/INFO: INAM, IART and IPRD', () => {
      const m = read(
        wav([
          ['fmt ', fmtChunk()],
          [
            'LIST',
            info([
              ['INAM', utf8('Titel')],
              ['IART', utf8('Band')],
              ['IPRD', utf8('Album')],
            ]),
          ],
        ]),
      );
      expect(m.title).toBe('Titel');
      expect(m.artist).toBe('Band');
      expect(m.album).toBe('Album');
    });

    it('odd values and chunks are followed by a pad byte', () => {
      const m = read(
        wav([
          ['junk', [1, 2, 3]],
          [
            'LIST',
            info([
              ['INAM', utf8('abc')],
              ['IART', utf8('Band')],
            ]),
          ],
          ['data', new Array<number>(4).fill(0)],
        ]),
      );
      expect(m.title).toBe('abc');
      expect(m.artist).toBe('Band');
    });

    it('a value reaching past its list is empty, earlier ones stay', () => {
      const list = info([['INAM', utf8('Gut')]]);
      // 10 bytes claimed, 4 there; the next chunk follows the list
      list.push(...codeUnits('IART'), ...le32(10), ...codeUnits('Band'));
      const m = read(
        wav([
          ['LIST', list],
          ['data', new Array<number>(16).fill(0x41)],
        ]),
      );
      expect(m.title).toBe('Gut');
      expect(m.artist).toBeNull();
    });

    it('broken UTF-8 in a value is read with replacement characters', () => {
      expect(read(wav([['LIST', info([['INAM', [0x41, 0xc3]]])]])).title).toBe('A�');
    });

    it('a LIST that is not INFO is not read', () => {
      const adtl = [...codeUnits('adtl'), ...info([['INAM', utf8('X')]]).slice(4)];
      expect(read(wav([['LIST', adtl]])).title).toBeNull();
    });

    it('the first INFO list wins', () => {
      const m = read(
        wav([
          ['LIST', info([['INAM', utf8('Erste')]])],
          [
            'LIST',
            info([
              ['INAM', utf8('Zweite')],
              ['IART', utf8('B')],
            ]),
          ],
        ]),
      );
      expect(m.title).toBe('Erste');
      expect(m.artist).toBe('B');
    });

    it('an id3 chunk (either case) is read and wins over INFO', () => {
      for (const id of ['id3 ', 'ID3 ']) {
        const tag = id3(3, [['TIT2', text(0, 'Aus ID3')]]);
        const m = read(
          wav([
            [
              'LIST',
              info([
                ['INAM', utf8('Aus INFO')],
                ['IART', utf8('Band')],
              ]),
            ],
            [id, [...tag]],
          ]),
        );
        expect(m.title, id).toBe('Aus ID3');
        expect(m.artist, id).toBe('Band');
      }
    });

    it('an id3 chunk too short for the ID3 mark is ignored', () => {
      const m = read(
        wav([
          ['LIST', info([['INAM', utf8('Bleibt')]])],
          ['id3 ', codeUnits('ID')],
        ]),
      );
      expect(m.title).toBe('Bleibt');
    });

    it('an id3 chunk without an ID3 tag is ignored', () => {
      const m = read(
        wav([
          ['LIST', info([['INAM', utf8('Bleibt')]])],
          ['id3 ', [1, 2, 3, 4]],
        ]),
      );
      expect(m.title).toBe('Bleibt');
    });

    it('a chunk named like an id3 chunk only counts with its name', () => {
      const tag = id3(3, [['TIT2', text(0, 'Versteckt')]]);
      expect(read(wav([['junk', [...tag]]])).title).toBeNull();
    });
  });

  describe('#91 damaged block at the end keeps the fields read so far', () => {
    it('#91/AK1 WAV: a damaged or cut id3 chunk keeps LIST/INFO', () => {
      const tag = [...id3(3, [['TIT2', text(0, 'Aus ID3')]])];
      const broken: Bytes[] = [
        codeUnits('ID3'), // only the mark
        [...codeUnits('ID3'), 3, 0], // header cut before the flags
        [...rawId3(3, [0, 0], 0x40)], // extended header beyond the tag
        ...Array.from({ length: 10 }, (_, k) => tag.slice(0, k + 3)), // header cut
      ];
      for (const chunk of broken) {
        for (const pad of [false, true]) {
          // Without pad the chunk ends exactly at the end of the file.
          const f = wav([
            [
              'LIST',
              info([
                ['INAM', utf8('Aus INFO')],
                ['IART', utf8('Band')],
              ]),
            ],
            ['id3 ', chunk],
          ]);
          const bytes = chunk.length % 2 === 1 && !pad ? f.subarray(0, f.length - 1) : f;
          const m = readMetadata(bytes);
          expect(m.title, `${chunk} pad ${pad}`).toBe('Aus INFO');
          expect(m.artist, `${chunk} pad ${pad}`).toBe('Band');
        }
      }
    });

    it('#91/AK1 WAV: chunks after a damaged id3 chunk are still read', () => {
      const m = read(
        wav([
          ['id3 ', codeUnits('ID3')],
          ['LIST', info([['INAM', utf8('Danach')]])],
        ]),
      );
      expect(m.title).toBe('Danach');
    });

    it('#91/AK2 FLAC: an empty last comment or picture block header at the end keeps earlier blocks', () => {
      for (const type of [4, 6]) {
        const f = rawFlac(
          [
            [0, new Array<number>(34).fill(0)],
            [4, vorbis([utf8('TITLE=Davor')])],
            [6, flacPicture(3, cover)],
          ],
          { lastFlag: false, tail: [type | 0x80, 0, 0, 0] },
        );
        const m = read(f);
        expect(m.title, `type ${type}`).toBe('Davor');
        expect(m.artwork, `type ${type}`).toEqual(cover);
      }
    });

    it('#91/AK2 FLAC: a damaged comment block keeps the entries before', () => {
      const comments = vorbis([utf8('TITLE=Erste'), utf8('ARTIST=Band')]);
      // The second entry claims more bytes than the file holds.
      const f = rawFlac([
        [0, new Array<number>(34).fill(0)],
        [6, flacPicture(3, cover)],
        [4, [...comments.slice(0, comments.length - 15), ...le32(9999)]],
      ]);
      const m = read(f);
      expect(m.title).toBe('Erste');
      expect(m.artist).toBeNull();
      expect(m.artwork).toEqual(cover);
    });
  });

  describe('#96 damaged ID3v2 tag at the start keeps the other fields', () => {
    /** ID3v2 tags that are damaged right at the start, so no frame is read. */
    const damaged = [
      rawId3(3, [0, 0], 0x40), // extended header beyond the tag
      rawId3(4, [0, 0], 0x40), // the same in v2.4
      // v2.4 frame with a data length indicator but shorter than 4 bytes
      rawId3(4, frame(4, 'TIT2', [0, 1], 0x01)),
    ];

    it('#96/AK1 FLAC: a damaged ID3v2 tag before fLaC keeps the blocks', () => {
      for (const tag of damaged) {
        const m = read([...tag, ...flac({ comments: ['TITLE=Aus FLAC', 'ARTIST=Band'], pictures: [[3, cover]] })]);
        expect(m.title, `${tag}`).toBe('Aus FLAC');
        expect(m.artist, `${tag}`).toBe('Band');
        expect(m.artwork, `${tag}`).toEqual(cover);
      }
    });

    it('#96/AK2 MP3: a damaged ID3v2 tag at the start keeps ID3v1', () => {
      for (const tag of damaged) {
        const m = read([...tag, 0xff, 0xfb, 0x90, 0x00, ...new Array<number>(100).fill(0), ...v1Tag()]);
        expect(m.title, `${tag}`).toBe('V1 Titel');
        expect(m.artist, `${tag}`).toBe('V1 Band');
        expect(m.album, `${tag}`).toBe('V1 Album');
      }
    });

    it('#96/AK3 frames before the damaged frame are kept', () => {
      const tag = rawId3(4, [
        ...frame(4, 'TIT2', text(0, 'Davor')),
        ...frame(4, 'APIC', apic(3, cover)),
        ...frame(4, 'TPE1', [0, 1], 0x01), // damaged
        ...frame(4, 'TALB', text(0, 'Danach')),
      ]);
      const m = read(tag);
      expect(m.title).toBe('Davor');
      expect(m.artwork).toEqual(cover);
      expect(m.artist).toBeNull();
      expect(m.album).toBeNull();

      // Before FLAC the frames read so far fill fields the blocks lack.
      const f = read([...tag, ...flac({ comments: ['ARTIST=Band'] })]);
      expect(f.title).toBe('Davor');
      expect(f.artist).toBe('Band');
      expect(f.artwork).toEqual(cover);
    });
  });
});

describe('#141/AK2 parseYear', () => {
  it('four digits at the start', () => {
    expect(parseYear('1937')).toBe(1937);
    expect(parseYear(' 1937 ')).toBe(1937);
    expect(parseYear('1937-05-12')).toBe(1937);
    expect(parseYear('1937-05-12T20:00:00Z')).toBe(1937);
  });
  it('no year', () => {
    expect(parseYear(null)).toBeNull();
    expect(parseYear('')).toBeNull();
    expect(parseYear('37')).toBeNull();
    expect(parseYear('19370')).toBeNull();
    expect(parseYear('ca. 1937')).toBeNull();
    expect(parseYear('0000')).toBeNull();
    expect(parseYear('0001')).toBe(1);
  });
});

describe('#141/AK2 year from the tag', () => {
  it('ID3v2.3 TYER', () => {
    expect(read(id3(3, [['TYER', text(0, '1937')]])).year).toBe(1937);
  });
  it('ID3v2.4 TDRC with a date', () => {
    expect(read(id3(4, [['TDRC', text(3, '1937-05-12')]])).year).toBe(1937);
  });
  it('ID3v2.2 TYE', () => {
    expect(read(id3(2, [['TYE', text(0, '1940')]])).year).toBe(1940);
  });
  it('the first year frame counts', () => {
    const m = read(
      id3(3, [
        ['TYER', text(0, '1937')],
        ['TDRC', text(0, '1999')],
      ]),
    );
    expect(m.year).toBe(1937);
  });
  it('ID3v1 without ID3v2', () => {
    expect(read([0xff, 0xfb, 0x90, 0, ...id3v1({ year: '1928' })]).year).toBe(1928);
  });
  it('ID3v1 fills a year missing in ID3v2, ID3v2 wins otherwise', () => {
    const v1 = id3v1({ year: '1928' });
    expect(read([...id3(3, [['TIT2', text(0, 'T')]]), ...v1]).year).toBe(1928);
    expect(read([...id3(3, [['TYER', text(0, '1937')]]), ...v1]).year).toBe(1937);
  });
  it('ID3v1 with an empty or invalid year', () => {
    expect(read(id3v1()).year).toBeNull();
    expect(read(id3v1({ year: 'abcd' })).year).toBeNull();
  });
  it('FLAC DATE and YEAR', () => {
    expect(read(flac({ comments: ['TITLE=T', 'DATE=1937-05-12'] })).year).toBe(1937);
    expect(read(flac({ comments: ['year=1941'] })).year).toBe(1941);
  });
  it('M4A ©day', () => {
    expect(read(m4a('1937')).year).toBe(1937);
    expect(read(m4a('1937-05-12T00:00:00Z')).year).toBe(1937);
  });
  it('M4A with a broken UTF-8 byte after the year', () => {
    const file = [
      ...atom('ftyp', codeUnits('M4A ')),
      ...atom(
        'moov',
        atom(
          'udta',
          atom('meta', [
            0,
            0,
            0,
            0,
            ...atom('ilst', atom('©day', atom('data', [0, 0, 0, 1, 0, 0, 0, 0, ...codeUnits('1937'), 0xff]))),
          ]),
        ),
      ),
    ];
    expect(read(file).year).toBe(1937);
  });
  it('M4A: an atom of size 0 reaches to the end of its parent', () => {
    const whole = m4a('1966');
    const mdat = atom('mdat', [1, 2, 3]);
    // moov (after ftyp, 16 bytes) is last and has size 0: it reaches to the end of the file
    const file = whole.slice(0, whole.length - mdat.length);
    file.set([0, 0, 0, 0], 16);
    expect(read(file).year).toBe(1966);
  });
  it('M4A: an empty atom (only its header) before moov is skipped', () => {
    expect(read(m4a('1971', atom('free', []))).year).toBe(1971);
  });
  it('M4A without ©day, or with a free atom before moov', () => {
    expect(read(m4a(null)).year).toBeNull();
    expect(read(m4a('1950', atom('free', [0, 0]))).year).toBe(1950);
  });
  it('damaged M4A gives no year and no exception', () => {
    const whole = m4a('1937');
    for (let n = 0; n < whole.length; n += 7) expect(() => readMetadata(whole.subarray(0, n))).not.toThrow();
    // an atom claiming more than the file
    const broken = whole.slice();
    broken[3 + 16] = 0xff;
    expect(read(broken).year).toBeNull();
  });
  it('M4A with a 64-bit atom size', () => {
    const day = atom('©day', atom('data', [0, 0, 0, 1, 0, 0, 0, 0, ...codeUnits('1960')]));
    const ilst = [...be(1, 4), ...codeUnits('ilst'), ...be(16 + day.length, 8), ...day];
    const file = [
      ...atom('ftyp', codeUnits('M4A ')),
      ...atom('moov', atom('udta', atom('meta', [0, 0, 0, 0, ...ilst]))),
    ];
    expect(read(file).year).toBe(1960);
  });
});
