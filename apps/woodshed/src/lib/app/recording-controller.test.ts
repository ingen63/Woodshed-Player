// #4, #113, #118, #140, #157, #162 (#176): the recording shared by the record button and the command line
// (RecordingController) with a fake recorder and a library in memory, as app/test/recording_controller_test.dart, the
// logic of recording_test.dart, recording_source_test.dart and recording_desktop_test.dart.
import { WpRecCode } from '@woodshed/audio-web';
import { translator } from '@woodshed/i18n';
import { DeviceSettings } from '@woodshed/storage';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PracticeRecording } from './practice-recording.ts';
import {
  freePath,
  recExtension,
  recGateOf,
  type RecorderError,
  RecordingController,
  type RecordingOutcome,
  recordingTitle,
  recSources,
} from './recording-controller.ts';
import { de, en, FakeRecorder, recordedFiles, recordingTest, type RecordingTest } from './testing/recording-fakes.ts';
import { settle, sources } from './testing/test-app.ts';

const stamp = new Date(2026, 10, 19, 14, 5, 9);

let t: RecordingTest;

/** Stops the recording, finishing the load of the new title on the way. */
async function stop(r: RecordingController = t.recording): Promise<void> {
  let stopped = false;
  void r.stop().then(() => (stopped = true));
  await t.until(() => stopped, 'stopped');
}

/** #157: waits until the recording ended by itself is saved, finishing loads on the way. */
async function ended(): Promise<RecordingOutcome> {
  let outcome: RecordingOutcome | null = null;
  void (t.recording.done as Promise<RecordingOutcome>).then((o) => (outcome = o));
  await t.until(() => outcome !== null, 'ended and saved');
  return outcome as unknown as RecordingOutcome;
}

const error = (code: number, osStatus = 0): RecorderError => ({ code, osStatus, message: 'log text' });

beforeEach(async () => {
  t = await recordingTest();
});

describe('RecordingController', () => {
  it('#140/AK5 a new controller is idle, without hints', () => {
    const r = t.recording;
    expect(r.phase).toBe('idle');
    expect(r.busy).toBe(false);
    expect(r.silent).toBe(false);
    expect(r.microphoneDenied).toBe(false);
    expect(r.error).toBeNull();
    expect(r.interruption).toBeNull();
    expect(r.done).toBeNull();
    expect(r.seconds).toBe(0);
    expect(r.level).toBe(0);
    expect(r.recordingSource).toBeNull();
    expect(r.owner).toBeNull();
    expect(r.startedAt).toBeNull();
    expect(r.reserved).toBe(false);
  });

  it('#140/AK6 choosing a source tells the button', () => {
    let told = 0;
    t.recording.addListener(() => told++);
    t.recording.choose('microphone');
    expect(told).toBe(1);
    expect(t.recording.source).toBe('microphone');
  });

  it('#140/AK17 a second start while the first one is still starting is refused', async () => {
    const first = t.recording.start(de);
    const second = t.recording.start(de, { arming: {} });
    expect(t.recording.busy).toBe(true);
    expect(await second).toEqual({ kind: 'busy' });
    expect(await first).toBeNull();
    expect(t.rec.arming).toBeNull(); // the first, not armed
    await stop();
  });

  it('#140/AK15 the silence hint comes after more than 3 s of only silence, and goes with the stop', async () => {
    let told = 0;
    expect(await t.recording.start(de)).toBeNull();
    expect(t.recording.silent).toBe(false);
    t.recording.addListener(() => told++);
    t.rec.seconds = 3;
    t.rec.onlySilence = true;
    t.tick();
    expect(told).toBe(1);
    expect(t.recording.seconds).toBe(3);
    expect(t.recording.silent).toBe(false);
    t.rec.seconds = 3.01;
    t.tick();
    expect(t.recording.silent).toBe(true);
    t.rec.onlySilence = false;
    t.rec.seconds = 4;
    t.tick();
    expect(t.recording.silent).toBe(false);
    t.rec.onlySilence = true;
    t.tick();
    expect(t.recording.silent).toBe(true);
    await stop();
    expect(t.recording.silent).toBe(false);
    expect(t.recording.seconds).toBe(4);
  });

  it('#4/AK1 the level and the length of the recorder each tick; the ticker every 33 ms', async () => {
    expect(await t.recording.start(de)).toBeNull();
    expect(t.timers.map((x) => x.interval)).toEqual([33]);
    t.rec.seconds = 75;
    t.rec.level = 0.6;
    t.tick();
    expect(t.recording.seconds).toBe(75);
    expect(t.recording.level).toBe(0.6);
    expect(t.recording.phase).toBe('recording');
    await stop();
    expect(t.timers[0]?.active).toBe(false);
  });

  it('#140/AK9 armed, the length is what the core keeps; stopping saves it', async () => {
    expect(await t.recording.start(de, { title: 'T', arming: {} })).toBeNull();
    expect(t.recording.phase).toBe('armed');
    t.rec.seconds = 20;
    t.rec.keptSeconds = 6;
    t.rec.gate = 'recording';
    t.tick();
    expect(t.recording.phase).toBe('recording');
    expect(t.recording.seconds).toBe(6);
    // armed again (the command line between two phases)
    t.rec.gate = 'armed';
    t.tick();
    expect(t.recording.phase).toBe('armed');
    t.rec.gate = 'recording';
    t.tick();
    await stop();
    const outcome = await t.recording.done;
    expect(outcome?.kind).toBe('saved');
    expect(outcome?.kind === 'saved' ? outcome.track?.title : null).toBe('T');
  });

  it('#140/AK9 armed, the core ends the file after the silence: stopped and saved', async () => {
    expect(await t.recording.start(de, { arming: {} })).toBeNull();
    t.rec.gate = 'recording';
    t.tick();
    t.rec.keptSeconds = 5;
    t.rec.gate = 'done';
    t.tick();
    expect(t.recording.phase).toBe('idle');
    expect(t.rec.recording).toBe(false);
    const outcome = await ended();
    expect(outcome).toMatchObject({ kind: 'saved', seconds: 30 });
    expect(t.app.library.tracks).toHaveLength(1);
  });

  it('#140 an unknown gate changes nothing', async () => {
    expect(await t.recording.start(de, { arming: {} })).toBeNull();
    t.rec.gate = 'off';
    t.rec.keptSeconds = 2;
    t.tick();
    expect(t.recording.phase).toBe('armed');
    expect(t.recording.seconds).toBe(2);
    await stop();
  });

  it('#140/AK14 stopped while armed: nothing kept, the empty file removed, no title', async () => {
    expect(await t.recording.start(de, { title: 'Take', arming: {} })).toBeNull();
    const path = t.rec.path as string;
    let told = 0;
    t.recording.addListener(() => told++);
    await t.recording.stop();
    expect(told).toBe(1);
    expect(t.rec.recording).toBe(false);
    expect(t.rec.deleted).toEqual([path]);
    expect(sources.has(path)).toBe(false);
    expect(t.app.library.tracks).toEqual([]);
    expect(await t.recording.done).toEqual({ kind: 'cancelled' });
    expect(t.recording.startedAt).toBeNull();
  });

  it('#140/AK14 stopping twice saves once', async () => {
    expect(await t.recording.start(de, { title: 'Once' })).toBeNull();
    let stopped = 0;
    const a = t.recording.stop();
    const b = t.recording.stop();
    expect(b).toBe(a);
    void a.then(() => stopped++);
    void b.then(() => stopped++);
    await t.until(() => stopped === 2, 'stopped');
    expect(t.app.library.tracks).toHaveLength(1);
    // stopped already: the same promise again
    expect(t.recording.stop()).toBe(a);
  });

  it('stopping without a recording does nothing', async () => {
    await t.recording.stop();
    expect(t.recording.done).toBeNull();
    expect(t.rec.recording).toBe(false);
  });

  it('#140 disposing stops a running recording and ends the controller', async () => {
    const cancel = vi.fn();
    const own = new RecordingController({
      app: t.app.controller,
      recorder: t.rec,
      timerFactory: () => ({ cancel }),
    });
    expect(await own.start(de)).toBeNull();
    expect(t.rec.recording).toBe(true);
    own.dispose();
    expect(cancel).toHaveBeenCalled();
    expect(t.rec.recording).toBe(false);
    expect(() => own.addListener(() => undefined)).toThrow();
  });

  it('disposing an idle controller stops nothing', () => {
    const stopSpy = vi.spyOn(t.rec, 'stop');
    t.recording.dispose();
    expect(stopSpy).not.toHaveBeenCalled();
  });

  it('#157/AK7 #157/AK8 the recorder ends the recording by itself: saved, with the reason, until the next start', async () => {
    expect(await t.recording.start(de)).toBeNull();
    t.rec.seconds = 2;
    t.rec.interruption = 'storageFull';
    const outcome = await ended();
    expect(outcome.kind).toBe('saved');
    expect(outcome.kind === 'saved' ? outcome.track : null).not.toBeNull();
    expect(t.rec.recording).toBe(false);
    expect(t.recording.phase).toBe('idle');
    expect(t.recording.interruption).toBe('storageFull');
    expect(await t.recording.start(de)).toBeNull();
    expect(t.recording.interruption).toBeNull();
    t.rec.interruption = 'background';
    await ended();
    expect(t.recording.interruption).toBe('background');
    t.recording.choose('microphone');
    expect(t.recording.interruption).toBeNull();
  });

  it('#157 a recording whose file is gone is saved without a track, with its length', async () => {
    expect(await t.recording.start(de)).toBeNull();
    t.rec.seconds = 7;
    sources.delete(t.rec.path as string);
    await t.recording.stop();
    expect(await t.recording.done).toEqual({ kind: 'saved', track: null, seconds: 7 });
    // the library was not asked for it, so there is no message of a failed import
    expect(t.app.controller.message).toBeNull();
  });

  it('#4/AK3 a refused start shows the error of the core instead of recording; logged once', async () => {
    const log = vi.fn();
    const r = new RecordingController({ app: t.app.controller, recorder: t.rec, log });
    const e = error(WpRecCode.tap, -1);
    t.rec.failWith = e;
    let told = 0;
    r.addListener(() => told++);
    expect(await r.start(de)).toEqual({ kind: 'failed', error: e });
    expect(log).toHaveBeenCalledWith('WpRecordingException(-3): log text');
    expect(told).toBe(1);
    expect(r.error).toBe(e);
    expect(r.busy).toBe(false);
    expect(r.phase).toBe('idle');
    expect(r.microphoneDenied).toBe(false);
    // choosing the source clears it; the next start too
    r.choose('system');
    expect(r.error).toBeNull();
    await r.start(de);
    t.rec.failWith = null;
    expect(await r.start(de)).toBeNull();
    expect(r.error).toBeNull();
    r.dispose();
  });

  it('#4/AK3 without a log the refused start goes to the console', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const r = new RecordingController({ app: t.app.controller, recorder: t.rec });
    t.rec.failWith = error(WpRecCode.noOutput);
    await r.start(de);
    expect(warn).toHaveBeenCalledWith('WpRecordingException(-5): log text');
    warn.mockRestore();
  });

  it('no folder for recordings: nothing starts', async () => {
    t.app.files.recordings = null;
    expect(await t.recording.start(de)).toEqual({ kind: 'noFolder' });
    expect(t.recording.busy).toBe(false);
    expect(t.rec.starts).toBe(0);
  });

  it('#4/AK4 #118/AK1 after stopping the system audio is a new FLAC title named after date and time, played', async () => {
    expect(await t.recording.start(de)).toBeNull();
    expect(t.rec.source).toBe('system');
    expect(t.recording.recordingSource).toBe('system');
    expect(t.rec.path).toBe('rec/Aufnahme 2026-11-19 14.05.09.flac');
    expect(t.recording.startedAt).toEqual(stamp);
    await stop();
    const track = t.app.library.tracks[0];
    expect(track?.title).toBe('Aufnahme 19.11.2026 14:05:09');
    expect(track?.fileName.endsWith('.flac')).toBe(true);
    expect(track?.folderId).toBeNull();
    // #147: a recording of the record button is still loaded and played
    expect(t.app.player.trackId).toBe(track?.id);
    expect(t.app.player.isPlaying).toBe(true);
    // Renamable like any title (#24).
    expect(t.app.library.editMetadata(track?.id as string, { title: 'Etüde' })).toBe(true);
  });

  it('#140 title, artist and year of the command line go to the track', async () => {
    expect(await t.recording.start(en, { title: 'Take', artist: 'Band', year: 2025 })).toBeNull();
    expect(t.rec.path).toBe('rec/Recording 2026-11-19 14.05.09.flac');
    await stop();
    const track = t.app.library.tracks[0];
    expect(track?.title).toBe('Take');
    expect(track?.artist).toBe('Band');
    expect(track?.year).toBe(2025);
  });

  it('#147 with select false the new title is neither loaded nor played', async () => {
    expect(await t.recording.start(de, { select: false })).toBeNull();
    await t.recording.stop();
    expect(t.app.library.tracks).toHaveLength(1);
    expect(t.app.player.hasTrack).toBe(false);
  });

  it('#4/AK4 the title follows the locale', () => {
    expect(recordingTitle(de, stamp)).toBe('Aufnahme 19.11.2026 14:05:09');
    expect(recordingTitle(en, stamp)).toBe('Recording 11/19/2026 2:05:09 PM');
    expect(recordingTitle(de, new Date(2026, 0, 2, 9, 5, 9))).toBe('Aufnahme 2.1.2026 09:05:09');
    expect(recordingTitle(en, new Date(2026, 0, 2, 9, 5, 9))).toBe('Recording 1/2/2026 9:05:09 AM');
    expect(recordingTitle(translator('pseudo'), stamp)).toContain('11/19/2026 2:05:09');
  });

  // ---- #113: microphone ----

  it('#113/AK1 microphone or system audio; the choice stays on this device', async () => {
    expect(t.app.library.recordingSource).toBeNull();
    expect(t.recording.sources).toEqual(['system', 'microphone']);
    expect(t.recording.source).toBe('system');
    t.recording.choose('microphone');
    expect(t.app.library.recordingSource).toBe('microphone');
    expect(t.app.library.device.toJson()['recordingSource']).toBe('microphone');
    expect(await t.recording.start(de)).toBeNull();
    expect(t.rec.source).toBe('microphone');
    expect(t.recording.recordingSource).toBe('microphone');
    await stop();
    t.recording.choose('system');
    expect(await t.recording.start(de)).toBeNull();
    expect(t.rec.source).toBe('system');
    expect(t.rec.path?.endsWith('.flac')).toBe(true); // #118/AK1
    await stop();
  });

  it('#113/AK1 #4/AK3 choosing a source clears the hints, also the silence of a running recording', async () => {
    expect(await t.recording.start(de)).toBeNull();
    t.rec.seconds = 4;
    t.rec.onlySilence = true;
    t.tick();
    expect(t.recording.silent).toBe(true);
    t.recording.choose('system');
    expect(t.recording.silent).toBe(false);
    await stop();
  });

  it('#113/AK1 without the system audio (macOS before 14.2) only the microphone', async () => {
    t.rec.sources = new Set(['microphone']);
    await t.app.library.setRecordingSource('system');
    expect(t.recording.sources).toEqual(['microphone']);
    expect(t.recording.source).toBe('microphone');
    expect(await t.recording.start(de)).toBeNull();
    expect(t.rec.source).toBe('microphone');
    await stop();
  });

  it('#113/AK1 without any source the system audio, as before #113', async () => {
    t.rec.sources = new Set();
    await t.app.library.setRecordingSource('microphone');
    expect(t.recording.sources).toEqual([]);
    expect(t.recording.source).toBe('system');
  });

  it('#113/AK2 a microphone recording asks for the permission, then records with length and level', async () => {
    t.recording.choose('microphone');
    expect(await t.recording.start(de)).toBeNull();
    expect(t.rec.recording).toBe(true);
    expect(t.app.files.microphoneAsked).toBe(1);
    await stop();
  });

  it('#113/AK4 refused microphone permission: the hint, no recording, no file, no title; granted later it records', async () => {
    t.recording.choose('microphone');
    t.app.files.microphoneGranted = false;
    let told = 0;
    t.recording.addListener(() => told++);
    expect(await t.recording.start(de)).toEqual({ kind: 'microphoneDenied' });
    expect(told).toBe(1);
    expect(t.app.files.microphoneAsked).toBe(1);
    expect(t.rec.recording).toBe(false);
    expect(t.rec.path).toBeNull();
    expect(recordedFiles()).toEqual([]);
    expect(t.app.library.tracks).toEqual([]);
    expect(t.recording.microphoneDenied).toBe(true);
    expect(t.recording.busy).toBe(false);
    t.app.files.microphoneGranted = true;
    expect(await t.recording.start(de)).toBeNull();
    expect(t.rec.recording).toBe(true);
    expect(t.recording.microphoneDenied).toBe(false);
    await stop();
  });

  it('#113/AK4 the system audio does not ask for the microphone', async () => {
    t.app.files.microphoneGranted = false;
    expect(await t.recording.start(de, { source: 'system' })).toBeNull();
    expect(t.app.files.microphoneAsked).toBe(0);
    expect(t.rec.recording).toBe(true);
    await stop();
  });

  it('#113/AK1 the recording source is stored in device.json', () => {
    const d = new DeviceSettings({ deviceId: '0123456789abcdef' });
    expect(d.toJson()).not.toHaveProperty('recordingSource');
    const m = d.copyWith({ recordingSource: 'microphone' });
    expect(m.toJson()['recordingSource']).toBe('microphone');
    expect(recSources).toEqual(['system', 'microphone']);
    expect(recExtension).toBe('flac'); // #118/AK1
  });

  it('#140 the gates of the core', () => {
    expect([0, 1, 2, 3, 4, -1].map(recGateOf)).toEqual(['off', 'armed', 'recording', 'done', 'off', 'off']);
  });

  it('#147/AK7 freePath counts up past taken names', async () => {
    const taken = new Set<string>();
    const exists = (p: string) => Promise.resolve(taken.has(p));
    expect(await freePath('rec/Take', 'flac', exists)).toBe('rec/Take.flac');
    taken.add('rec/Take.flac');
    expect(await freePath('rec/Take', 'flac', exists)).toBe('rec/Take 2.flac');
    taken.add('rec/Take 2.flac');
    expect(await freePath('rec/Take', 'flac', exists)).toBe('rec/Take 3.flac');
  });

  it('#147/AK7 two recordings in the same second get files of their own', async () => {
    expect(await t.recording.start(de)).toBeNull();
    await stop();
    expect(await t.recording.start(de)).toBeNull();
    expect(t.rec.path).toBe('rec/Aufnahme 2026-11-19 14.05.09 2.flac');
    await stop();
  });

  it('#147/AK11 reserving twice by the same owner holds, others are refused; listeners hear it', async () => {
    const owner = {};
    let told = 0;
    t.recording.addListener(() => told++);
    expect(t.recording.reserve(owner)).toBe(true);
    expect(told).toBe(1);
    expect(t.recording.reserve(owner)).toBe(true);
    expect(told).toBe(1);
    expect(t.recording.reserve({})).toBe(false);
    t.recording.release({}); // not the owner: nothing
    expect(t.recording.reserved).toBe(true);
    expect(told).toBe(1);
    expect(await t.recording.start(de)).toEqual({ kind: 'busy' });
    expect(await t.recording.start(de, { owner })).toBeNull();
    expect(t.recording.owner).toBe(owner);
    t.recording.release(owner);
    expect(t.recording.reserved).toBe(false);
    expect(told).toBe(3);
    await stop();
  });

  it('#147/AK11 a running recording cannot be reserved', async () => {
    expect(await t.recording.start(de)).toBeNull();
    expect(t.recording.reserve({})).toBe(false);
    expect(t.recording.reserved).toBe(false);
    await stop();
  });

  it('#147/AK8 the naming gives title and folders when the sound comes, its start the kept seconds before', async () => {
    let clock = new Date(2026, 10, 25, 12, 0, 10);
    t = await recordingTest({ now: () => clock });
    const naming = vi.fn((s: Date) => ({ title: `T${String(s.getSeconds())}`, folders: ['A', 'B'] }));
    expect(await t.recording.start(de, { arming: {}, naming, select: false })).toBeNull();
    t.tick();
    expect(naming).not.toHaveBeenCalled();
    clock = new Date(2026, 10, 25, 12, 0, 20);
    t.rec.keptSeconds = 1.5;
    t.rec.gate = 'recording';
    t.tick();
    expect(t.recording.startedAt).toEqual(new Date(2026, 10, 25, 12, 0, 18, 500));
    t.tick();
    expect(naming).toHaveBeenCalledTimes(1);
    await t.recording.stop();
    const track = t.app.library.tracks[0];
    expect(track?.title).toBe('T18');
    const folder = t.app.library.folders.find((f) => f.id === track?.folderId);
    expect(folder?.name).toBe('B');
  });

  it('#147/AK8 stopped before the ticker saw the sound, the take is still named by its start', async () => {
    t = await recordingTest({ now: () => new Date(2026, 10, 25, 12, 0, 10) });
    const naming = (s: Date) => ({ title: `${String(s.getMinutes())}:${String(s.getSeconds())}`, folders: [] });
    expect(await t.recording.start(de, { arming: {}, naming, select: false })).toBeNull();
    t.rec.keptSeconds = 4;
    t.rec.gate = 'recording';
    await t.recording.stop();
    expect(t.app.library.tracks[0]?.title).toBe('0:6');
    expect(t.recording.startedAt).toEqual(new Date(2026, 10, 25, 12, 0, 6));
  });

  it('#140 the settings of an armed start go to the recorder; missing ones are the defaults of the core', async () => {
    const startArmed = vi.spyOn(t.rec, 'startArmed');
    expect(await t.recording.start(de, { arming: {} })).toBeNull();
    expect(startArmed).toHaveBeenLastCalledWith(t.rec.path, 'system', {
      thresholdDb: -50,
      silenceSeconds: 5,
      tailSeconds: null,
    });
    await t.recording.stop();
    expect(await t.recording.start(de, { arming: { thresholdDb: -20, silenceSeconds: 2, tailSeconds: 1 } })).toBeNull();
    expect(startArmed).toHaveBeenLastCalledWith(t.rec.path, 'system', {
      thresholdDb: -20,
      silenceSeconds: 2,
      tailSeconds: 1,
    });
    await t.recording.stop();
  });

  it('#147 the next recording can start while the last one is added to the library', async () => {
    expect(await t.recording.start(de, { title: 'One' })).toBeNull();
    const first = t.recording.done as Promise<RecordingOutcome>;
    const stopping = t.recording.stop();
    expect(t.recording.busy).toBe(false);
    expect(await t.recording.start(de, { title: 'Two' })).toBeNull();
    let stopped = false;
    void stopping.then(() => (stopped = true));
    await t.until(() => stopped, 'first saved');
    expect((await first).kind).toBe('saved');
    expect(t.recording.phase).toBe('recording');
    await stop();
    expect(t.app.library.tracks.map((x) => x.title).sort()).toEqual(['One', 'Two']);
  });
});

/** Like the core when the device refuses access after the file was created: the file is there, then the start
 *  fails. */
class RefusingRecorder extends FakeRecorder {
  refused = 0;
  override start(path: string): Promise<RecorderError | null> {
    sources.set(path, new Uint8Array());
    this.refused++;
    return Promise.resolve(error(WpRecCode.accessDenied));
  }
}

describe('#162/AK3 the system refuses the microphone', () => {
  it('the record button: nothing starts, the hint of the setting, the file is gone', async () => {
    const rec = new RefusingRecorder();
    t = await recordingTest({ rec });
    let told = 0;
    t.recording.addListener(() => told++);
    expect(await t.recording.start(de, { source: 'microphone' })).toEqual({ kind: 'microphoneDenied' });
    expect(rec.refused).toBe(1);
    expect(t.recording.microphoneDenied).toBe(true);
    expect(told).toBe(1);
    expect(t.recording.error).toBeNull();
    expect(t.recording.busy).toBe(false);
    expect(t.recording.phase).toBe('idle');
    expect(recordedFiles()).toEqual([]);
    expect(t.app.library.tracks).toEqual([]);
    t.recording.choose('microphone');
    expect(t.recording.microphoneDenied).toBe(false);
  });

  it('«Armed»: off again with its own hint', async () => {
    const rec = new RefusingRecorder();
    t = await recordingTest({ rec });
    const practice = new PracticeRecording({ app: t.app.controller, recording: t.recording });
    expect(await practice.turnOn(de)).toBe('microphoneDenied');
    expect(practice.on).toBe(false);
    // #147/AK12: «Armed» gives the hint, the record button stays without one
    expect(t.recording.microphoneDenied).toBe(false);
    expect(t.recording.reserved).toBe(false);
    expect(recordedFiles()).toEqual([]);
    practice.dispose();
  });

  it('other errors of the core stay errors; a failed start without a file deletes nothing', async () => {
    t.rec.failWith = error(WpRecCode.noInput);
    const outcome = await t.recording.start(de, { source: 'microphone' });
    expect(outcome).toEqual({ kind: 'failed', error: t.rec.failWith });
    expect(t.recording.microphoneDenied).toBe(false);
    expect(t.recording.error?.code).toBe(WpRecCode.noInput);
    expect(t.rec.deleted).toEqual([]);
  });
});

describe('ticks only while recording', () => {
  it('no ticker before the first start, a new one per start', async () => {
    expect(t.timers).toEqual([]);
    expect(await t.recording.start(de)).toBeNull();
    await stop();
    expect(await t.recording.start(de)).toBeNull();
    expect(t.timers.map((x) => x.active)).toEqual([false, true]);
    await stop();
    await settle();
  });
});
