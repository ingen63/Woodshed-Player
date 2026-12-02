// #170/AK2: WebAudioCore, the AudioCore of the browser, against stand-ins for the worklet and the loader
// worker (test/fakes.ts). Cases as app/test/web/web_core_test.dart and the logic of audio_core_web.dart.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeContext, FakeEnv, settle } from '../test/fakes.ts';
import type { AudioCore } from './audio-core.ts';
import { WpCode } from './types.ts';
import { browserEnv, supportedContext, WebAudioCore, type WebCoreState } from './web-audio-core.ts';

const files = new Map<string, Uint8Array>([
  ['a.mp3', new Uint8Array([1, 2, 3])],
  ['b.m4a', new Uint8Array([4, 5])],
  ['c.mp3', new Uint8Array([7, 8, 9])],
  ['d.m4a', new Uint8Array([4, 5])],
]);
const bytesOf = async (path: string) => files.get(path) ?? null;

/** A decoded title as the loader reports it. */
function decoded(code: number = WpCode.ok) {
  return {
    code,
    pcm: new Float32Array(8),
    duration: 2,
    mins: new Float32Array([-0.5, -0.25]),
    maxs: new Float32Array([0.5, 0.25]),
  };
}

const state = { playing: false, position: 0, duration: 2, loopPasses: 0, metroRunning: false, metroBpm: 120 };

async function make(setup: (env: FakeEnv) => void = () => undefined) {
  const env = new FakeEnv();
  env.worklet = (cmd) => (cmd === 'beginPcm' ? WpCode.ok : cmd === 'state' ? { ...state } : undefined);
  env.loader = (cmd) => (cmd === 'init' ? true : cmd === 'decode' ? decoded() : undefined);
  setup(env);
  const core = await WebAudioCore.create({ bytesOf, env, base: 'core/' });
  return { env, core, node: env.node!, loader: env.workers[0]!.endpoint, ctx: env.contexts.at(-1)! };
}

async function loaded(path = 'a.mp3', setup?: (env: FakeEnv) => void) {
  const made = await make(setup);
  made.core.loadAsync(path);
  await settle(60);
  return made;
}

describe('#97/AK6 supportedContext', () => {
  it('keeps a context at a rate the core accepts', async () => {
    const env = new FakeEnv();
    const ctx = new FakeContext(48000);
    expect(await supportedContext(ctx, env)).toBe(ctx);
    expect(ctx.closed).toBe(false);
    const max = new FakeContext(192000);
    expect(await supportedContext(max, env)).toBe(max);
    expect(env.contexts).toHaveLength(0);
  });

  it('replaces a faster context by one at the limit', async () => {
    const env = new FakeEnv();
    const ctx = new FakeContext(384000);
    const replaced = await supportedContext(ctx, env);
    expect(ctx.closed).toBe(true);
    expect(replaced.sampleRate).toBe(192000);
    expect(env.calls).toEqual(['context 192000']);
  });

  it('rounds the rate of the context', async () => {
    const ctx = new FakeContext(47999.6);
    expect(await supportedContext(ctx, new FakeEnv())).toBe(ctx);
  });

  it('create uses the replaced context', async () => {
    const { env, ctx } = await make((e) => (e.deviceRate = 384000));
    expect(env.contexts[0]!.closed).toBe(true);
    expect(ctx.sampleRate).toBe(192000);
    expect(ctx.modules).toEqual(['core/wp_worklet.js']);
  });
});

describe('#170/AK2 WebAudioCore.create', () => {
  it('loads the core, starts the worklet and the loader, in this order', async () => {
    const { env, node, loader, ctx } = await make();
    expect(env.fetched).toEqual(['core/wp_core_web.wasm']);
    // #158: the session type before the first sound
    expect(env.calls).toEqual(['compile 4', 'session playback', 'context default', 'node']);
    expect(ctx.modules).toEqual(['core/wp_worklet.js']);
    expect(env.nodeOptions).toEqual({
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      processorOptions: { module: env.module, stateEvery: 0.01 },
    });
    expect(node.connected).toEqual([ctx.destination]);
    expect(env.workers.map((w) => w.url)).toEqual(['core/wp_loader.js']);
    expect(loader.sent[0]!.message).toEqual({ id: 1, cmd: 'init', args: [env.module] });
  });

  it('keeps the compiled core and its folder for the recorder', async () => {
    const { env, core, ctx } = await make();
    expect(core.wasmModule).toBe(env.module);
    expect(core.base).toBe('core/');
    expect(core.context).toBe(ctx);
  });

  it('takes its files from wp_core/ by default', async () => {
    const env = new FakeEnv();
    const core = await WebAudioCore.create({ bytesOf, env });
    expect(core.base).toBe('wp_core/');
    expect(WebAudioCore.assetDir).toBe('wp_core/');
    expect(env.fetched).toEqual(['wp_core/wp_core_web.wasm']);
    expect(env.workers[0]!.url).toBe('wp_core/wp_loader.js');
  });

  it('says how to build the core when it is missing', async () => {
    const env = new FakeEnv();
    env.wasm = null;
    await expect(WebAudioCore.create({ bytesOf, env, base: 'x/' })).rejects.toThrow(
      'Audio core missing (x/wp_core_web.wasm). Run app/tool/build_web_core.sh first.',
    );
    expect(env.calls).toEqual([]);
  });

  it('fails when the loader cannot start', async () => {
    const env = new FakeEnv();
    env.loader = () => new Error('no wasm');
    await expect(WebAudioCore.create({ bytesOf, env })).rejects.toThrow('no wasm');
  });

  it('fulfils the AudioCore interface', async () => {
    const { core } = await make();
    const asInterface: AudioCore = core;
    expect(asInterface.loadState).toBe(WpCode.loadIdle);
    expect(asInterface.loadProgress).toBe(0);
    expect(asInterface.isPlaying).toBe(false);
    expect(asInterface.position).toBe(0);
    expect(asInterface.duration).toBe(0);
    expect(asInterface.loopPasses).toBe(0);
    expect(asInterface.waveform(0, 1, 2)).toBeNull();
  });
});

describe('#170/AK2 loading (#42)', () => {
  it('decodes in the loader, hands the PCM to the worklet and is ready', async () => {
    const { core, node, loader, ctx } = await loaded();
    const decode = loader.last('decode')!;
    expect(decode.message['args']).toEqual([new Uint8Array([1, 2, 3]).buffer, 48000, { perSecond: 200, max: 400000 }]);
    // its own copy goes to the worker, the file stays as it was
    expect(decode.transfer).toEqual([(decode.message['args'] as unknown[])[0]]);
    expect(files.get('a.mp3')).toEqual(new Uint8Array([1, 2, 3]));
    const begin = node.port.last('beginPcm')!;
    const pcm = (begin.message['args'] as unknown[])[0] as Float32Array;
    expect(pcm).toBeInstanceOf(Float32Array);
    expect(begin.transfer).toEqual([pcm.buffer]);
    expect(node.port.commands).toEqual(['beginPcm', 'state']);
    expect(core.loadState).toBe(WpCode.loadReady);
    expect(core.loadProgress).toBe(1);
    expect(core.duration).toBe(2);
    expect(ctx.resumes).toBe(1); // loading is a user action: the context starts
    const w = core.waveform(0, 2, 2)!;
    expect(Array.from(w.max)).toEqual([0.5, 0.25]);
  });

  it('sends a copy of the bytes, not the buffer of the file, and does not ask the browser', async () => {
    const file = files.get('c.mp3')!;
    const browser: ArrayBuffer[] = [];
    const { loader, core } = await make((env) => {
      env.newContext = ((original) => (rate?: number) => {
        const ctx = original(rate);
        ctx.decode = async (data) => {
          browser.push(data);
          throw new Error('EncodingError');
        };
        return ctx;
      })(env.newContext.bind(env));
    });
    core.loadAsync('c.mp3');
    await settle(60);
    const sent = (loader.last('decode')!.message['args'] as unknown[])[0];
    expect(sent).not.toBe(file.buffer);
    expect(new Uint8Array(sent as ArrayBuffer)).toEqual(file);
    expect(browser).toEqual([]);
    expect(core.loadState).toBe(WpCode.loadReady);
  });

  it('the browser decoder gets a copy too', async () => {
    const file = files.get('d.m4a')!;
    const browser: ArrayBuffer[] = [];
    const { core } = await make((env) => {
      env.loader = (cmd) => (cmd === 'init' ? true : cmd === 'decode' ? { code: WpCode.unsupportedFormat } : undefined);
      env.newContext = ((original) => (rate?: number) => {
        const ctx = original(rate);
        ctx.decode = async (data) => {
          browser.push(data);
          throw new Error('EncodingError');
        };
        return ctx;
      })(env.newContext.bind(env));
    });
    core.loadAsync('d.m4a');
    await settle(60);
    expect(browser).toHaveLength(1);
    expect(browser[0]).not.toBe(file.buffer);
    expect(new Uint8Array(browser[0]!)).toEqual(file);
    expect(core.loadState).toBe(WpCode.unsupportedFormat);
  });

  it('is running at once and half done once the PCM goes to the worklet', async () => {
    let finishBegin: (code: number) => void = () => undefined;
    const { core, env } = await make();
    env.worklet = (cmd) => (cmd === 'beginPcm' ? undefined : cmd === 'state' ? { ...state } : undefined);
    expect(core.loadAsync('a.mp3')).toBe(WpCode.ok);
    expect(core.loadState).toBe(WpCode.loadRunning);
    expect(core.loadProgress).toBe(0);
    await settle(40);
    expect(core.loadProgress).toBe(0.5);
    expect(core.loadState).toBe(WpCode.loadRunning);
    finishBegin = (code) =>
      env.node!.port.deliver({ id: env.node!.port.last('beginPcm')!.message['id'], result: code });
    finishBegin(WpCode.ok);
    await settle(40);
    expect(core.loadState).toBe(WpCode.loadReady);
  });

  it('a missing file is WpCode.fileNotFound', async () => {
    const { core, node } = await loaded('missing.mp3');
    expect(core.loadState).toBe(WpCode.fileNotFound);
    expect(node.port.commands).toEqual([]);
  });

  it('AAC/M4A: the browser decodes, the loader converts', async () => {
    const left = new Float32Array([0.1]);
    const right = new Float32Array([0.2]);
    const { core, loader, ctx } = await loaded('b.m4a', (env) => {
      env.loader = (cmd) =>
        cmd === 'init'
          ? true
          : cmd === 'decode'
            ? { code: WpCode.unsupportedFormat }
            : cmd === 'convert'
              ? decoded()
              : undefined;
      env.newContext = ((original) => (rate?: number) => {
        const ctx = original(rate);
        ctx.decode = async (data) => {
          expect(new Uint8Array(data)).toEqual(new Uint8Array([4, 5]));
          return { numberOfChannels: 2, sampleRate: 44100, getChannelData: (c) => (c === 0 ? left : right) };
        };
        return ctx;
      })(env.newContext.bind(env));
    });
    expect(loader.last('convert')!.message['args']).toEqual([
      [left, right],
      44100,
      ctx.sampleRate,
      { perSecond: 200, max: 400000 },
    ]);
    expect(core.loadState).toBe(WpCode.loadReady);
  });

  it('a file neither the core nor the browser can decode keeps the code of the core', async () => {
    const { core, node, loader } = await loaded('b.m4a', (env) => {
      env.loader = (cmd) => (cmd === 'init' ? true : cmd === 'decode' ? { code: WpCode.unsupportedFormat } : undefined);
    });
    expect(core.loadState).toBe(WpCode.unsupportedFormat);
    expect(loader.commands).toEqual(['init', 'decode']);
    expect(node.port.commands).toEqual([]);
  });

  it('other errors of the core are reported as they are, without the browser', async () => {
    const { core, loader } = await loaded('a.mp3', (env) => {
      env.loader = (cmd) => (cmd === 'init' ? true : cmd === 'decode' ? { code: WpCode.outOfMemory } : undefined);
    });
    expect(core.loadState).toBe(WpCode.outOfMemory);
    expect(loader.commands).toEqual(['init', 'decode']);
  });

  it('an error of the worklet ends the load with its code; the previous title stays', async () => {
    const { core, node } = await loaded('a.mp3', (env) => {
      env.worklet = (cmd) => (cmd === 'beginPcm' ? WpCode.outOfMemory : undefined);
    });
    expect(core.loadState).toBe(WpCode.outOfMemory);
    expect(node.port.commands).toEqual(['beginPcm']);
    expect(core.waveform(0, 1, 1)).toBeNull();
  });

  it('a failing worker counts as an unsupported format', async () => {
    const { core } = await loaded('a.mp3', (env) => {
      env.loader = (cmd) => (cmd === 'init' ? true : new Error('crash'));
    });
    expect(core.loadState).toBe(WpCode.unsupportedFormat);
  });

  it('a newer load wins over an older one at every step', async () => {
    const { core, env, node } = await make();
    let slow: (bytes: Uint8Array | null) => void = () => undefined;
    const slowCore = await WebAudioCore.create({
      bytesOf: (path) => (path === 'slow' ? new Promise((r) => (slow = r)) : bytesOf(path)),
      env,
    });
    slowCore.loadAsync('slow');
    slowCore.loadAsync('a.mp3');
    await settle(60);
    expect(slowCore.loadState).toBe(WpCode.loadReady);
    slow(null); // the old load finds its file missing: no effect any more
    await settle(20);
    expect(slowCore.loadState).toBe(WpCode.loadReady);
    expect(core.loadState).toBe(WpCode.loadIdle);
    expect(node.port.commands).toEqual([]);
  });

  it('a newer load drops the result of an older decode, PCM and error alike', async () => {
    for (const late of ['ok', 'error', 'begin', 'throw'] as const) {
      const env = new FakeEnv();
      const pending: ((v: unknown) => void)[] = [];
      env.worklet = (cmd) =>
        cmd === 'state' ? { ...state } : cmd === 'beginPcm' && late === 'begin' ? undefined : WpCode.ok;
      env.loader = (cmd) => {
        if (cmd === 'init') return true;
        if (pending.length === 0 && late !== 'begin') return undefined; // the first decode waits
        return decoded();
      };
      const core = await WebAudioCore.create({ bytesOf, env });
      const loader = env.workers[0]!.endpoint;
      core.loadAsync('a.mp3');
      await settle(20);
      pending.push(() => undefined);
      core.loadAsync('a.mp3');
      await settle(60);
      expect(core.loadState).toBe(late === 'begin' ? WpCode.loadRunning : WpCode.loadReady);
      const firstDecode = loader.sent.find((s) => s.message['cmd'] === 'decode')!.message['id'];
      if (late !== 'begin') {
        const answer =
          late === 'ok'
            ? { result: decoded() }
            : late === 'error'
              ? { result: { code: WpCode.outOfMemory } }
              : { error: 'x' };
        loader.deliver({ id: firstDecode, ...answer });
        await settle(40);
        expect(core.loadState).toBe(WpCode.loadReady);
        expect(env.node!.port.commands.filter((c) => c === 'beginPcm')).toHaveLength(1);
      } else {
        // the first title's PCM is answered after the second load started
        const begins = env.node!.port.sent.filter((s) => s.message['cmd'] === 'beginPcm');
        expect(begins).toHaveLength(2);
        env.node!.port.deliver({ id: begins[0]!.message['id'], result: WpCode.outOfMemory });
        await settle(20);
        expect(core.loadState).toBe(WpCode.loadRunning);
        env.node!.port.deliver({ id: begins[1]!.message['id'], result: WpCode.ok });
        await settle(40);
        expect(core.loadState).toBe(WpCode.loadReady);
      }
    }
  });

  it('the state after the PCM counts even if older than the last command', async () => {
    const { core } = await loaded('a.mp3', (env) => {
      env.worklet = (cmd) =>
        cmd === 'beginPcm' ? WpCode.ok : cmd === 'state' ? { ...state, duration: 7, position: 1.5, ack: 0 } : undefined;
    });
    expect(core.duration).toBe(7);
    expect(core.position).toBe(1.5);
  });
});

describe('#116/AK4 #120/AK2 trimming in the browser: the core in the loader worker cuts the file', () => {
  it('sends a copy of the file with the range and returns the cut file', async () => {
    const cut = new Uint8Array([9, 9]);
    const { core, loader } = await make((env) => {
      env.loader = (cmd) =>
        cmd === 'init' ? true : cmd === 'trim' ? { code: WpCode.ok, bytes: cut, start: 1.25, end: 3.5 } : undefined;
    });
    const file = new Uint8Array([1, 2, 3, 4]);
    const r = await core.trim(file, 1.2, 3.5);
    expect(r).toEqual({ code: WpCode.ok, bytes: cut, start: 1.25, end: 3.5 });
    const sent = loader.last('trim')!;
    expect(sent.message['args']).toEqual([file.buffer, 1.2, 3.5]);
    expect((sent.message['args'] as unknown[])[0]).not.toBe(file.buffer);
    expect(sent.transfer).toEqual([(sent.message['args'] as unknown[])[0]]);
  });

  it('an error of the core has no bytes', async () => {
    const { core } = await make((env) => {
      env.loader = (cmd) => (cmd === 'init' ? true : cmd === 'trim' ? { code: WpCode.multipleTracks } : undefined);
    });
    expect(await core.trim(new Uint8Array([1]), 0, 2)).toEqual({
      code: WpCode.multipleTracks,
      bytes: null,
      start: 0,
      end: 0,
    });
  });

  it('an error of the core drops bytes it may still send', async () => {
    const { core, env } = await make();
    env.loader = () => ({ code: WpCode.invalidArgument, bytes: new Uint8Array([3]), start: 1, end: 2 });
    expect(await core.trim(new Uint8Array([1]), 0, 2)).toEqual({
      code: WpCode.invalidArgument,
      bytes: null,
      start: 0,
      end: 0,
    });
  });

  it('without bytes it fails even with code ok, and a missing range is 0', async () => {
    const { core, env } = await make();
    env.loader = () => ({ code: WpCode.ok });
    expect(await core.trim(new Uint8Array([1]), 0, 2)).toEqual({ code: WpCode.ok, bytes: null, start: 0, end: 0 });
    const bytes = new Uint8Array([3]);
    env.loader = () => ({ code: WpCode.ok, bytes });
    expect(await core.trim(new Uint8Array([1]), 0, 2)).toEqual({ code: WpCode.ok, bytes, start: 0, end: 0 });
  });
});

describe('#170/AK2 playback commands and state', () => {
  it('sends the commands of the interface to the worklet', async () => {
    const { core, node, ctx } = await make();
    core.play();
    expect(core.isPlaying).toBe(true);
    expect(ctx.resumes).toBe(1);
    core.seek(12.5);
    expect(core.position).toBe(12.5);
    core.setRate(0.5);
    core.setLoop(1, 3);
    core.clearLoop();
    core.setVolume(0.8);
    core.pause();
    expect(core.isPlaying).toBe(false);
    expect(node.port.sent.map((s) => [s.message['cmd'], s.message['args']])).toEqual([
      ['play', []],
      ['seek', [12.5]],
      ['setRate', [0.5]],
      ['setLoop', [1, 3]],
      ['setLoop', [0, 0]],
      ['setVolume', [0.8]],
      ['pause', []],
    ]);
  });

  it('wake starts the context only when it does not run', async () => {
    const { core, ctx } = await make();
    expect(core.audioRunning).toBe(false);
    core.wake();
    await settle();
    expect(core.audioRunning).toBe(true);
    core.wake();
    core.play();
    expect(ctx.resumes).toBe(1);
  });

  it('a failing resume is ignored', async () => {
    const { core, ctx } = await make();
    ctx.resume = () => Promise.reject(new Error('not allowed'));
    core.wake();
    await settle();
    expect(core.audioRunning).toBe(false);
  });

  it('takes over a reported state unless it is older than the last command', async () => {
    const { core, node } = await make();
    core.play(); // command 1
    core.seek(5); // command 2
    const report = {
      playing: false,
      position: 1,
      duration: 9,
      loopPasses: 3,
      metroRunning: true,
      metroBpm: 90,
      peak: 0.25,
    };
    node.port.deliver({ state: { ...report, ack: 1 } });
    expect(core.position).toBe(5); // older than the seek: only the level
    expect(core.isPlaying).toBe(true);
    expect(core.outputLevel).toBe(0.25);
    node.port.deliver({ state: { ...report, ack: 2, peak: 0.5 } });
    expect(core.position).toBe(1);
    expect(core.isPlaying).toBe(false);
    expect(core.duration).toBe(9);
    expect(core.loopPasses).toBe(3);
    expect(core.metronome.running).toBe(true);
    expect(core.metronome.bpm).toBe(90);
    expect(core.outputLevel).toBe(0.5);
    node.port.deliver({ state: { ...report, ack: 3, playing: true, metroRunning: false, peak: undefined } });
    expect(core.isPlaying).toBe(true);
    expect(core.metronome.running).toBe(false);
    expect(core.outputLevel).toBe(0.5); // no level: the last one stays
  });

  it('nothing plays and no metronome runs before the first state', async () => {
    const { core } = await make();
    expect(core.isPlaying).toBe(false);
    expect(core.metronome.running).toBe(false);
  });

  it('a state without ack counts as the oldest', async () => {
    const { core, node } = await make();
    node.port.deliver({ state: { ...state, position: 4 } });
    expect(core.position).toBe(4); // no command yet
    core.seek(1);
    node.port.deliver({ state: { ...state, position: 4 } });
    expect(core.position).toBe(1);
  });

  it('tells listeners every state, in seconds', async () => {
    const { core, node } = await make();
    const seen: WebCoreState[] = [];
    const stop = core.onState((s) => seen.push(s));
    node.port.deliver({
      state: {
        ...state,
        playing: true,
        position: 2,
        loopPasses: 1,
        metroRunning: true,
        peak: 0.3,
        time: 4.5,
        wall: 1500,
        busy: 2,
        ack: 0,
      },
    });
    node.port.deliver({ state: { ...state } });
    stop();
    node.port.deliver({ state: { ...state } });
    expect(seen).toEqual([
      { time: 4.5, wall: 1.5, busy: 0.002, peak: 0.3, position: 2, playing: true, loopPasses: 1, metroRunning: true },
      { time: 0, wall: 0, busy: 0, peak: 0.3, position: 0, playing: false, loopPasses: 0, metroRunning: false },
    ]);
  });

  it('ignores replies and messages that are no state', async () => {
    const { core, node } = await make();
    node.port.deliver({ state: null });
    node.port.deliver({ state: 'x' });
    node.port.deliver({ id: 99, result: 1 });
    expect(core.position).toBe(0);
  });
});

describe('#170/AK2 metronome of the core (#3)', () => {
  it('sends its commands to the same worklet', async () => {
    const { core, node, ctx } = await make();
    const m = core.metronome;
    expect(m.bpm).toBe(120);
    m.start();
    expect(m.running).toBe(true);
    expect(ctx.resumes).toBe(1);
    m.bpm = 96;
    expect(m.bpm).toBe(96);
    m.setMeter(3);
    m.setSubdivision(2);
    m.setVolume(0.7);
    m.ramp({ enabled: true, start: 80, target: 120, step: 4, everyBars: 2 });
    m.timedRamp({ enabled: false, start: 60, target: 90, seconds: 300 });
    m.stop();
    expect(m.running).toBe(false);
    expect(node.port.sent.map((s) => [s.message['cmd'], s.message['args']])).toEqual([
      ['metroStart', []],
      ['metroSetBpm', [96]],
      ['metroSetMeter', [3]],
      ['metroSetSubdivision', [2]],
      ['metroSetVolume', [0.7]],
      ['metroSetRamp', [true, 80, 120, 4, 2]],
      ['metroSetTimedRamp', [false, 60, 90, 300]],
      ['metroStop', []],
    ]);
  });
});

describe('#170/AK2 browserEnv', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('uses fetch, WebAudio and module workers of the browser', async () => {
    const made: unknown[][] = [];
    class Ctx {
      constructor(...args: unknown[]) {
        made.push(['AudioContext', ...args]);
      }
    }
    class Node {
      constructor(...args: unknown[]) {
        made.push(['AudioWorkletNode', ...args]);
      }
    }
    class W {
      constructor(...args: unknown[]) {
        made.push(['Worker', ...args]);
      }
    }
    const fetched: string[] = [];
    vi.stubGlobal('AudioContext', Ctx);
    vi.stubGlobal('AudioWorkletNode', Node);
    vi.stubGlobal('Worker', W);
    vi.stubGlobal('fetch', async (url: string) => {
      fetched.push(url);
      return url === 'ok' ? { ok: true, arrayBuffer: async () => new ArrayBuffer(3) } : { ok: false };
    });
    const env = browserEnv();
    expect((await env.fetchBytes('ok'))!.byteLength).toBe(3);
    expect(await env.fetchBytes('missing')).toBeNull();
    expect(fetched).toEqual(['ok', 'missing']);
    const ctx = env.newContext();
    env.newContext(192000);
    env.newCoreNode(ctx, { numberOfInputs: 0 });
    env.newWorker('w.js');
    expect(made).toEqual([
      ['AudioContext'],
      ['AudioContext', { sampleRate: 192000 }],
      ['AudioWorkletNode', ctx, 'wp-core', { numberOfInputs: 0 }],
      ['Worker', 'w.js', { type: 'module' }],
    ]);
    // a minimal valid module: magic and version
    const module = await env.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]).buffer);
    expect(module).toBeInstanceOf(WebAssembly.Module);
    expect(env.setAudioSession('playback')).toBe(false); // Node.js has no Audio Session API
  });
});
