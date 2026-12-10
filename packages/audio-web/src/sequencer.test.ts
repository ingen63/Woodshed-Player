// #193: the sample sequencer (#188) of WebAudioCore over the worklet RPC, and the underrun counter of the worklet.
// The worklet and the core themselves are tested in wasm/ (make test-wasm: contract cases as natively) and in the
// browser (apps/woodshed/e2e/sequencer.spec.ts).
import { describe, expect, it } from 'vitest';
import { FakeEnv } from '../test/fakes.ts';
import { packSeqEvents, WpCode, WpSeq, WpSeqCurve } from './types.ts';
import { WebAudioCore } from './web-audio-core.ts';
import header from '../../audio-core/include/wp_core.h?raw';

const files = new Map<string, Uint8Array>([
  ['click.wav', new Uint8Array([1, 2, 3])],
  ['tone.m4a', new Uint8Array([4, 5])],
]);
const bytesOf = async (path: string) => files.get(path) ?? null;

const state = { playing: false, position: 0, duration: 0, loopPasses: 0, metroRunning: false, metroBpm: 120 };
const seqState = { seqRunning: false, seqBpm: 120, seqLoopPasses: 0, seqPositionBeats: 1 };

function decoded(code: number = WpCode.ok) {
  return {
    code,
    pcm: new Float32Array([0.5, -0.5, 0.25, -0.25]),
    duration: 0.1,
    mins: new Float32Array(1),
    maxs: new Float32Array(1),
  };
}

async function make(setup: (env: FakeEnv) => void = () => undefined) {
  const env = new FakeEnv();
  env.worklet = (cmd) =>
    cmd === 'seqLoadInterleaved'
      ? 7
      : cmd.startsWith('seq') && cmd !== 'seqStop' && !cmd.startsWith('seqSet')
        ? WpCode.ok
        : undefined;
  env.loader = (cmd) => (cmd === 'init' ? true : cmd === 'decode' ? decoded() : undefined);
  setup(env);
  const core = await WebAudioCore.create({ bytesOf, env, base: 'core/' });
  return {
    env,
    core,
    seq: core.sequencer,
    node: env.node!,
    loader: env.workers[0]!.endpoint,
    ctx: env.contexts.at(-1)!,
  };
}

function define(name: string): number {
  const m = new RegExp(`#define ${name} (-?[0-9.]+)`).exec(header);
  if (!m) throw new Error(`${name} missing in wp_core.h`);
  return Number(m[1]);
}

describe('#193/AK1 codes and limits of the sequencer as in wp_core.h', () => {
  it.each([
    ['unknownSample', 'WP_ERR_UNKNOWN_SAMPLE'],
    ['inPast', 'WP_ERR_IN_PAST'],
    ['emptyPlan', 'WP_ERR_EMPTY_PLAN'],
    ['sampleInUse', 'WP_ERR_SAMPLE_IN_USE'],
  ] as const)('%s is %s', (key, name) => {
    expect(WpCode[key]).toBe(define(name));
  });

  it('limits', () => {
    expect(WpSeq.tracks).toBe(define('WP_SEQ_TRACKS'));
    expect(WpSeq.maxSamples).toBe(define('WP_SEQ_MAX_SAMPLES'));
    expect(WpSeq.maxEvents).toBe(define('WP_SEQ_MAX_EVENTS'));
    expect(WpSeq.maxVoices).toBe(define('WP_SEQ_MAX_VOICES'));
    expect(WpSeq.minBpm).toBe(define('WP_SEQ_MIN_BPM'));
    expect(WpSeq.maxBpm).toBe(define('WP_SEQ_MAX_BPM'));
  });

  it('#204/AK7 curves and limits of the envelope', () => {
    expect(WpSeqCurve.linear).toBe(define('WP_SEQ_CURVE_LINEAR'));
    expect(WpSeqCurve.parabola).toBe(define('WP_SEQ_CURVE_PARABOLA'));
    expect(WpSeqCurve.sCurve).toBe(define('WP_SEQ_CURVE_SCURVE'));
    expect(WpSeq.maxAttackSeconds).toBe(define('WP_SEQ_MAX_ATTACK_SECONDS'));
    expect(WpSeq.minReleaseSeconds).toBe(define('WP_SEQ_MIN_RELEASE_SECONDS'));
    expect(WpSeq.maxReleaseSeconds).toBe(define('WP_SEQ_MAX_RELEASE_SECONDS'));
  });

  it('wp_seq_event has the fields in the order the packing writes them', () => {
    const struct = /typedef struct wp_seq_event \{([^}]*)\}/.exec(header)![1]!;
    const fields = [...struct.matchAll(/^\s*(double|float|int) (\w+);/gm)].map((m) => `${m[1]} ${m[2]}`);
    expect(fields).toEqual(['double beat', 'double length', 'float volume', 'float pan', 'int sample', 'int track']);
    expect(WpSeq.eventBytes).toBe(8 + 8 + 4 + 4 + 4 + 4);
  });
});

describe('#193/AK1 packSeqEvents', () => {
  it('lays out each event as wp_seq_event, little endian', () => {
    const buffer = packSeqEvents([
      { beat: 1.5, sample: 3, volume: 0.5, pan: -1, length: 0.25, track: 7 },
      { beat: 2, sample: 4 },
    ]);
    expect(buffer.byteLength).toBe(2 * WpSeq.eventBytes);
    const v = new DataView(buffer);
    expect([v.getFloat64(0, true), v.getFloat64(8, true), v.getFloat32(16, true), v.getFloat32(20, true)]).toEqual([
      1.5, 0.25, 0.5, -1,
    ]);
    expect([v.getInt32(24, true), v.getInt32(28, true)]).toEqual([3, 7]);
    // defaults: whole sample, full volume, centred, track 0
    expect([v.getFloat64(32, true), v.getFloat64(40, true), v.getFloat32(48, true), v.getFloat32(52, true)]).toEqual([
      2, 0, 1, 0,
    ]);
    expect([v.getInt32(56, true), v.getInt32(60, true)]).toEqual([4, 0]);
  });

  it('no events, no bytes', () => {
    expect(packSeqEvents([]).byteLength).toBe(0);
  });
});

describe('#193/AK1 WebAudioCore.sequencer', () => {
  it('belongs to the AudioCore interface', async () => {
    const { core, seq } = await make();
    const asCore: { sequencer?: unknown } = core;
    expect(asCore.sequencer).toBe(seq);
  });

  it('a sample of the library is decoded in the loader; only its PCM goes to the worklet, transferred', async () => {
    const { seq, node, loader, ctx } = await make();
    expect(await seq!.loadSample('click.wav')).toBe(7);
    const decode = loader.last('decode')!;
    expect(decode.message['args']).toEqual([new Uint8Array([1, 2, 3]).buffer, 48000, { perSecond: 200, max: 400000 }]);
    expect(decode.transfer).toEqual([(decode.message['args'] as unknown[])[0]]);
    expect(files.get('click.wav')).toEqual(new Uint8Array([1, 2, 3]));
    const load = node.port.last('seqLoadInterleaved')!;
    const [pcm, channels, rate] = load.message['args'] as [Float32Array, number, number];
    expect(Array.from(pcm)).toEqual([0.5, -0.5, 0.25, -0.25]);
    expect([channels, rate]).toEqual([2, ctx.sampleRate]);
    expect(load.transfer).toEqual([pcm.buffer]);
    expect(node.port.commands).toEqual(['seqLoadInterleaved']);
  });

  it('a missing file is WpCode.fileNotFound, and nothing is decoded', async () => {
    const { seq, node, loader } = await make();
    expect(await seq!.loadSample('none.wav')).toBe(WpCode.fileNotFound);
    expect(loader.last('decode')).toBeUndefined();
    expect(node.port.commands).toEqual([]);
  });

  it('bytes of a file are decoded like a file of the library', async () => {
    const { seq, node, loader } = await make();
    const bytes = new Uint8Array([9, 8]);
    expect(await seq!.loadSampleBytes(bytes)).toBe(7);
    expect(loader.last('decode')!.message['args']).toEqual([new Uint8Array([9, 8]).buffer, 48000, expect.anything()]);
    expect(Array.from(bytes)).toEqual([9, 8]);
    expect(node.port.commands).toEqual(['seqLoadInterleaved']);
  });

  it('AAC/M4A: the browser decodes, the loader converts', async () => {
    const left = new Float32Array([0.1]);
    const { seq, loader, node } = await make((env) => {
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
        ctx.decode = async () => ({ numberOfChannels: 1, sampleRate: 44100, getChannelData: () => left });
        return ctx;
      })(env.newContext.bind(env));
    });
    expect(await seq!.loadSample('tone.m4a')).toBe(7);
    expect(loader.last('convert')!.message['args']).toEqual([[left], 44100, 48000, expect.anything()]);
    expect(node.port.commands).toEqual(['seqLoadInterleaved']);
  });

  it('an error of the decoder is the result, and nothing goes to the worklet', async () => {
    const { seq, node } = await make((env) => {
      env.loader = (cmd) => (cmd === 'init' ? true : cmd === 'decode' ? { code: WpCode.fileUnreadable } : undefined);
    });
    expect(await seq!.loadSample('click.wav')).toBe(WpCode.fileUnreadable);
    expect(node.port.commands).toEqual([]);
  });

  it('a file neither the core nor the browser decodes, or a failing worker, is WpCode.unsupportedFormat', async () => {
    const none = await make((env) => {
      env.loader = (cmd) => (cmd === 'init' ? true : cmd === 'decode' ? { code: WpCode.unsupportedFormat } : undefined);
    });
    expect(await none.seq!.loadSample('tone.m4a')).toBe(WpCode.unsupportedFormat);
    const failing = await make((env) => {
      env.loader = (cmd) => (cmd === 'init' ? true : cmd === 'decode' ? new Error('worker gone') : undefined);
    });
    expect(await failing.seq!.loadSample('click.wav')).toBe(WpCode.unsupportedFormat);
    expect([none.node.port.commands, failing.node.port.commands]).toEqual([[], []]);
  });

  it('the result of the worklet is the result of loading', async () => {
    const { seq } = await make((env) => {
      env.worklet = (cmd) => (cmd === 'seqLoadInterleaved' ? WpCode.outOfMemory : undefined);
    });
    expect(await seq!.loadSample('click.wav')).toBe(WpCode.outOfMemory);
  });

  it('PCM of the caller is interleaved and transferred, its arrays stay', async () => {
    const { seq, node } = await make();
    const left = new Float32Array([1, 2, 3]);
    const right = new Float32Array([4, 5, 6]);
    expect(await seq!.loadSamplePcm([left, right], 44100)).toBe(7);
    const load = node.port.last('seqLoadInterleaved')!;
    const [pcm, channels, rate] = load.message['args'] as [Float32Array, number, number];
    expect(Array.from(pcm)).toEqual([1, 4, 2, 5, 3, 6]);
    expect([channels, rate]).toEqual([2, 44100]);
    expect(load.transfer).toEqual([pcm.buffer]);
    expect(Array.from(left)).toEqual([1, 2, 3]);
    expect(await seq!.loadSamplePcm([new Float32Array([0.5, 0.25])], 8000)).toBe(7);
    expect(Array.from((node.port.last('seqLoadInterleaved')!.message['args'] as Float32Array[])[0]!)).toEqual([
      0.5, 0.25,
    ]);
  });

  it('PCM without channels, without frames or with channels of different lengths is WpCode.invalidArgument', async () => {
    const { seq, node } = await make();
    expect(await seq!.loadSamplePcm([], 48000)).toBe(WpCode.invalidArgument);
    expect(await seq!.loadSamplePcm([new Float32Array(0)], 48000)).toBe(WpCode.invalidArgument);
    expect(await seq!.loadSamplePcm([new Float32Array(2), new Float32Array(3)], 48000)).toBe(WpCode.invalidArgument);
    expect(node.port.commands).toEqual([]);
  });

  it('the plan goes as one packed block, transferred; the result is that of the core', async () => {
    const { seq, node } = await make((env) => {
      env.worklet = (cmd) => (cmd === 'seqSchedulePacked' ? WpCode.inPast : undefined);
    });
    const events = [
      { beat: 2, sample: 7, track: 1 },
      { beat: 1.5, sample: 7, volume: 0.5, pan: 1, length: 0.5 },
    ];
    expect(await seq!.schedule(3, events)).toBe(WpCode.inPast);
    const sent = node.port.last('seqSchedulePacked')!;
    const [fromBeat, bytes] = sent.message['args'] as [number, ArrayBuffer];
    expect(fromBeat).toBe(3);
    expect(new Uint8Array(bytes)).toEqual(new Uint8Array(packSeqEvents(events)));
    expect(sent.transfer).toEqual([bytes]);
  });

  it('sends the other commands with the arguments of the native seq_* commands', async () => {
    const { seq, node, ctx } = await make();
    expect(await seq!.freeSample(7)).toBe(WpCode.ok);
    expect(await seq!.clearFrom(2.5)).toBe(WpCode.ok);
    expect(ctx.resumes).toBe(0);
    expect(await seq!.start()).toBe(WpCode.ok);
    expect(ctx.resumes).toBe(1); // starting is a user action: the context starts
    expect(seq!.running).toBe(true);
    await seq!.start(3);
    seq!.bpm = 180;
    seq!.setLoop(1, 5);
    seq!.setRamp({ enabled: true, start: 100, target: 140, step: 10, everyPasses: 2 });
    seq!.setTrackVolume(3, 0.5);
    seq!.setTrackMute(2, true);
    seq!.stop();
    expect(seq!.running).toBe(false);
    expect(node.port.sent.map((s) => [s.message['cmd'], s.message['args']])).toEqual([
      ['seqFree', [7]],
      ['seqClearFrom', [2.5]],
      ['seqStart', [1]],
      ['seqStart', [3]],
      ['seqSetBpm', [180]],
      ['seqSetLoop', [1, 5]],
      ['seqSetRamp', [true, 100, 140, 10, 2]],
      ['seqTrackVolume', [3, 0.5]],
      ['seqTrackMute', [2, true]],
      ['seqStop', []],
    ]);
  });

  it('#204/AK7 the envelope of a track goes with the arguments of seq_track_envelope; the result is that of the core', async () => {
    const { seq, node } = await make((env) => {
      env.worklet = (cmd) => (cmd === 'seqTrackEnvelope' ? WpCode.invalidArgument : undefined);
    });
    expect(await seq!.setTrackEnvelope(8, 0.01, 0.03, WpSeqCurve.parabola)).toBe(WpCode.invalidArgument);
    expect(node.port.last('seqTrackEnvelope')!.message['args']).toEqual([8, 0.01, 0.03, 1]);
  });

  it('a start the core refuses does not count as running', async () => {
    const { seq } = await make((env) => {
      env.worklet = (cmd) => (cmd === 'seqStart' ? WpCode.emptyPlan : undefined);
    });
    expect(await seq!.start()).toBe(WpCode.emptyPlan);
    expect(seq!.running).toBe(false);
  });

  it('an error of the worklet rejects', async () => {
    const { seq } = await make((env) => {
      env.worklet = () => new Error('Unbekannter Befehl seqFree');
    });
    await expect(seq!.freeSample(1)).rejects.toThrow('Unbekannter Befehl seqFree');
  });

  it('the tempo is clamped as in the core until the worklet reports it', async () => {
    const { seq, node } = await make();
    expect(seq!.bpm).toBe(120);
    seq!.bpm = 500;
    expect(seq!.bpm).toBe(WpSeq.maxBpm);
    seq!.bpm = 5;
    expect(seq!.bpm).toBe(WpSeq.minBpm);
    expect(node.port.sent.map((s) => s.message['args'])).toEqual([[500], [5]]);
  });

  it('reads running, tempo, passes and position from the reported state, unless it is older than a command', async () => {
    const { seq, node } = await make();
    expect([seq!.running, seq!.loopPasses, seq!.positionBeats]).toEqual([false, 0, 1]);
    const lastId = node.port.sent.length;
    node.port.deliver({
      state: { ...state, seqRunning: true, seqBpm: 150, seqLoopPasses: 3, seqPositionBeats: 4.5, ack: lastId },
    });
    expect([seq!.running, seq!.bpm, seq!.loopPasses, seq!.positionBeats]).toEqual([true, 150, 3, 4.5]);
    seq!.stop();
    node.port.deliver({ state: { ...state, ...seqState, seqRunning: true, ack: 0 } });
    expect(seq!.running).toBe(false);
    node.port.deliver({ state: { ...state, ...seqState, ack: 99 } });
    expect([seq!.running, seq!.bpm, seq!.loopPasses, seq!.positionBeats]).toEqual([false, 120, 0, 1]);
  });

  it('#203/AK4 the timing pairs the position with the time of the AudioContext of the same block', async () => {
    const { seq, node } = await make();
    expect(seq!.timing).toEqual({ beat: 1, time: null });
    const lastId = node.port.sent.length;
    node.port.deliver({ state: { ...state, ...seqState, seqPositionBeats: 4.5, seqTime: 2.25, ack: lastId } });
    expect(seq!.timing).toEqual({ beat: 4.5, time: 2.25 });
    node.port.deliver({ state: { ...state, ...seqState, seqPositionBeats: 5, seqTime: null, ack: lastId } });
    expect(seq!.timing).toEqual({ beat: 5, time: null });
    // a state without a time (an older worklet) has none
    node.port.deliver({ state: { ...state, ...seqState, seqPositionBeats: 6, seqTime: undefined, ack: lastId } });
    expect(seq!.timing).toEqual({ beat: 6, time: null });
  });
});

describe('#193/AK3 underrun counter of the worklet', () => {
  it('is 0 until the worklet reports one', async () => {
    const { core } = await make();
    expect([core.underruns, core.underrunSeconds]).toEqual([0, 0]);
  });

  it('is read from every reported state, also one older than the last command', async () => {
    const { core, node } = await make();
    core.sequencer.stop();
    node.port.deliver({ state: { ...state, ...seqState, underruns: 2, underrunSeconds: 0.012, ack: 0 } });
    expect([core.underruns, core.underrunSeconds]).toEqual([2, 0.012]);
    node.port.deliver({ state: { ...state, ...seqState, ack: 5 } });
    expect([core.underruns, core.underrunSeconds]).toEqual([2, 0.012]);
    node.port.deliver({ state: { ...state, underruns: 3, underrunSeconds: 'x', ack: 5 } });
    expect([core.underruns, core.underrunSeconds]).toEqual([3, 0.012]);
  });

  it('the worklet reports its state often enough for a measurement', async () => {
    const { env } = await make();
    expect(env.nodeOptions!.processorOptions).toMatchObject({ stateEvery: 0.01 });
  });
});
