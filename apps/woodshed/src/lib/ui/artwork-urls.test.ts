// #175, #176: the cover of a track in the desktop app, read through the file store and shown as a blob URL.
import { describe, expect, it } from 'vitest';
import { ArtworkUrls, nameInFolder } from './artwork-urls.svelte.ts';

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('#176 covers in the desktop app', () => {
  it('the name of a path in the library folder (macOS, Linux, Windows)', () => {
    expect(nameInFolder('/data/WoodshedPlayer', '/data/WoodshedPlayer/Artwork/a.jpg')).toBe('Artwork/a.jpg');
    expect(nameInFolder('C:\\Users\\x\\WoodshedPlayer', 'C:\\Users\\x\\WoodshedPlayer\\Artwork\\a.jpg')).toBe(
      'Artwork/a.jpg',
    );
    expect(nameInFolder('/data/WoodshedPlayer', '/data/WoodshedPlayerX/a.jpg')).toBeNull();
    expect(nameInFolder('/data/WoodshedPlayer', '/data/WoodshedPlayer/../x.jpg')).toBeNull();
    expect(nameInFolder('/data/WoodshedPlayer', '/etc/a.jpg')).toBeNull();
  });

  it('reads a cover once and gives its URL once it is read', async () => {
    const reads: string[] = [];
    const images: Blob[] = [];
    const urls = new ArtworkUrls(
      (p) => {
        reads.push(p);
        return Promise.resolve(p === '/a.jpg' ? new Uint8Array([1, 2, 3]) : null);
      },
      (b) => {
        images.push(b);
        return `blob:${String(images.length)}`;
      },
    );
    expect(urls.url(null)).toBeNull();
    expect(urls.url('/a.jpg')).toBeNull(); // still reading
    expect(urls.url('/a.jpg')).toBeNull();
    await settle();
    expect(urls.url('/a.jpg')).toBe('blob:1');
    expect(urls.url('/a.jpg')).toBe('blob:1');
    expect(reads).toEqual(['/a.jpg']);
    expect(images[0]?.size).toBe(3);
  });

  it('a cover that is not there (yet) or cannot be read is asked for again', async () => {
    const reads: string[] = [];
    let fail = true;
    const urls = new ArtworkUrls(
      (p) => {
        reads.push(p);
        return fail ? Promise.reject(new Error('gone')) : Promise.resolve(null);
      },
      () => 'blob:x',
    );
    expect(urls.url('/b.jpg')).toBeNull();
    await settle();
    fail = false;
    expect(urls.url('/b.jpg')).toBeNull();
    await settle();
    expect(urls.url('/b.jpg')).toBeNull();
    expect(reads).toEqual(['/b.jpg', '/b.jpg', '/b.jpg']);
  });
});
