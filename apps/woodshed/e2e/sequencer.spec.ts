// #193/AK2: the sample sequencer (#188) in the browser, with the real worklet (wp_worklet.js) and WASM core of the
// build in an OfflineAudioContext: sine samples, planned events exact to the frame, a loop and a tempo change. The
// commands are those WebAudioCore sends (packages/audio-web/src/web-audio-core.ts): the PCM and the events packed as
// wp_seq_event go to the worklet over its port while the context is suspended. Needs the WASM core in dist/wp_core/
// (app/tool/build_web_core.sh before the build); the job «ts» in CI has no Emscripten and leaves this test out.
import { expect, test } from '@playwright/test';

interface Result {
  onsets: number[];
  state: { seqRunning: boolean; seqBpm: number; seqLoopPasses: number };
  replies: unknown[];
}

test('#193/AK2 planned events sound exact to the frame, loop and tempo change work', async ({ page }) => {
  const wasm = await page.request.get('/wp_core/wp_core_web.wasm');
  test.skip(!wasm.ok(), 'WASM core missing in dist/wp_core/ (app/tool/build_web_core.sh, then the build)');
  await page.goto('/manifest.json');
  const result: Result = await page.evaluate(async () => {
    const SR = 48000;
    const BLOCK = 128;
    const module = await WebAssembly.compile(await (await fetch('/wp_core/wp_core_web.wasm')).arrayBuffer());
    const ctx = new OfflineAudioContext(2, 6 * SR, SR);
    await ctx.audioWorklet.addModule('/wp_core/wp_worklet.js');
    const node = new AudioWorkletNode(ctx, 'wp-core', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      processorOptions: { module },
    });
    node.connect(ctx.destination);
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
    // A sine of 1 kHz, 20 ms, fading out; it starts at its peak, so its first frame shows the onset.
    const frames = SR / 50;
    const pcm = new Float32Array(2 * frames);
    for (let i = 0; i < frames; i++) {
      pcm[2 * i] = pcm[2 * i + 1] = 0.5 * Math.sin((2 * Math.PI * 1000 * i) / SR + Math.PI / 2) * (1 - i / frames);
    }
    // wp_seq_event: beat, length (f64), volume, pan (f32), sample, track (i32)
    const pack = (events: { beat: number; sample: number }[]) => {
      const buffer = new ArrayBuffer(events.length * 32);
      const v = new DataView(buffer);
      events.forEach((e, i) => {
        v.setFloat64(i * 32, e.beat, true);
        v.setFloat64(i * 32 + 8, 0, true);
        v.setFloat32(i * 32 + 16, 1, true);
        v.setFloat32(i * 32 + 20, 0, true);
        v.setInt32(i * 32 + 24, e.sample, true);
        v.setInt32(i * 32 + 28, 0, true);
      });
      return buffer;
    };
    const replies: unknown[] = [];
    let state = { seqRunning: false, seqBpm: 0, seqLoopPasses: 0 };
    // After the first block: sample, plan (beats 1, 2, 2.5, 3, 4), 120 BPM, loop [1, 5), start.
    void ctx.suspend(BLOCK / SR).then(async () => {
      const sample = (await call('seqLoadInterleaved', [pcm, 2, SR], [pcm.buffer])) as number;
      replies.push(sample);
      const plan = pack([1, 2, 2.5, 3, 4].map((beat) => ({ beat, sample })));
      replies.push(await call('seqSchedulePacked', [1, plan], [plan]));
      replies.push(await call('seqSetBpm', [120]));
      replies.push(await call('seqSetLoop', [1, 5]));
      replies.push(await call('seqStart', [1]));
      await ctx.resume();
    });
    // In the second pass, between beats 1 and 2: 180 BPM from the next whole beat.
    void ctx.suspend((845 * BLOCK) / SR).then(async () => {
      replies.push(await call('seqSetBpm', [180]));
      await ctx.resume();
    });
    void ctx.suspend((2200 * BLOCK) / SR).then(async () => {
      state = (await call('state')) as typeof state;
      await ctx.resume();
    });
    const out = (await ctx.startRendering()).getChannelData(0);
    const onsets: number[] = [];
    for (let i = 0; i < out.length; i++) {
      if (Math.abs(out[i]!) > 0.1 && (onsets.length === 0 || i - onsets.at(-1)! > SR / 25)) onsets.push(i);
    }
    return { onsets, state, replies };
  });
  // start after the first block (128 frames); 120 BPM: a beat is 24000 frames, a pass of the loop 96000
  const pass1 = [0, 24000, 36000, 48000, 72000];
  // tempo change at frame 108160 (pass 2 between beats 1 and 2): beat 2 still at 120 BPM, then 16000 frames a beat
  const pass2 = [96000, 120000, 128000, 136000, 152000];
  const at180 = [0, 16000, 24000, 32000, 48000];
  const pass3 = at180.map((f) => 168000 + f);
  const pass4 = at180.map((f) => 232000 + f);
  const expected = [...pass1, ...pass2, ...pass3, ...pass4].map((f) => f + 128).filter((f) => f < 6 * 48000);
  expect(result.replies[0]).toBeGreaterThan(0);
  expect(result.replies.slice(1)).toEqual([0, undefined, undefined, 0, undefined]);
  expect(result.onsets).toEqual(expected);
  expect(result.state).toMatchObject({ seqRunning: true, seqBpm: 180, seqLoopPasses: 3 });
});
