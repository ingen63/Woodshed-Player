// #175 (M8): the app in the browser without real audio, files or sync, for the Playwright tests and the screenshots
// (AK4, AK5): the fakes of the tests (FakeCore, library in memory) with timers that run. Until M9 wires the platform,
// the browser build starts this as well. With ?demo=studio it shows the state of the screenshots of the Flutter app
// (app/tool/screenshots_test.dart): invented titles, a generated waveform, no private data.
import { MemoryFileStore, type Platform } from '@woodshed/platform';
import { DeviceSettings, Library, type RandomSource } from '@woodshed/storage';
import { WpCode } from '@woodshed/audio-web';
import { AppController } from '../lib/app/app-controller.ts';
import { FakeFiles, sources } from '../lib/app/testing/test-app.ts';
import { MetronomeController, PlayerService, TapTempo } from '../lib/domain/index.ts';
import { FakeCore, FakeMetronome } from '../lib/domain/testing/fakes.ts';

/** A seeded random source (xorshift), so that IDs and shuffles of the demo repeat. */
class SeededRandom implements RandomSource {
  #s: number;
  constructor(seed: number) {
    this.#s = seed;
  }
  nextInt(max: number): number {
    this.#s ^= this.#s << 13;
    this.#s ^= this.#s >>> 17;
    this.#s ^= this.#s << 5;
    return (this.#s >>> 0) % max;
  }
}

/** #184: the clock of the demo library, strictly increasing by at least 1 ms per call. With the real clock, imports
 *  in the same millisecond tie on `dateAdded` and the order of the list (newest first) changed with the load. */
export function increasingClock(now: () => number = Date.now): () => Date {
  let last = -Infinity;
  return () => {
    last = Math.max(now(), last + 1);
    return new Date(last);
  };
}

/** The fake core with a running clock: loads finish at once, playing moves the position on, a loop wraps. */
export class DemoCore extends FakeCore {
  durationOf: (path: string) => number = () => 228;
  #last = performance.now();
  constructor() {
    super();
    this.hasWaveform = true;
  }
  override loadAsync(path: string): number {
    const r = super.loadAsync(path);
    if (r === WpCode.ok) this.finishLoad(this.durationOf(path));
    return r;
  }
  /** Moves the position by the time passed, at the rate set. */
  advance(): void {
    const now = performance.now();
    const dt = (now - this.#last) / 1000;
    this.#last = now;
    if (!this.playing || this.duration <= 0) return;
    this.pos += dt * this.rateValue;
    const loop = this.loop;
    if (loop !== null && this.pos >= loop[1]) {
      this.pos = loop[0] + (this.pos - loop[1]);
      this.passes++;
    }
    if (this.pos >= this.duration) {
      this.pos = this.duration;
      this.playing = false;
    }
  }
}

/** An ID3v2.3 tag with title and artist before some bytes, as an imported MP3 file. */
export function taggedFile(title: string, artist: string | null): Uint8Array {
  const frame = (id: string, text: string) => {
    const body = [1, 0xff, 0xfe, ...[...text].flatMap((ch) => [ch.charCodeAt(0) & 0xff, ch.charCodeAt(0) >> 8])];
    return [
      ...[...id].map((ch) => ch.charCodeAt(0)),
      0,
      0,
      (body.length >> 8) & 0xff,
      body.length & 0xff,
      0,
      0,
      ...body,
    ];
  };
  const frames = [...frame('TIT2', title), ...(artist === null ? [] : frame('TPE1', artist))];
  const n = frames.length;
  const size = [(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f];
  return new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, ...size, ...frames, ...new TextEncoder().encode(`audio ${title}`)]);
}

/** The tracks of the screenshots (invented, as in app/tool/screenshots_test.dart). */
export const studioTracks: readonly (readonly [string, string | null])[] = [
  ['Blues in F', 'Übungsband'],
  ['Walzer Nr. 2', 'Übungsband'],
  ['Etüde in A-Moll', null],
  ['Arpeggio-Übung 14', null],
  ['Bossa in D', 'Testtrio'],
];

export interface DemoApp {
  readonly core: DemoCore;
  readonly files: FakeFiles;
  readonly library: Library;
  readonly controller: AppController;
  /** The clock of tap tempo in milliseconds; null: the clock of the browser (the Playwright tests set it). */
  readonly tapClock: { now: number | null };
  /** Adds a file `name` with the tag title `title` that the next pick or import can read. */
  addSource(name: string, title: string, artist?: string | null): void;
}

/** Library, player and controller in memory, with timers of the browser. */
export async function demoApp(o: { libraryOpen?: boolean; now?: () => number } = {}): Promise<DemoApp> {
  const store = new MemoryFileStore();
  const random = new SeededRandom(3);
  if (o.libraryOpen ?? true) {
    const device = new DeviceSettings({ deviceId: DeviceSettings.newDeviceId(random), libraryOpen: true });
    store.files.set(DeviceSettings.fileName, new TextEncoder().encode(JSON.stringify(device.toJson())));
  }
  const core = new DemoCore();
  const library = new Library(store, {
    probe: () => 228,
    readSource: async (s) => sources.get(s) ?? null,
    saveDelay: 0,
    random,
    now: increasingClock(o.now),
  });
  const player = new PlayerService(core, {
    timerFactory: (interval, onTick) => {
      const timer = {
        cancel: () => clearInterval(id),
      };
      const id = setInterval(() => {
        core.advance();
        onTick(timer);
      }, interval);
      return timer;
    },
  });
  const files = new FakeFiles();
  const tapClock: { now: number | null } = { now: null };
  const controller = new AppController({
    library,
    player,
    metronome: new MetronomeController(new FakeMetronome(), {
      tapTempo: new TapTempo({ clock: () => tapClock.now ?? Date.now() }),
    }),
    files: files as Platform,
    random: new SeededRandom(7),
  });
  await library.load();
  const addSource = (name: string, title: string, artist: string | null = null): void => {
    sources.set(name, taggedFile(title, artist));
  };
  return { core, files, library, controller, tapClock, addSource };
}

/** #175/AK5: the state of the screenshots: five tracks, «Blues in F» at 0.75× with ramp, loop 42.0–58.5, at 51.3 s
 *  in its seventh pass. */
export async function studio(d: DemoApp): Promise<void> {
  const names = studioTracks.map(([title, artist], i) => {
    const name = `${String(i)}.mp3`;
    sources.set(name, taggedFile(title, artist));
    return name;
  });
  await d.library.importFiles(names);
  const t = d.library.tracks.find((x) => x.title === 'Blues in F');
  if (t === undefined) return;
  await d.controller.select(t);
  const p = d.controller.player;
  p.setSpeedEnabled(true);
  p.setRamp({ enabled: true });
  p.setSpeed(0.75);
  p.setLoopStart(42);
  p.setLoopEnd(58.5);
  d.core.pos = 51.3;
  d.core.passes = 7;
  p.tick();
}
