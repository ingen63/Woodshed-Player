// #171/AK3: the contract of the audio core (packages/test-kit/contract/audio-core.json) against the WASM core of
// audio-web; packages/tauri-audio/tests/contract.rs runs the same cases against the native core. «run» renders the
// seconds in blocks of 128 frames, as the AudioWorklet does.
// Usage: node packages/audio-web/wasm/contract_test.mjs <wp_core_web.wasm> <contract json> <packages/audio-core/tests/audio>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
// #193: the sequencer steps go the way of WebAudioCore: the loader decodes the sample, the worklet gets its PCM
// (seqLoadInterleaved) and the packed events (seqSchedulePacked).
import { createCore, createDecoder, loadFile, packSeqEvents, WP_OK } from './wp_core_web.mjs';

const [wasmPath, contractPath, audioDir] = process.argv.slice(2);
const wasm = new WebAssembly.Module(readFileSync(wasmPath));
const SR = 48000;
const { cases } = JSON.parse(readFileSync(contractPath, 'utf8'));
const decoder = await createDecoder(wasm);
const errors = [];

function observe(core, what) {
  switch (what) {
    case 'position': return core.position;
    case 'duration': return core.duration;
    case 'playing': return core.playing;
    case 'loopPasses': return core.loopPasses;
    case 'metroBpm': return core.metroBpm;
    case 'metroRunning': return core.metroRunning;
    case 'seqRunning': return core.seqRunning;
    case 'seqBpm': return core.seqBpm;
    case 'seqLoopPasses': return core.seqLoopPasses;
    case 'seqPositionBeats': return core.seqPositionBeats;
    default: throw new Error(`unknown observation ${what}`);
  }
}

function run(core, seconds) {
  const L = new Float32Array(128), R = new Float32Array(128);
  for (let left = Math.round(seconds * SR); left > 0; left -= 128) {
    const n = Math.min(128, left);
    core.render(L.subarray(0, n), R.subarray(0, n));
  }
}

function failures(name, core, expect, kept) {
  const out = [];
  for (const [what, want] of Object.entries(expect)) {
    if (what === 'unchanged') {
      const now = observe(core, want), then = kept[want];
      if (Math.abs(now - then) > 0.005) out.push(`${name}: ${want} changed from ${then} to ${now}`);
      continue;
    }
    const got = observe(core, what);
    const ok = Array.isArray(want) ? Math.abs(Number(got) - want[0]) <= want[1] : got === want;
    if (!ok) out.push(`${name}: ${what} is ${got}, expected ${JSON.stringify(want)}`);
  }
  return out;
}

// The core applies commands with the next audio block, as natively on its audio thread: a standing player gets up
// to 4 blocks (128 frames each) to show them; a playing one is checked at once (as contract.rs).
function check(name, core, expect, kept) {
  const standing = expect.playing === false || expect.seqRunning === false || (!core.playing && !core.seqRunning);
  for (let block = 0; ; block++) {
    const now = failures(name, core, expect, kept);
    if (!now.length) return;
    if (!standing || block === 4) {
      errors.push(...now);
      return;
    }
    run(core, 128 / SR);
  }
}

function metro(core, m) {
  if (m.meter !== undefined) core.metroSetMeter(m.meter);
  if (m.ramp) core.metroSetRamp(true, ...m.ramp);
  if (m.bpm !== undefined) core.metroSetBpm(m.bpm);
  if (m.start) core.metroStart();
  if (m.stop) core.metroStop();
}

// #193: one sequencer step; `samples` maps the names of the case to sample ids.
function seq(name, core, step, samples) {
  const id = (sample) => samples[sample] ?? 9999;
  let code;
  if (step.seqSample !== undefined) {
    const d = decoder.decode(readFileSync(join(audioDir, step.seqSample)), SR);
    const r = d.code === WP_OK ? core.seqLoadInterleaved(d.pcm, 2, SR) : d.code;
    if (r <= 0) throw new Error(`${name}: sample ${step.seqSample}: ${r}`);
    samples[step.as] = r;
    return;
  }
  if (step.seqSchedule) {
    const [from, events] = step.seqSchedule;
    code = core.seqSchedulePacked(from, packSeqEvents(events.map((e) => ({ ...e, sample: id(e.sample) }))));
  } else if (step.seqClearFrom !== undefined) code = core.seqClearFrom(step.seqClearFrom);
  else if (step.seqStart !== undefined) code = core.seqStart(step.seqStart);
  else if (step.seqFree !== undefined) code = core.seqFree(id(step.seqFree));
  else if (step.seqEnvelope) code = core.seqTrackEnvelope(...step.seqEnvelope);
  else if (step.seqStop) return core.seqStop();
  else if (step.seqBpm !== undefined) return core.seqSetBpm(step.seqBpm);
  else if (step.seqLoop) return core.seqSetLoop(...step.seqLoop);
  else if (step.seqRamp) return core.seqSetRamp(true, ...step.seqRamp);
  else throw new Error(`${name}: unknown step ${JSON.stringify(step)}`);
  const want = step.code ?? WP_OK;
  if (code !== want) errors.push(`${name}: ${JSON.stringify(step)} gave ${code}, expected ${want}`);
}

function trim(name, step) {
  const [file, start, end] = step.trim;
  let bytes = new Uint8Array(readFileSync(join(audioDir, file)));
  if (step.bytes !== undefined) bytes = bytes.slice(0, step.bytes);
  const e = step.expect;
  const r = decoder.trim(bytes, start, end);
  if (r.code !== e.code) {
    errors.push(`${name}: trim ${JSON.stringify(step.trim)} code ${r.code}, expected ${e.code}`);
    return;
  }
  if (r.code !== WP_OK) return;
  if (Math.abs(r.start - e.start) > e.tolerance || Math.abs(r.end - e.end) > e.tolerance)
    errors.push(`${name}: trim ${JSON.stringify(step.trim)} kept ${r.start} … ${r.end}, expected ${e.start} … ${e.end}`);
  if (!r.bytes.length) errors.push(`${name}: trim ${JSON.stringify(step.trim)} has no bytes`);
}

for (const c of cases) {
  // A new core per case, as the native runner; volume 0.
  const core = await createCore(wasm, SR);
  core.setVolume(0);
  core.metroSetVolume(0);
  const kept = {};
  const samples = {};
  for (const step of c.steps) {
    if (step.load !== undefined) {
      const r = await loadFile(core, readFileSync(join(audioDir, step.load)));
      if (r !== WP_OK) throw new Error(`${c.name}: load ${step.load}: ${r}`);
    } else if (step.seek !== undefined) core.seek(step.seek);
    else if (step.play) core.play();
    else if (step.pause) core.pause();
    else if (step.rate !== undefined) core.setRate(step.rate);
    else if (step.loop) core.setLoop(...step.loop);
    else if (step.run !== undefined) run(core, step.run);
    else if (step.metro) metro(core, step.metro);
    else if (step.remember) kept[step.remember] = observe(core, step.remember);
    else if (step.trim) trim(c.name, step);
    else if (step.expect) check(c.name, core, step.expect, kept);
    else if (Object.keys(step).some((k) => k.startsWith('seq'))) seq(c.name, core, step, samples);
    else throw new Error(`${c.name}: unknown step ${JSON.stringify(step)}`);
  }
}

if (cases.length < 8) errors.push(`only ${cases.length} cases`);
for (const e of errors) console.log(`  FAILED: ${e}`);
console.log(`contract: ${cases.length} cases, ${errors.length} failures`);
process.exit(errors.length ? 1 : 0);
