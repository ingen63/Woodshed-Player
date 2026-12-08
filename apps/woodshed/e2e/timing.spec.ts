// #203/AK4: the sequencer (wp-core) and the microphone (wp-mic) share the clock of the AudioContext, with the real
// worklet and WASM core of the build in an OfflineAudioContext. The state pairs the beat with the time its frame is
// due (`seqTime`); «wp-mic» tells with each block the frame of the AudioContext it begins at (`at`), so the recording
// worker knows when its stream began. Needs the WASM core in dist/wp_core/ like sequencer.spec.ts.
import { expect, test } from '@playwright/test';

interface Result {
  blocks: { at: number; frames: number }[];
  state: { seqPositionBeats: number; seqTime: number; seqRunning: boolean };
  before: { seqTime: number | null };
}

test('#203/AK4 beat, time and the blocks of the microphone in the clock of the AudioContext', async ({ page }) => {
  await page.goto('/manifest.json');
  const result: Result = await page.evaluate(async () => {
    const SR = 48000;
    const module = await WebAssembly.compile(await (await fetch('/wp_core/wp_core_web.wasm')).arrayBuffer());
    const ctx = new OfflineAudioContext(2, 2 * SR, SR);
    await ctx.audioWorklet.addModule('/wp_core/wp_worklet.js');
    const node = new AudioWorkletNode(ctx, 'wp-core', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      processorOptions: { module },
    });
    node.connect(ctx.destination);
    const mic = new AudioWorkletNode(ctx, 'wp-mic', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 2,
      channelCountMode: 'explicit',
      processorOptions: { channels: 2, block: 1000 },
    });
    const source = ctx.createConstantSource();
    source.offset.value = 0.25;
    source.connect(mic);
    mic.connect(ctx.destination);
    source.start();
    let id = 0;
    const waiting = new Map<number, (value: unknown) => void>();
    node.port.onmessage = ({ data }: MessageEvent<{ id?: number; result?: unknown; error?: string }>) => {
      if (data.id !== undefined) waiting.get(data.id)?.(data.error === undefined ? data.result : `error ${data.error}`);
    };
    const call = (cmd: string, args: unknown[] = [], transfer: Transferable[] = []) =>
      new Promise((resolve) => {
        waiting.set(++id, resolve);
        node.port.postMessage({ id, cmd, args }, transfer);
      });
    const blocks: { at: number; frames: number }[] = [];
    let enough = () => {};
    // the blocks come after the rendering: from the first after 1 s on there are more than 30
    const gotEnough = new Promise<void>((r) => (enough = r));
    const channel = new MessageChannel();
    channel.port1.onmessage = ({ data }: MessageEvent<{ frames?: Float32Array; at?: number }>) => {
      if (data.frames && data.at !== undefined) blocks.push({ at: data.at, frames: data.frames.length / 2 });
      if (data.at !== undefined && data.at >= SR) enough();
    };
    const pcm = new Float32Array(2 * 480).fill(0.1);
    const event = new ArrayBuffer(32);
    const v = new DataView(event);
    v.setFloat64(0, 1, true);
    v.setFloat32(16, 1, true);
    let before = { seqTime: null as number | null };
    // At 0.48 s (180 render quanta; a suspension falls on a quantum): the microphone goes to the worker's port, the sequencer starts at beat 1 with 120 BPM.
    void ctx.suspend(0.48).then(async () => {
      before = (await call('state')) as typeof before;
      mic.port.postMessage({ port: channel.port2 }, [channel.port2]);
      const sample = (await call('seqLoadInterleaved', [pcm, 2, SR], [pcm.buffer])) as number;
      v.setInt32(24, sample, true);
      await call('seqSchedulePacked', [1, event], [event]);
      await call('seqSetBpm', [120]);
      await call('seqStart', [1]);
      await ctx.resume();
    });
    let state = { seqPositionBeats: 0, seqTime: 0, seqRunning: false };
    void ctx.suspend(1.2).then(async () => {
      state = (await call('state')) as typeof state;
      await ctx.resume();
    });
    await ctx.startRendering();
    await gotEnough;
    return { blocks, state, before };
  });
  // Before the start the sequencer has rendered blocks: the time is that of the frame after the last one.
  expect(result.before.seqTime).toBe(0.48);
  // 120 BPM from 0.48 s: at 1.2 s it stands on beat 1 + 0.72 × 2, due at that very time.
  expect(result.state.seqTime).toBe(1.2);
  expect(result.state.seqRunning).toBe(true);
  expect(result.state.seqPositionBeats).toBeCloseTo(2.44, 9);
  // The blocks of the microphone begin with the first frame after the port came (0.48 s) and follow without a gap.
  expect(result.blocks[0]?.at).toBe(23040);
  for (let i = 1; i < result.blocks.length; i++) {
    const prev = result.blocks[i - 1]!;
    expect(result.blocks[i]!.at).toBe(prev.at + prev.frames);
  }
  expect(result.blocks.length).toBeGreaterThan(30);
});
