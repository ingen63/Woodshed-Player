// #175 (docs/UMBAUPLAN-TAURI.md, M8): connects library, player and metronome (#17), as app/lib/app/app_controller.dart:
// areas, choosing and importing tracks, playlists and folders as play queues, repeat and shuffle, deleting,
// trimming and recordings. Without views, so that it can be tested. The cloud (sync, sign-in) follows in M10; until
// then `sync` is a port with nothing behind it.
import type { FileDragEvent, FileDropTarget, Platform, Point } from '@woodshed/platform';
import { windowTitle } from '@woodshed/platform';
import {
  type Appearance,
  type AudioTrimmer,
  ChangeNotifier,
  type ImportResult,
  type Library,
  type LibraryMessage,
  type PlaylistSortKey,
  type RandomSource,
  type Track,
} from '@woodshed/storage';
import {
  followingRepeat,
  type MetronomeController,
  PlayQueue,
  type PlayerService,
  PracticeSession,
  type Repeat,
} from '../domain/index.ts';
import { appVersion } from './app-info.ts';
import type { SyncStatus } from '@woodshed/sync';
import { type CloudAccount, noCloud } from './cloud-account.ts';
import type { TrackExporter } from './track-export.ts';
import { ValueNotifier } from './value-notifier.ts';

/** #115: the three areas of the app, in the order of their tabs (⌘1, ⌘2, ⌘3). */
export const appAreas = ['player', 'practice', 'metronome'] as const;
export type AppArea = (typeof appAreas)[number];

/** The area stored under `name` (DeviceSettings); Player if none or unknown. */
export function namedArea(name: string | null | undefined): AppArea {
  return appAreas.find((a) => a === name) ?? 'player';
}

/** What the app needs of the cloud sync (#37): SyncSwitch of @woodshed/sync, `noSync` without an account. */
export interface SyncPort {
  readonly status: SyncStatus;
  start(): Promise<void>;
  resumed(): void;
  localChanged(): void;
  /** Loads the file of `t` from the cloud (#39/AK4); false if it is not there. */
  fetchAudio(t: Track): Promise<boolean>;
  dispose(): void;
}

export const noSync: SyncPort = {
  status: 'off',
  start: () => Promise.resolve(),
  resumed: () => undefined,
  localChanged: () => undefined,
  fetchAudio: () => Promise.resolve(false),
  dispose: () => undefined,
};

const secureRandom: RandomSource = {
  nextInt: (max) => (crypto.getRandomValues(new Uint32Array(1))[0] as number) % max,
};

export interface AppControllerOptions {
  library: Library;
  player: PlayerService;
  metronome: MetronomeController;
  files: Platform;
  sync?: SyncPort;
  random?: RandomSource;
  /** #116: cuts audio files; null where trimming is not available. */
  trimmer?: AudioTrimmer | null;
  /** #141: exports tracks as MP3 files; null where the export is not offered (all but the Mac). */
  exporter?: TrackExporter | null;
  /** #54: the cloud account of the settings «Sync»; `noCloud` without one (demo, tests). */
  cloud?: CloudAccount;
}

export class AppController extends ChangeNotifier {
  readonly library: Library;
  readonly player: PlayerService;
  readonly metronome: MetronomeController;
  readonly files: Platform;
  readonly session: PracticeSession;
  readonly sync: SyncPort;
  readonly trimmer: AudioTrimmer | null;
  readonly exporter: TrackExporter | null;
  readonly cloud: CloudAccount;
  readonly #random: RandomSource;

  /** Title of the window and of the browser tab, with version, build date and commit once the build info is read. */
  readonly windowTitle = new ValueNotifier<string>('Woodshed Player');
  /** #121: the target under files dragged in from outside, for its highlight; null over anything else. */
  readonly fileDropHover = new ValueNotifier<FileDropTarget | null>(null);
  /** Finds the target at a position of the window; the window sets it (hit test of its views). */
  dropTargetAt: (position: Point) => FileDropTarget | null = () => null;

  #disposed = false;
  #wasPlaying = false;
  #windowAppearance: Appearance;
  #trackArea: AppArea = 'player';
  #queue: PlayQueue | null = null;
  #repeat: Repeat = 'off';
  #shuffle = false;
  #trimming: string | null = null;

  /** Message for a dialog (error or result); the view words and shows it, then calls `clearMessage`. */
  message: LibraryMessage | null = null;
  /** Track whose file is being loaded from the cloud (#39/AK4); null otherwise. */
  fetching: string | null = null;

  readonly #onLibrary = () => this.#libraryChanged();
  readonly #onPlayer = () => this.#playerChanged();

  constructor(o: AppControllerOptions) {
    super();
    this.library = o.library;
    this.player = o.player;
    this.metronome = o.metronome;
    this.files = o.files;
    this.sync = o.sync ?? noSync;
    this.trimmer = o.trimmer ?? null;
    this.exporter = o.exporter ?? null;
    this.cloud = o.cloud ?? noCloud;
    this.#random = o.random ?? secureRandom;
    this.session = new PracticeSession(this.player, this.metronome);
    this.player.onSettingsChanged = (id, s) => this.library.updateSettings(id, s);
    this.player.onEnded = () => this.#trackEnded();
    this.library.onLocalChange = () => this.sync.localChanged();
    this.files.onFileDrag((e) => this.#fileDrag(e));
    this.library.addListener(this.#onLibrary);
    this.player.addListener(this.#onPlayer);
    this.#windowAppearance = this.library.appearance;
    this.files.showWindowAppearance(this.#windowAppearance);
    void this.#showWindowTitle();
  }

  async #showWindowTitle(): Promise<void> {
    const title = windowTitle(await this.files.buildInfo(), appVersion);
    if (this.#disposed) return;
    this.windowTitle.value = title;
    this.files.showWindowTitle(title);
  }

  /** #54/AK5: a sync that waited for playback to end goes on once playback stops. */
  #playerChanged(): void {
    const playing = this.player.isPlaying;
    if (this.#wasPlaying && !playing && this.sync.status === 'offline') this.sync.resumed();
    this.#wasPlaying = playing;
  }

  /** #115/AK7: the area shown, the one last chosen on this device. */
  get area(): AppArea {
    return namedArea(this.library.area);
  }

  /** The area (Player or Practice) a playing track shows its dot at: the one of the two shown last. */
  get trackArea(): AppArea {
    return this.#trackArea;
  }

  /** #115/AK1, AK3: switching the area changes nothing in playback, the metronome, position, loop or tempo. */
  setArea(a: AppArea): void {
    if (a === this.area) return;
    if (a !== 'metronome') this.#trackArea = a;
    void this.library.setArea(a);
    this.notifyListeners();
  }

  /** After loading: the provider if one was chosen (#54/AK6), then the first sync (trigger «start», #37). */
  async start(): Promise<void> {
    await this.cloud.open();
    await this.sync.start();
  }

  /** App back in the foreground (trigger «resume», #37). */
  resumed(): void {
    this.sync.resumed();
  }

  clearMessage(): void {
    this.message = null;
    this.notifyListeners();
  }

  #show(m: LibraryMessage): void {
    this.message = m;
    this.notifyListeners();
  }

  #libraryChanged(): void {
    if (this.library.appearance !== this.#windowAppearance) {
      this.#windowAppearance = this.library.appearance;
      this.files.showWindowAppearance(this.#windowAppearance);
    }
    const err = this.library.lastError;
    if (err !== null) {
      this.library.lastError = null;
      this.#show(err);
    }
  }

  /** The loaded track from the library (cover and artist). */
  get currentTrack(): Track | null {
    // no track loaded: no ID, no track
    // Stryker disable next-line StringLiteral: any ID that is not in the library
    return this.library.track(this.player.trackId ?? '');
  }

  /** Title of the loaded track as the library has it now (edited titles show at once, #24). */
  get currentTitle(): string | null {
    return this.currentTrack?.title ?? this.player.title;
  }

  get currentArtwork(): string | null {
    const t = this.currentTrack;
    return t === null ? null : this.library.artworkPath(t);
  }

  /** #114: the playlist being played and the row loaded; #115: or the folder a track was chosen from. */
  get queue(): PlayQueue | null {
    return this.#queue;
  }

  /** #115/AK8: repeat off, the list or the track. */
  get repeat(): Repeat {
    return this.#repeat;
  }

  /** #115/AK10: the list plays in a random order, each track once per pass. */
  get shuffle(): boolean {
    return this.#shuffle;
  }

  #tracksOf(q: PlayQueue): Track[] {
    return q.isPlaylist ? this.library.playlistTracks(q.playlistId as string) : this.library.sortedTracksIn(q.folderId);
  }

  /** The queue at the row of the loaded track: a folder may be sorted anew or a row moved meanwhile. */
  #current(): PlayQueue | null {
    const q = this.#queue;
    if (q === null) return null;
    const tracks = this.#tracksOf(q);
    const id = this.player.trackId;
    if (tracks[q.index]?.id === id) return q;
    const i = tracks.findIndex((t) => t.id === id);
    return i < 0 ? q : q.at(i, { order: q.order });
  }

  /** Loads row `index` of playlist `playlistId`; at the end of each track the next row follows (#114/AK5). With
   *  `play` it starts at once; a tap on a row only loads. */
  playPlaylist(playlistId: string, o: { index?: number; play?: boolean } = {}): Promise<boolean> {
    return this.#start(PlayQueue.playlist(playlistId, o.index ?? 0), o.play ?? true);
  }

  /** #115/AK9: a track chosen in the library plays within its folder. */
  selectInFolder(track: Track): Promise<boolean> {
    const t = this.library.track(track.id) ?? track;
    const i = this.library.sortedTracksIn(t.folderId).findIndex((x) => x.id === t.id);
    return i < 0 ? this.select(t) : this.#start(PlayQueue.folder(t.folderId, i), false);
  }

  #start(q: PlayQueue, play: boolean): Promise<boolean> {
    const length = this.#tracksOf(q).length;
    return this.#playAt(this.#shuffle ? q.shuffle(length, this.#random) : q, play);
  }

  async #playAt(q: PlayQueue, play: boolean): Promise<boolean> {
    const tracks = this.#tracksOf(q);
    const t = tracks[q.index]; // undefined outside the list, also for a negative row
    if (t === undefined) return false;
    this.#queue = q;
    this.notifyListeners();
    const ok = await this.#load(t);
    if (ok && play && this.#queue === q) this.session.playTitle();
    return ok;
  }

  /** #114/AK5: the next row follows; after the last one playback ends unless the list repeats (#115/AK8). */
  #trackEnded(): void {
    const q = this.#current();
    if (q === null) {
      if (this.#repeat === 'track') this.#again();
      return;
    }
    const next = q.next(this.#tracksOf(q).length, { repeat: this.#repeat, random: this.#random });
    if (next === null) return;
    if (next.equals(q)) {
      this.#again();
      return;
    }
    void this.#playAt(next, true);
  }

  /** #115/AK8: repeat «track»: the same track from its start. */
  #again(): void {
    this.player.seek(0);
    this.session.playTitle();
  }

  /** #115/AK9: «Next»: the next track of the list, playing if one played; without one playback stops at the end. */
  async next(): Promise<void> {
    if (!this.player.hasTrack) return;
    const q = this.#current();
    const next =
      q?.next(this.#tracksOf(q).length, { repeat: this.#repeat, manual: true, random: this.#random }) ?? null;
    if (next === null) {
      this.player.pause();
      this.player.seek(this.player.duration);
      return;
    }
    await this.#playAt(next, this.player.isPlaying);
  }

  /** #115/AK9: within the first seconds of a track «Previous» goes to the track before it in the list. */
  static readonly previousWithin = 3;

  /** #115/AK9: «Previous»: to the start of the track; within its first 3 s to the previous track of the list. */
  async previous(): Promise<void> {
    if (!this.player.hasTrack) return;
    const q = this.#current();
    const prev =
      this.player.position < AppController.previousWithin
        ? (q?.previous(this.#tracksOf(q).length, { repeat: this.#repeat, random: this.#random }) ?? null)
        : null;
    if (prev === null) {
      this.player.seek(0);
      return;
    }
    await this.#playAt(prev, this.player.isPlaying);
  }

  /** #115/AK10: shuffle on or off; on, the list goes on in a new random order after the loaded track. */
  toggleShuffle(): void {
    this.#shuffle = !this.#shuffle;
    const q = this.#current();
    if (q !== null) this.#queue = this.#shuffle ? q.shuffle(this.#tracksOf(q).length, this.#random) : q.unshuffle();
    this.notifyListeners();
  }

  /** #115/AK8: off → list → track → off. */
  cycleRepeat(): void {
    this.#repeat = followingRepeat(this.#repeat);
    this.notifyListeners();
  }

  /** «On all devices» or «Only on this device» (#114/AK9); a playlist being played goes on under its new ID. */
  setPlaylistShared(id: string, shared: boolean): string {
    const next = this.library.setPlaylistShared(id, shared);
    const q = this.#queue;
    if (next !== id && q !== null && q.playlistId === id) {
      this.#queue = PlayQueue.playlist(next, q.index, { order: q.order });
      this.notifyListeners();
    }
    return next;
  }

  /** #124: sorts the playlist once; the queue moves with its row, so the next track follows the new order (AK5). */
  sortPlaylist(id: string, key: PlaylistSortKey, o: { descending?: boolean } = {}): void {
    const moved = this.library.sortPlaylist(id, key, o);
    const q = this.#queue;
    if (moved === null || q?.playlistId !== id) return;
    // the new row of old row `i`; a row gone meanwhile stays (#115/AK9)
    const row = (i: number) => {
      const to = moved.indexOf(i);
      return to < 0 ? i : to;
    };
    this.#queue = q.at(row(q.index), { order: q.order.map(row) });
    this.notifyListeners();
  }

  /** Loads a track into the player (without playing). A track chosen on its own ends playing a list (#114). */
  select(t: Track): Promise<boolean> {
    if (this.#queue !== null) {
      this.#queue = null;
      this.notifyListeners();
    }
    return this.#load(t);
  }

  /** A track without a known duration (imported in the browser) gets the one the core found (#42/AK5). */
  async #load(t: Track): Promise<boolean> {
    // #39/AK3: the loaded track is the newest in the cache and never removed while loaded
    this.library.inUse = t.id;
    void this.library.markUsed(t.id);
    // #37, #39/AK4: a file only in the cloud is loaded from there when played
    if (!this.library.hasFile(t.id)) {
      this.fetching = t.id;
      this.notifyListeners();
      const ok = await this.sync.fetchAudio(t);
      this.fetching = null;
      this.notifyListeners();
      if (!ok) {
        this.library.inUse = this.player.trackId;
        // #192/AK3: with the sync chosen but nobody signed in, the cloud was not asked at all
        const signedOut = this.cloud.choice !== 'none' && (!this.cloud.signedIn || this.cloud.needsSignIn);
        this.#show({ kind: signedOut ? 'trackNeedsSignIn' : 'trackNotOnDevice', title: t.title });
        return false;
      }
    }
    const ok = await this.player.load(this.library.filePath(t), {
      title: t.title,
      trackId: t.id,
      settings: t.settings,
    });
    // Stryker disable next-line ConditionalExpression,LogicalOperator: a failed or overtaken load leaves the player without a duration (0), which fills nothing
    if (ok && this.player.trackId === t.id) this.library.fillDuration(t.id, this.player.duration);
    return ok;
  }

  async pickAndImport(o: { folderId?: string | null } = {}): Promise<void> {
    const paths = await this.files.pickAudioFiles();
    // Stryker disable next-line ConditionalExpression,EqualityOperator: importing no file changes nothing either
    if (paths.length > 0) await this.importFiles(paths, o);
  }

  /** Imports and loads the first new (or already present) track if none is loaded yet. */
  async importFiles(paths: readonly string[], o: { folderId?: string | null } = {}): Promise<ImportResult> {
    const r = await this.library.importFiles(paths, o);
    const first = [...r.imported, ...r.duplicates][0];
    if (!this.player.hasTrack && first !== undefined) await this.select(first);
    return r;
  }

  #fileDrag(e: FileDragEvent): void {
    switch (e.kind) {
      case 'over':
        this.fileDropHover.value = this.dropTargetAt(e.position);
        break;
      case 'leave':
        this.fileDropHover.value = null;
        break;
      case 'drop':
        this.fileDropHover.value = null;
        void this.dropFiles(e.paths, e.position === null ? null : this.dropTargetAt(e.position));
    }
  }

  /** #121: imports dropped files into `target`: into a playlist at its place, the track already in the library
   *  instead of a second file (AK1, AK2); into a folder, where tracks already present move as well (AK3). */
  async dropFiles(paths: readonly string[], target: FileDropTarget | null): Promise<ImportResult> {
    const r = await this.importFiles(paths, { folderId: target?.kind === 'folder' ? target.folderId : null });
    if (target?.kind === 'playlist') {
      this.library.addToPlaylist(
        target.playlistId,
        r.tracks.map((t) => t.id),
        { at: target.at },
      );
    } else if (target?.kind === 'folder') {
      this.library.moveTracks(new Set(r.duplicates.map((t) => t.id)), target.folderId);
    }
    return r;
  }

  /** The track whose file is being trimmed; null otherwise (#116). */
  get trimming(): string | null {
    return this.#trimming;
  }

  /** #116/AK1: loads `t` for the trim view, unless it is the loaded track already. */
  openForTrim(t: Track): Promise<boolean> {
    return this.player.trackId === t.id ? Promise.resolve(true) : this.select(t);
  }

  /** #116: cuts the file of track `id` to `start` … `end` seconds; a loaded track is loaded again with its new file.
   *  Returns the new ID, null on failure (the library reports why, AK9). */
  async trimTrack(id: string, start: number, end: number): Promise<string | null> {
    const trim = this.trimmer;
    if (trim === null || this.#trimming !== null) return null;
    const loaded = this.player.trackId === id;
    if (loaded) {
      this.player.stopPreview();
      this.player.pause();
    }
    this.#trimming = id;
    this.notifyListeners();
    const next = await this.library.trimTrack(id, start, end, trim);
    this.#trimming = null;
    // the library gives a new ID to a trimmed track (#116/AK5); null if it failed
    // Stryker disable next-line ConditionalExpression: without a new ID there is no track to load (track('') is null)
    if (loaded && next !== null) {
      await this.#load(this.library.track(next) as Track);
    }
    this.notifyListeners();
    return next;
  }

  deleteTracks(ids: ReadonlySet<string>): void {
    // Stryker disable next-line StringLiteral: any ID that is not among those deleted
    if (ids.has(this.player.trackId ?? '')) {
      this.player.unload();
      this.library.inUse = null;
      this.#queue = null;
    }
    this.library.delete(ids);
  }

  /** Adds a finished recording to the library and plays it (#4); `title`, `artist` and `year` replace those of the
   *  file (#140), `folders` is the folder path (#147); with `select` false it is neither loaded nor played. */
  async addRecording(
    path: string,
    o: { title?: string; artist?: string; year?: number; folders?: readonly string[]; select?: boolean } = {},
  ): Promise<Track | null> {
    const r = await this.library.importFiles([path]);
    let track = r.imported[0];
    if (track === undefined) return null;
    const id = track.id;
    const fresh = () => this.library.track(id) ?? (track as Track);
    // Stryker disable next-line ConditionalExpression: a recording has no year of its own; editYear(id, undefined) keeps it so
    if (o.year !== undefined && this.library.editYear(id, o.year)) track = fresh();
    if (
      // Stryker disable next-line ConditionalExpression: without title and artist editMetadata gets the track's own and changes nothing
      (o.title !== undefined || o.artist !== undefined) &&
      this.library.editMetadata(id, { title: o.title ?? track.title, artist: o.artist ?? track.artist })
    ) {
      track = fresh();
    }
    if (o.folders !== undefined) {
      // no folders: folderPath([]) is null, «without folder», where a new track is anyway
      this.library.moveTracks(new Set([id]), this.library.folderPath(o.folders));
      track = fresh();
    }
    if ((o.select ?? true) && (await this.select(track))) this.session.playTitle();
    return track;
  }

  override dispose(): void {
    this.#disposed = true;
    this.windowTitle.dispose();
    this.library.removeListener(this.#onLibrary);
    this.player.removeListener(this.#onPlayer);
    this.library.onLocalChange = null;
    this.files.onFileDrag(null);
    this.fileDropHover.dispose();
    this.sync.dispose();
    this.cloud.dispose();
    super.dispose();
  }
}
