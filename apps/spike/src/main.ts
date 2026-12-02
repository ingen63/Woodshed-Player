// Page of the M1 spike (#168): buttons for the five functions and the measurement. The same steps as
// the Flutter app's WP_SMOKE=bench, so the numbers compare (docs/MIGRATION-MESSUNG.md):
// 1. ready: page shown and core ready;
// 2. play to sound: from the call of play until the position moves (median of 5);
// 3. long run: rate 0.5, loop 5–15 s, position sampled every 20 ms; a stall is a gap > 100 ms
//    without movement, the lag is how far the played source time trails the wall clock at the end.
import { invoke } from '@tauri-apps/api/core';
import { inTauri, SpikeCore, TauriCore, WebCore } from './core';

const $ = (id: string) => document.getElementById(id)!;
const log = (s: string) => ($('log').textContent += s + '\n');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];

async function playToSound(core: SpikeCore): Promise<number> {
  await core.pause();
  await core.seek(0);
  await sleep(150);
  const [start] = await core.position();
  const t0 = performance.now();
  await core.play();
  for (;;) {
    const [p] = await core.position();
    if (p > start) return performance.now() - t0;
    if (performance.now() - t0 > 2000) return NaN;
  }
}

async function longRun(core: SpikeCore, seconds: number) {
  const a = 5, b = 15, rate = 0.5;
  await core.pause();
  await core.setRate(rate);
  await core.setLoop(a, b);
  await core.seek(a);
  await sleep(150);
  await core.play();
  const [p0, n0] = await core.position();
  const t0 = performance.now();
  let last = p0, lastMove = t0, stalls = 0, longest = 0, progress = 0;
  while (performance.now() - t0 < seconds * 1000) {
    await sleep(20);
    const [p, n] = await core.position();
    const now = performance.now();
    if (p !== last) {
      const gap = now - lastMove;
      if (gap > 100) stalls++;
      longest = Math.max(longest, gap);
      last = p;
      lastMove = now;
    }
    progress = (n - n0) * (b - a) + (p - p0);
    $('pos').textContent = `${p.toFixed(2)} s, passes ${n - n0}`;
  }
  const wall = (performance.now() - t0) / 1000;
  await core.pause();
  // source seconds that should have played minus those that did, in wall-clock milliseconds
  const lagMs = ((wall * rate - progress) / rate) * 1000;
  return { seconds: wall, stalls, longestGapMs: Math.round(longest), lagMs: Math.round(lagMs) };
}

async function measure(core: SpikeCore, seconds: number, readyMs: number) {
  const latencies: number[] = [];
  for (let i = 0; i < 5; i++) latencies.push(await playToSound(core));
  log(`play to sound: ${latencies.map((v) => v.toFixed(1)).join(', ')} ms`);
  const run = await longRun(core, seconds);
  log(`long run: ${JSON.stringify(run)}`);
  return { backend: core.name, readyMs, playToSoundMs: +median(latencies).toFixed(1), ...run };
}

async function main() {
  let core: SpikeCore;
  if (inTauri()) {
    core = new TauriCore();
  } else {
    const web = new WebCore();
    await web.start();
    core = web;
  }
  $('backend').textContent = core.name;
  const loaded = await core.loadTestFile();
  if (loaded !== 0) log(`load failed: ${loaded}`);
  // ms since navigation start (browser) or since the window's page began (Tauri)
  const readyMs = Math.round(performance.now());
  if (inTauri()) await invoke('ready');
  log(`ready after ${readyMs} ms (page)`);

  $('play').onclick = () => core.play();
  $('pause').onclick = () => core.pause();
  $('slow').onclick = () => core.setRate(0.5);
  $('normal').onclick = () => core.setRate(1);
  $('loop').onclick = () => core.setLoop(5, 15);
  $('bench').onclick = async () => log(JSON.stringify(await measure(core, 60, readyMs)));
  setInterval(async () => {
    const [p, n] = await core.position();
    $('pos').textContent = `${p.toFixed(2)} s, passes ${n}`;
  }, 250);

  const seconds = inTauri()
    ? await invoke<number>('bench_seconds')
    : Number(new URLSearchParams(location.search).get('bench') ?? 0);
  if (seconds > 0) {
    const result = await measure(core, seconds, readyMs);
    if (inTauri()) await invoke('bench_done', { json: JSON.stringify(result) });
    else {
      console.log('BENCH result ' + JSON.stringify(result));
      document.title = 'done';
    }
  }
}

main().catch((e) => log(`error: ${e}`));
