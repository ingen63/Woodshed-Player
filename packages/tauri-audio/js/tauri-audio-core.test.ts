// #171/AK2: TauriAudioCore, the AudioCore of the desktop app, against a stand-in for the IPC of Tauri and the plugin.
import { describe, expect, it, vi } from 'vitest';
import { WaveformSummary, WpCode } from '@woodshed/audio-web';
import type { InvokeArgs, TauriIpc } from './ipc.ts';
import { parseTrimmed, parseWaveform, TauriAudioCore, type CoreState } from './tauri-audio-core.ts';

interface Call {
  cmd: string;
  args: InvokeArgs | undefined;
  headers: Record<string, string> | undefined;
}

/** The plugin: records the commands and answers them with `answer` (a thrown value rejects). */
class FakeIpc implements TauriIpc {
  readonly calls: Call[] = [];
  onState: ((m: unknown) => void) | null = null;
  answer: (cmd: string, args: InvokeArgs | undefined) => unknown = () => undefined;

  invoke(cmd: string, args?: InvokeArgs, headers?: Record<string, string>): Promise<unknown> {
    this.calls.push({ cmd, args, headers });
    try {
      return Promise.resolve(this.answer(cmd, args));
    } catch (error) {
      return Promise.reject(error);
    }
  }

  channel(onMessage: (m: unknown) => void): unknown {
    this.onState = onMessage;
    return { channel: true };
  }

  get commands(): string[] {
    return this.calls.map((c) => c.cmd);
  }

  last(cmd: string): Call | undefined {
    return this.calls.filter((c) => c.cmd === cmd).at(-1);
  }
}

const idle: CoreState = {
  commands: 0,
  position: 0,
  duration: 0,
  playing: false,
  loadState: WpCode.loadIdle,
  loadProgress: 0,
  loopPasses: 0,
  metroRunning: false,
  metroBpm: 120,
  recording: null,
};

async function settle(rounds = 20): Promise<void> {
  for (let i = 0; i < rounds; i++) await Promise.resolve();
}

async function make(counted = 0) {
  const ipc = new FakeIpc();
  ipc.answer = (cmd) => (cmd === 'subscribe' ? counted : undefined);
  const core = await TauriAudioCore.create(ipc);
  const push = (s: Partial<CoreState>) => ipc.onState!({ ...idle, ...s });
  return { ipc, core, push };
}

/** The binary waveform as the plugin sends it (src/commands.rs, waveform_bytes). */
function waveformBytes(mins: number[], maxs: number[]): ArrayBuffer {
  const view = new DataView(new ArrayBuffer((mins.length + maxs.length) * 4));
  [...mins, ...maxs].forEach((v, i) => view.setFloat32(i * 4, v, true));
  return view.buffer;
}

describe('#171/AK2 TauriAudioCore: state over the Channel', () => {
  it('subscribes with a Channel and shows what the plugin reports', async () => {
    const { ipc, core, push } = await make();
    expect(ipc.calls).toEqual([{ cmd: 'subscribe', args: { onState: { channel: true } }, headers: undefined }]);
    expect([core.position, core.duration, core.isPlaying, core.loopPasses]).toEqual([0, 0, false, 0]);
    expect([core.loadState, core.loadProgress]).toEqual([WpCode.loadIdle, 0]);
    expect([core.metronome.running, core.metronome.bpm]).toEqual([false, 120]);
    push({
      position: 1.5,
      duration: 3,
      playing: true,
      loopPasses: 2,
      metroRunning: true,
      metroBpm: 90,
      loadProgress: 1,
    });
    expect([core.position, core.duration, core.isPlaying, core.loopPasses]).toEqual([1.5, 3, true, 2]);
    expect([core.metronome.running, core.metronome.bpm, core.loadProgress]).toEqual([true, 90, 1]);
  });

  it('tells listeners every state until they stop listening', async () => {
    const { core, push } = await make();
    const seen: number[] = [];
    const stop = core.onState((s) => seen.push(s.position));
    push({ position: 1 });
    push({ position: 2 });
    stop();
    push({ position: 3 });
    expect(seen).toEqual([1, 2]);
  });

  it('a state read before the last command does not undo it', async () => {
    const { core, push } = await make();
    const seen: CoreState[] = [];
    core.onState((s) => seen.push(s));
    core.play(); // command 1
    core.seek(2); // command 2
    expect([core.isPlaying, core.position]).toEqual([true, 2]);
    push({ commands: 1, playing: false, position: 0 });
    expect([core.isPlaying, core.position]).toEqual([true, 2]);
    expect(seen).toEqual([]);
    push({ commands: 2, playing: true, position: 2.01 });
    expect([core.isPlaying, core.position]).toEqual([true, 2.01]);
    push({ commands: 3, playing: false, position: 2.5 }); // also commands of others (e.g. load)
    expect([core.isPlaying, core.position]).toEqual([false, 2.5]);
    expect(seen).toHaveLength(2);
  });
});

describe('#214 the plugin has counted commands before the page', () => {
  it('#214/AK2, #214/AK3 a state from before the last command does not undo it', async () => {
    const { core, push } = await make(7);
    push({ commands: 7, position: 1 });
    expect(core.position).toBe(1);
    core.play(); // command 8
    push({ commands: 7, playing: false });
    expect(core.isPlaying).toBe(true);
    push({ commands: 8, playing: false });
    expect(core.isPlaying).toBe(false);
  });

  it('#214/AK4 a title finishes loading', async () => {
    const { core, push } = await make(7);
    core.loadAsync('a.wav'); // command 8
    push({ commands: 7, loadState: WpCode.loadReady }); // of the title before
    expect(core.loadState).toBe(WpCode.loadRunning);
    push({ commands: 8, loadState: WpCode.loadReady, duration: 3 });
    expect(core.loadState).toBe(WpCode.loadReady);
  });
});

describe('#171/AK2 TauriAudioCore: commands', () => {
  it('sends the playback commands with their arguments', async () => {
    const { ipc, core } = await make();
    core.play();
    core.pause();
    core.seek(1.25);
    core.setRate(0.5);
    core.setLoop(1, 3);
    core.clearLoop();
    core.setVolume(0.8);
    expect(ipc.calls.slice(1).map((c) => [c.cmd, c.args])).toEqual([
      ['play', undefined],
      ['pause', undefined],
      ['seek', { seconds: 1.25 }],
      ['set_rate', { rate: 0.5 }],
      ['set_loop', { a: 1, b: 3 }],
      ['set_loop', { a: 0, b: 0 }],
      ['set_volume', { volume: 0.8 }],
    ]);
    expect(core.isPlaying).toBe(false);
    expect(core.position).toBe(1.25);
  });

  it('a failing command is dropped', async () => {
    const { ipc, core } = await make();
    ipc.answer = () => {
      throw WpCode.invalidArgument;
    };
    core.play();
    await settle();
    expect(core.isPlaying).toBe(true);
  });

  it('sends the metronome commands; start, stop and tempo show at once', async () => {
    const { ipc, core } = await make();
    const m = core.metronome;
    m.start();
    expect(m.running).toBe(true);
    m.bpm = 140;
    expect(m.bpm).toBe(140);
    m.setMeter(3);
    m.setSubdivision(2);
    m.setVolume(0.5);
    m.ramp({ enabled: true, start: 100, target: 140, step: 5, everyBars: 2 });
    m.timedRamp({ enabled: false, start: 60, target: 90, seconds: 120 });
    m.stop();
    expect(m.running).toBe(false);
    expect(ipc.calls.slice(1).map((c) => [c.cmd, c.args])).toEqual([
      ['metro_start', undefined],
      ['metro_set_bpm', { bpm: 140 }],
      ['metro_set_meter', { beats: 3 }],
      ['metro_set_subdivision', { clicks: 2 }],
      ['metro_set_volume', { volume: 0.5 }],
      ['metro_set_ramp', { ramp: { enabled: true, start: 100, target: 140, step: 5, everyBars: 2 } }],
      ['metro_set_ramp_timed', { ramp: { enabled: false, start: 60, target: 90, seconds: 120 } }],
      ['metro_stop', undefined],
    ]);
  });

  it('every command that changes the state is counted, as the plugin counts it', async () => {
    const { core, push } = await make();
    core.setRate(1);
    core.setLoop(0, 2);
    core.setVolume(1);
    core.metronome.setMeter(4);
    core.metronome.setSubdivision(1);
    core.metronome.setVolume(1);
    core.metronome.ramp({ enabled: false, start: 1, target: 1, step: 1, everyBars: 1 });
    core.metronome.timedRamp({ enabled: false, start: 1, target: 1, seconds: 1 });
    core.loadAsync('a.mp3');
    push({ commands: 8, position: 7 });
    expect(core.position).toBe(0);
    push({ commands: 9, position: 9, loadState: WpCode.loadRunning });
    expect(core.position).toBe(9);
  });
});

describe('#171/AK2 TauriAudioCore: loading and waveform', () => {
  it('is running at once, ready when the core says so, then fetches the waveform once', async () => {
    const { ipc, core, push } = await make();
    ipc.answer = (cmd) =>
      cmd === 'waveform' ? waveformBytes(new Array(600).fill(-0.5), new Array(600).fill(0.5)) : undefined;
    expect(core.loadAsync('/music/a.flac')).toBe(WpCode.ok);
    expect(ipc.last('load_async')!.args).toEqual({ path: '/music/a.flac' });
    expect([core.loadState, core.loadProgress]).toEqual([WpCode.loadRunning, 0]);
    expect(core.waveform(0, 1, 2)).toBeNull();
    push({ commands: 1, loadState: WpCode.loadRunning, loadProgress: 0.5 });
    expect([core.loadState, core.loadProgress]).toEqual([WpCode.loadRunning, 0.5]);
    push({ commands: 1, loadState: WpCode.loadReady, loadProgress: 1, duration: 3 });
    expect(core.loadState).toBe(WpCode.loadReady);
    await settle();
    expect(ipc.last('waveform')!.args).toEqual({ start: 0, end: 3, count: WaveformSummary.binsFor(3) });
    const w = core.waveform(0, 3, 2)!;
    expect(Array.from(w.min)).toEqual([-0.5, -0.5]);
    expect(Array.from(w.max)).toEqual([0.5, 0.5]);
    push({ commands: 1, loadState: WpCode.loadReady, duration: 3 });
    await settle();
    expect(ipc.commands.filter((c) => c === 'waveform')).toHaveLength(1);
  });

  it('keeps running while the core still reports the state of the previous title', async () => {
    const { core, push } = await make();
    push({ loadState: WpCode.loadReady, duration: 2, loadProgress: 1 });
    core.loadAsync('b.flac');
    expect(core.loadProgress).toBe(0);
    push({ commands: 0, loadState: WpCode.loadReady, duration: 2 }); // read before the command
    expect(core.loadState).toBe(WpCode.loadRunning);
  });

  it('an error of the core ends the load with its code, without a waveform', async () => {
    const { ipc, core, push } = await make();
    core.loadAsync('bad.mp3');
    push({ commands: 1, loadState: WpCode.unsupportedFormat });
    await settle();
    expect(core.loadState).toBe(WpCode.unsupportedFormat);
    expect(ipc.commands).not.toContain('waveform');
    expect(core.waveform(0, 1, 1)).toBeNull();
  });

  it('a load the core refuses at once has its code; a failed call counts as an invalid argument', async () => {
    const { ipc, core, push } = await make();
    ipc.answer = (cmd) => {
      if (cmd === 'load_async') throw WpCode.fileNotFound;
    };
    core.loadAsync('missing.mp3');
    await settle();
    expect(core.loadState).toBe(WpCode.fileNotFound);
    push({ commands: 1, loadState: WpCode.loadReady, duration: 2 });
    await settle();
    expect(core.loadState).toBe(WpCode.fileNotFound);
    expect(ipc.commands).not.toContain('waveform'); // the refused load ended: no waveform of the old title
    for (const error of [new Error('ipc'), 'text', '-3', 3]) {
      ipc.answer = (cmd) => {
        if (cmd === 'load_async') throw error;
      };
      core.loadAsync('x.mp3');
      await settle();
      expect(core.loadState).toBe(WpCode.invalidArgument);
    }
  });

  it('a newer load wins: the older refusal and waveform are dropped', async () => {
    const { ipc, core, push } = await make();
    let refuse: (code: number) => void = () => undefined;
    ipc.answer = (cmd) => (cmd === 'load_async' ? new Promise((_, reject) => (refuse = reject)) : undefined);
    core.loadAsync('a.mp3');
    const refuseFirst = refuse;
    ipc.answer = () => undefined;
    core.loadAsync('b.mp3');
    refuseFirst(WpCode.fileNotFound);
    await settle();
    expect(core.loadState).toBe(WpCode.loadRunning);
    // the waveform of the first title arrives after the second load started
    let deliver: (data: ArrayBuffer) => void = () => undefined;
    ipc.answer = (cmd) => (cmd === 'waveform' ? new Promise((resolve) => (deliver = resolve)) : undefined);
    push({ commands: 2, loadState: WpCode.loadReady, duration: 1 });
    await settle();
    core.loadAsync('c.mp3');
    deliver(waveformBytes(new Array(200).fill(-1), new Array(200).fill(1)));
    await settle();
    expect(core.waveform(0, 1, 1)).toBeNull();
  });

  it('without a waveform from the plugin the view shows none', async () => {
    const { ipc, core, push } = await make();
    ipc.answer = (cmd) => {
      if (cmd === 'waveform') throw WpCode.invalidArgument;
    };
    core.loadAsync('a.mp3');
    push({ commands: 1, loadState: WpCode.loadReady, duration: 1 });
    await settle();
    expect(core.loadState).toBe(WpCode.loadReady);
    expect(core.waveform(0, 1, 1)).toBeNull();
  });
});

describe('#116 #171/AK2 TauriAudioCore: trimming', () => {
  it('sends the file as binary body with the range in headers and reads the cut file', async () => {
    const { ipc, core } = await make();
    const answer = new DataView(new ArrayBuffer(19));
    answer.setFloat64(0, 1.25, true);
    answer.setFloat64(8, 3.5, true);
    [7, 8, 9].forEach((b, i) => answer.setUint8(16 + i, b));
    ipc.answer = (cmd) => (cmd === 'trim' ? answer.buffer : undefined);
    const file = new Uint8Array([1, 2, 3]);
    const r = await core.trim(file, 1.2, 3.5);
    expect(ipc.last('trim')).toEqual({ cmd: 'trim', args: file, headers: { 'x-start': '1.2', 'x-end': '3.5' } });
    expect(r.code).toBe(WpCode.ok);
    expect([r.start, r.end]).toEqual([1.25, 3.5]);
    expect(Array.from(r.bytes!)).toEqual([7, 8, 9]);
  });

  it('an error of the core has no bytes', async () => {
    const { ipc, core } = await make();
    ipc.answer = () => {
      throw WpCode.multipleTracks;
    };
    expect(await core.trim(new Uint8Array([1]), 0, 2)).toEqual({
      code: WpCode.multipleTracks,
      bytes: null,
      start: 0,
      end: 0,
    });
    ipc.answer = () => {
      throw 0;
    };
    expect((await core.trim(new Uint8Array([1]), 0, 2)).code).toBe(WpCode.invalidArgument);
  });
});

describe('#171/AK2 binary data of the plugin (BP3)', () => {
  it('parseWaveform: minima, then maxima, f32 little endian', () => {
    const { mins, maxs } = parseWaveform(waveformBytes([-0.5, -0.25], [0.5, 1]), 2);
    expect(Array.from(mins)).toEqual([-0.5, -0.25]);
    expect(Array.from(maxs)).toEqual([0.5, 1]);
  });

  it('parseTrimmed: start and end (f64 little endian), then the bytes', () => {
    const data = new DataView(new ArrayBuffer(17));
    data.setFloat64(0, 0.5, true);
    data.setFloat64(8, 2, true);
    data.setUint8(16, 42);
    const t = parseTrimmed(data.buffer);
    expect([t.code, t.start, t.end, Array.from(t.bytes!)]).toEqual([WpCode.ok, 0.5, 2, [42]]);
  });
});

describe('#171/AK2 tauriIpc', () => {
  it('calls the commands of the plugin «audio» and makes Channels', async () => {
    vi.resetModules();
    const invoke = vi.fn(async () => 'done');
    class Channel {
      onmessage: ((m: unknown) => void) | null = null;
    }
    vi.doMock('@tauri-apps/api/core', () => ({ invoke, Channel }));
    const { tauriIpc, PLUGIN } = await import('./ipc.ts');
    const ipc = tauriIpc();
    expect(PLUGIN).toBe('audio');
    expect(await ipc.invoke('seek', { seconds: 1 })).toBe('done');
    await ipc.invoke('trim', new Uint8Array([1]), { 'x-start': '0' });
    expect(invoke.mock.calls).toEqual([
      ['plugin:audio|seek', { seconds: 1 }, undefined],
      ['plugin:audio|trim', new Uint8Array([1]), { headers: { 'x-start': '0' } }],
    ]);
    const got: unknown[] = [];
    const channel = ipc.channel((m) => got.push(m)) as Channel;
    expect(channel).toBeInstanceOf(Channel);
    channel.onmessage!('state');
    expect(got).toEqual(['state']);
    vi.doUnmock('@tauri-apps/api/core');
  });
});

describe('#176 the length of a file without loading it', () => {
  it('asks the core with the path and returns its answer', async () => {
    const { ipc, core } = await make();
    ipc.answer = (cmd) => (cmd === 'file_duration' ? 12.5 : undefined);
    expect(await core.fileDuration('/a/b.mp3')).toBe(12.5);
    expect(ipc.last('file_duration')).toEqual({ cmd: 'file_duration', args: { path: '/a/b.mp3' }, headers: undefined });
  });
});
