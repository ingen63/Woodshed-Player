// #175, #176 (M9): the cover of a track in the desktop app, as TrackArtwork of the Flutter app (Image.file of
// Library.artworkPath). The asset protocol of Tauri stays off (BP4), so the page reads the image through the file
// store of the library and shows it as a blob URL. In the browser there is no cover path (as the Flutter app).
import { SvelteMap } from 'svelte/reactivity';

/** The name in the library folder `base` of a device-local `path` below it; null for any other path. */
export function nameInFolder(base: string, path: string): string | null {
  const separator = base.includes('\\') ? '\\' : '/';
  if (!path.startsWith(base + separator)) return null;
  const name = path.slice(base.length + 1).split(separator);
  return name.includes('..') ? null : name.join('/');
}

/** Blob URLs of the covers, read once per path; reactive, so a cover appears once it is read. */
export class ArtworkUrls {
  readonly #read: (path: string) => Promise<Uint8Array | null>;
  readonly #url: (image: Blob) => string;
  readonly #asked = new Set<string>();
  readonly #urls = new SvelteMap<string, string>();

  constructor(read: (path: string) => Promise<Uint8Array | null>, url: (image: Blob) => string) {
    this.#read = read;
    this.#url = url;
  }

  /** The URL of the cover at `path`; null while it is read and for none. */
  url(path: string | null): string | null {
    if (path === null) return null;
    if (!this.#asked.has(path)) {
      this.#asked.add(path);
      void this.#load(path);
    }
    return this.#urls.get(path) ?? null;
  }

  async #load(path: string): Promise<void> {
    const bytes = await this.#read(path).catch(() => null);
    if (bytes === null) {
      this.#asked.delete(path); // not there (yet): asked again when the view draws it again
      return;
    }
    this.#urls.set(path, this.#url(new Blob([bytes as Uint8Array<ArrayBuffer>])));
  }
}
