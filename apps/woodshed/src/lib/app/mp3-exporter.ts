// #141/AK4–AK14 (#176): export of tracks as MP3 files into a folder, as TrackExporter of app/lib/app/track_export.dart.
// The order per track: its file (loaded from the cloud first if it is not on this device), then an MP3 source is copied
// with its frames unchanged and other formats are encoded by the core (LAME); the ID3 tag of the library goes in front.
// Tempo, loop and trimming in the app are not applied: the original file is exported. The folder outside the library
// is reached through `ExportFolder` (the desktop app: src-tauri/src/platform.rs, only the folder picked for it).
import { WpCode } from '@woodshed/audio-web';
import type { ExportFolder } from '@woodshed/platform';
import { exportBaseName, id3v2Tag, mp3Frames, uniqueExportName, type Library, type Track } from '@woodshed/storage';
import type { ExportProblem, ExportProgress, ExportResult, ExportFailure, TrackExporter } from './track-export.ts';

/** Encodes `input` to the MP3 frames in `output`; resolves with a WpCode. */
export type Mp3Encode = (
  input: string,
  output: string,
  o: { cancel: Promise<void>; onProgress: (fraction: number) => void },
) => Promise<number>;

/** The user stopped the export while this track was encoded; not a problem to report. */
const cancelledTrack = Symbol('cancelled');

export class Mp3Exporter implements TrackExporter {
  readonly #library: Library;
  readonly #fetchAudio: (t: Track) => Promise<boolean>;
  readonly #encode: Mp3Encode;
  readonly #folder: ExportFolder;

  constructor(o: {
    library: Library;
    /** Loads the file of a track that is only in the cloud; false if that failed. */
    fetchAudio: (t: Track) => Promise<boolean>;
    encode: Mp3Encode;
    folder: ExportFolder;
  }) {
    this.#library = o.library;
    this.#fetchAudio = o.fetchAudio;
    this.#encode = o.encode;
    this.#folder = o.folder;
  }

  async run(
    tracks: readonly Track[],
    folder: string,
    o: { cancel: Promise<void>; progress: ExportProgress },
  ): Promise<ExportResult> {
    let cancelled = false;
    void o.cancel.then(() => (cancelled = true));
    // a cancel that came before the start counts at once
    await Promise.resolve();
    const exported: string[] = [];
    const failures: ExportFailure[] = [];
    for (let i = 0; i < tracks.length; i++) {
      if (cancelled) break;
      o.progress(i, tracks.length, 0);
      const t = tracks[i] as Track;
      const name = await this.#freeName(t, folder);
      const problem =
        name === null
          ? 'write'
          : await this.#one(
              t,
              `${folder}/${name}`,
              o.cancel,
              () => cancelled,
              (f) => o.progress(i, tracks.length, f),
            );
      if (problem === null) exported.push(name as string);
      else if (problem === cancelledTrack) cancelled = true;
      else failures.push({ track: t, problem });
    }
    if (!cancelled) o.progress(tracks.length, tracks.length, 0);
    return { exported, failures, cancelled };
  }

  /** AK7: the files of this export are written before the next name is chosen, so a name used earlier in it is taken
   *  like any file in the folder (macOS and Windows: whatever the case). Null if the folder cannot be read. */
  async #freeName(t: Track, folder: string): Promise<string | null> {
    let names: string[];
    try {
      names = await this.#folder.list(folder);
    } catch {
      return null;
    }
    // Stryker disable next-line MethodExpression: upper case folds the names of the tests the same way
    const fold = (n: string): string => (this.#folder.caseInsensitive ? n.toLowerCase() : n);
    const taken = new Set(names.map(fold));
    return uniqueExportName(exportBaseName(t.title, t.artist, t.year), (n) => taken.has(fold(n)));
  }

  /** null when written, an ExportProblem, or cancelledTrack. */
  async #one(
    t: Track,
    target: string,
    cancel: Promise<void>,
    cancelled: () => boolean,
    onProgress: (fraction: number) => void,
  ): Promise<ExportProblem | typeof cancelledTrack | null> {
    if (!this.#library.hasFile(t.id) && !(await this.#fetchAudio(t))) return 'notLoaded';
    const tag = id3v2Tag({ title: t.title, artist: t.artist, album: t.album, year: t.year });
    if (t.fileName.toLowerCase().endsWith('.mp3')) {
      const bytes = await this.#library.readAudio(t).catch(() => null);
      const frames = bytes === null ? new Uint8Array() : mp3Frames(bytes);
      if (frames.length === 0) return 'format';
      // a cancel that came while the file was read (or before the export began)
      if (cancelled()) return cancelledTrack;
      return this.#write(target, tag, frames);
    }
    const part = `${target}.part`;
    const code = await this.#encode(this.#library.filePath(t), part, { cancel, onProgress }).catch(
      // an encoder that throws failed (problemOf)
      // Stryker disable next-line ArrowFunction: undefined fails the same way
      () => WpCode.invalidArgument,
    );
    if (code !== WpCode.ok) {
      await this.#remove(part);
      return code === WpCode.cancelled ? cancelledTrack : problemOf(code);
    }
    try {
      const frames = await this.#folder.read(part).catch(() => null);
      return frames === null ? 'write' : await this.#write(target, tag, frames);
    } finally {
      await this.#remove(part);
    }
  }

  async #write(target: string, tag: Uint8Array, frames: Uint8Array): Promise<ExportProblem | null> {
    const out = new Uint8Array(tag.length + frames.length);
    out.set(tag);
    out.set(frames, tag.length);
    try {
      await this.#folder.write(target, out);
      return null;
    } catch {
      await this.#remove(target);
      return 'write';
    }
  }

  async #remove(path: string): Promise<void> {
    await this.#folder.remove(path).catch(() => undefined);
  }
}

/** The problem a code of the encoder means (#141/AK13). */
export function problemOf(code: number): ExportProblem {
  switch (code) {
    case WpCode.encoderUnavailable:
      return 'encoderMissing';
    case WpCode.fileUnwritable:
      return 'write';
    case WpCode.fileNotFound:
    case WpCode.unsupportedFormat:
    case WpCode.unsupportedSampleRate:
    case WpCode.fileUnreadable:
      return 'format';
    default:
      return 'failed';
  }
}
