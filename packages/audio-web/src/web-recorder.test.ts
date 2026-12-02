// #170/AK2: recording over wp_recorder.js (#157), against stand-ins for the browser and the recording worker.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeEnv, FakeRecorderEnv, settle } from '../test/fakes.ts';
import { WpCode } from './types.ts';
import { WebAudioCore } from './web-audio-core.ts';
import {
  browserRecorderEnv,
  MICROPHONE_CONSTRAINTS,
  RECORDING_CHANNELS,
  RECORDINGS_FOLDER,
  WebRecorder,
  type RecordingStatus,
} from './web-recorder.ts';

async function core() {
  const env = new FakeEnv();
  return { core: await WebAudioCore.create({ bytesOf: async () => null, env, base: 'core/' }), env };
}

async function recorder(setup: (env: FakeRecorderEnv) => void = () => undefined) {
  const { core: c, env: coreEnv } = await core();
  const env = new FakeRecorderEnv((cmd) =>
    cmd === 'init'
      ? true
      : cmd === 'start'
        ? WpCode.ok
        : cmd === 'stop'
          ? { code: 0, size: 10, seconds: 2, keptSeconds: 2 }
          : undefined,
  );
  setup(env);
  const r = (await WebRecorder.create(c, env))!;
  return { r, env, core: c, ctx: coreEnv.contexts.at(-1)! };
}

describe('#157 #170/AK2 WebRecorder.create', () => {
  it('starts the recording worker with the compiled core', async () => {
    const { r, env, core: c } = await recorder();
    expect(r).toBeInstanceOf(WebRecorder);
    expect(env.workerUrl).toBe('core/wp_recorder.js');
    expect(env.worker.sent[0]!.message).toEqual({ id: 1, cmd: 'init', args: [c.wasmModule] });
    expect(r.microphoneOpen).toBe(false);
    expect(r.problem).toBeNull();
  });

  it('is null where the browser cannot record', async () => {
    const { core: c } = await core();
    const env = new FakeRecorderEnv();
    env.canRecord = false;
    expect(await WebRecorder.create(c, env)).toBeNull();
    expect(env.workerUrl).toBe('');
  });

  it('is null and ends the worker without synchronous OPFS access', async () => {
    const { core: c } = await core();
    for (const answer of [false, 'yes', 1]) {
      const env = new FakeRecorderEnv(() => answer);
      expect(await WebRecorder.create(c, env)).toBeNull();
      expect(env.worker.terminated).toBe(true);
    }
  });

  it('constants as in the Flutter app', () => {
    expect(RECORDING_CHANNELS).toBe(2);
    expect(RECORDINGS_FOLDER).toBe('WoodshedPlayerRecordings');
    expect(MICROPHONE_CONSTRAINTS).toEqual({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      video: false,
    });
  });
});

describe('#157 #170/AK2 microphone', () => {
  it('opens the microphone through «wp-mic» in the core context', async () => {
    const { r, env, ctx } = await recorder();
    expect(await r.acquire()).toBe(true);
    expect(env.constraints).toBe(MICROPHONE_CONSTRAINTS);
    expect(env.sessions).toEqual(['play-and-record']);
    expect(ctx.resumes).toBe(1);
    const mic = env.mics[0]!;
    expect(mic.options).toEqual({
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 2,
      channelCountMode: 'explicit',
      processorOptions: { channels: 2 },
    });
    expect(env.sources[0]!.connected).toEqual([mic.node]);
    expect(mic.node.connected).toEqual([ctx.destination]);
    expect(r.microphoneOpen).toBe(true);
    expect(r.problem).toBeNull();
    // open already: nothing new
    expect(await r.acquire()).toBe(true);
    expect(env.mics).toHaveLength(1);
    expect(env.sessions).toHaveLength(1);
  });

  it('refused access is false with the problem «denied»', async () => {
    for (const name of ['NotAllowedError', 'SecurityError']) {
      const { r, env } = await recorder((e) => (e.refuse = { name }));
      expect(await r.acquire()).toBe(false);
      expect(r.problem).toBe('denied');
      expect(r.microphoneOpen).toBe(false);
      expect(env.sessions).toEqual(['play-and-record', 'playback']);
      expect(env.mics).toHaveLength(0);
    }
  });

  it('no input device is true with the problem «no-input»', async () => {
    for (const refuse of [{ name: 'NotFoundError' }, {}, null as unknown as object]) {
      const { r, env } = await recorder();
      env.getUserMedia = () => Promise.reject(refuse);
      expect(await r.acquire()).toBe(true);
      expect(r.problem).toBe('no-input');
      expect(r.microphoneOpen).toBe(false);
      expect(env.sessions).toEqual(['play-and-record', 'playback']);
    }
  });

  it('a later acquire clears the problem', async () => {
    const { r, env } = await recorder((e) => (e.refuse = { name: 'NotFoundError' }));
    await r.acquire();
    env.refuse = null;
    expect(await r.acquire()).toBe(true);
    expect(r.problem).toBeNull();
  });

  it('release stops the tracks and disconnects', async () => {
    const { r, env } = await recorder();
    r.release(); // nothing open: nothing happens
    expect(env.sessions).toEqual([]);
    await r.acquire();
    r.release();
    expect(env.stream.stopped).toBe(2);
    expect(env.sources[0]!.disconnected).toBe(1);
    expect(env.mics[0]!.node.disconnected).toBe(1);
    expect(r.microphoneOpen).toBe(false);
    expect(env.sessions).toEqual(['play-and-record', 'playback']);
    r.release();
    expect(env.stream.stopped).toBe(2);
  });
});

describe('#157 #170/AK2 takes', () => {
  it('a take needs the open microphone', async () => {
    const { r, env } = await recorder();
    expect(await r.start({ name: 'a.flac' })).toBe(WpCode.invalidArgument);
    expect(env.worker.commands).toEqual(['init']);
  });

  it('starts a plain take: port to «wp-mic», options and the other port to the worker', async () => {
    const { r, env, ctx } = await recorder();
    await r.acquire();
    expect(await r.start({ name: 'take-1.flac' })).toBe(WpCode.ok);
    const channel = env.channels[0]!;
    expect(env.mics[0]!.node.port.sent).toEqual([{ message: { port: channel.port1 }, transfer: [channel.port1] }]);
    const start = env.worker.last('start')!;
    expect(start.message['args']).toEqual([
      {
        name: 'take-1.flac',
        sampleRate: ctx.sampleRate,
        channels: 2,
        armed: false,
        thresholdDb: 0,
        silenceSeconds: 0,
        tailSeconds: 0,
      },
      channel.port2,
    ]);
    expect(start.transfer).toEqual([channel.port2]);
    expect(ctx.resumes).toBe(1);
    expect(start.message['args'] as unknown[]).not.toHaveProperty('0.storageLimit');
  });

  it('a take starts the context again if the browser stopped it', async () => {
    const { r, ctx } = await recorder();
    await r.acquire();
    ctx.state = 'suspended';
    await r.start({ name: 'e.flac' });
    expect(ctx.resumes).toBe(2);
  });

  it('#147 an armed take with its gate, and the storage limit of the tests', async () => {
    const { r, env } = await recorder();
    await r.acquire();
    await r.start({
      name: 'b.flac',
      armed: { thresholdDb: -30, silenceSeconds: 4, tailSeconds: 1 },
      storageLimit: 4096,
    });
    expect((env.worker.last('start')!.message['args'] as unknown[])[0]).toMatchObject({
      armed: true,
      thresholdDb: -30,
      silenceSeconds: 4,
      tailSeconds: 1,
      storageLimit: 4096,
    });
  });

  it('the code of the worker is the result of start', async () => {
    const { r, env } = await recorder();
    env.worker.answer = (cmd) => (cmd === 'start' ? -8 : undefined);
    await r.acquire();
    expect(await r.start({ name: 'c.flac' })).toBe(-8);
  });

  it('stop asks «wp-mic» for the rest of its block and returns the finished take', async () => {
    const { r, env } = await recorder();
    await r.acquire();
    await r.start({ name: 'd.flac' });
    expect(await r.stop()).toEqual({ code: 0, size: 10, seconds: 2, keptSeconds: 2 });
    expect(env.mics[0]!.node.port.sent.at(-1)).toEqual({ message: { stop: true }, transfer: [] });
    expect(env.worker.commands).toEqual(['init', 'start', 'stop']);
  });

  it('stop without microphone still finishes the take in the worker', async () => {
    const { r, env } = await recorder();
    await r.stop();
    expect(env.worker.commands).toEqual(['init', 'stop']);
  });

  it('tells listeners every status of the worker', async () => {
    const { r, env } = await recorder();
    const seen: RecordingStatus[] = [];
    const stop = r.onStatus((s) => seen.push(s));
    const status = { name: 'd.flac', gate: 2, seconds: 1, keptSeconds: 0.5, level: 0.3, silent: false };
    env.worker.deliver({ status });
    env.worker.deliver({ status: { ...status, interrupted: 'storage' } });
    env.worker.deliver({ status: null });
    env.worker.deliver({ status: 'x' });
    stop();
    env.worker.deliver({ status });
    await settle();
    expect(seen).toEqual([status, { ...status, interrupted: 'storage' }]);
  });
});

describe('#170/AK2 browserRecorderEnv', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('records only with getUserMedia and AudioWorkletNode', () => {
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: () => undefined } });
    vi.stubGlobal('AudioWorkletNode', class {});
    expect(browserRecorderEnv().supported()).toBe(true);
    vi.stubGlobal('AudioWorkletNode', undefined);
    expect(browserRecorderEnv().supported()).toBe(false);
    vi.stubGlobal('AudioWorkletNode', class {});
    vi.stubGlobal('navigator', { mediaDevices: {} });
    expect(browserRecorderEnv().supported()).toBe(false);
    vi.stubGlobal('navigator', {});
    expect(browserRecorderEnv().supported()).toBe(false);
    vi.stubGlobal('navigator', undefined);
    expect(browserRecorderEnv().supported()).toBe(false);
  });

  it('uses the microphone, WebAudio, workers and message channels of the browser', async () => {
    const made: unknown[][] = [];
    const stream = { getTracks: () => [] };
    const media: unknown[] = [];
    vi.stubGlobal('navigator', {
      mediaDevices: {
        getUserMedia: async (c: unknown) => {
          media.push(c);
          return stream;
        },
      },
    });
    vi.stubGlobal(
      'AudioWorkletNode',
      class {
        constructor(...args: unknown[]) {
          made.push(['AudioWorkletNode', ...args]);
        }
      },
    );
    vi.stubGlobal(
      'Worker',
      class {
        constructor(...args: unknown[]) {
          made.push(['Worker', ...args]);
        }
      },
    );
    const env = browserRecorderEnv();
    expect(await env.getUserMedia(MICROPHONE_CONSTRAINTS)).toBe(stream);
    expect(media).toEqual([MICROPHONE_CONSTRAINTS]);
    const source = {};
    const ctx = { createMediaStreamSource: (s: unknown) => (s === stream ? source : null) };
    expect(env.newSource(ctx as never, stream)).toBe(source);
    env.newMicNode(ctx as never, { numberOfInputs: 1 });
    env.newWorker('r.js');
    expect(made).toEqual([
      ['AudioWorkletNode', ctx, 'wp-mic', { numberOfInputs: 1 }],
      ['Worker', 'r.js', { type: 'module' }],
    ]);
    const channel = env.newChannel();
    expect(channel.port1).toBeInstanceOf(MessagePort);
    channel.port1.close();
    channel.port2.close();
    expect(env.setAudioSession('playback')).toBe(false);
  });
});
