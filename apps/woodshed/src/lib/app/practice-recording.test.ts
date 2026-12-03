// #147, #156, #157 (#176): the armed practice recording (PracticeRecording) with a fake recorder and a library in
// memory, as app/test/practice_recording_test.dart: start with lead-in, end after a pause with a 1 s tail, end with the
// space bar, several takes in a row, names and folders, the settings per device, and the lock of the record button.
// The detection of sound and silence itself is tested in the core (packages/audio-core/tests/sound_gate_tests.cpp).
import { DeviceSettings, type Track } from '@woodshed/storage';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  clockStamp,
  dateStamp,
  PracticeRecording,
  practiceTakeNaming,
  recordingsFolder,
} from './practice-recording.ts';
import type { RecordingOutcome } from './recording-controller.ts';
import { de, recordedFiles, recordingTest, type RecordingTest } from './testing/recording-fakes.ts';
import { settle, sources, src } from './testing/test-app.ts';

let clock = new Date(2026, 10, 25, 9, 30, 15);
let t: RecordingTest;
let practice: PracticeRecording;

beforeEach(async () => {
  clock = new Date(2026, 10, 25, 9, 30, 15);
  t = await recordingTest({ now: () => clock });
  practice = new PracticeRecording({ app: t.app.controller, recording: t.recording });
  // #147 tests the switch staying on after a take; #156 turns that off by default (group 'off after a take').
  await t.app.library.setArmKeepsOn(true);
  return () => {
    practice.dispose();
    t.recording.dispose();
  };
});

/** Waits until the core is armed for the next take (a new start of the fake recorder). */
const armed = (starts: number) =>
  t.until(
    () => t.rec.starts === starts && t.rec.gate === 'armed' && t.recording.phase === 'armed',
    `armed for take ${String(starts)}`,
  );

/** The sound came: the core writes from `kept` seconds before now. */
async function sound(kept = 1): Promise<void> {
  t.rec.keptSeconds = kept;
  t.rec.gate = 'recording';
  await t.until(() => practice.takeRunning, 'take running');
}

/** The core reports the pause: the take ends with `kept` seconds in the file. */
async function pause(tracks: number, kept = 3): Promise<void> {
  t.rec.keptSeconds = kept;
  t.rec.gate = 'done';
  await t.until(() => t.app.library.tracks.length === tracks, `take ${String(tracks)} saved`);
}

/** Stops a recording of the record button, finishing the load of its new title on the way. */
async function stopButton(): Promise<void> {
  let stopped = false;
  void t.recording.stop().then(() => (stopped = true));
  await t.until(() => stopped, 'stopped');
}

const folderName = (track: Track | undefined) => t.app.library.folders.find((f) => f.id === track?.folderId)?.name;

describe('switch', () => {
  it('#147/AK1 on, it arms the microphone, whatever source the record button has', async () => {
    t.recording.choose('system');
    expect(await practice.turnOn(de)).toBeNull();
    expect(practice.on).toBe(true);
    await armed(1);
    expect(t.rec.source).toBe('microphone');
    expect(t.recording.source).toBe('system'); // the button keeps its choice
    expect(practice.takeRunning).toBe(false);
    expect(practice.seconds).toBe(0);
    await practice.turnOff();
  });

  it('#147/AK9 default threshold -30 dBFS, pause 5 s, and the tail of 1 s', async () => {
    expect(practice.thresholdDb).toBe(-30);
    expect(practice.silenceSeconds).toBe(5);
    await practice.turnOn(de);
    await armed(1);
    expect(t.rec.arming).toEqual({ thresholdDb: -30, silenceSeconds: 5 });
    expect(t.rec.tailSeconds).toBe(1);
    await practice.turnOff();
  });

  it('#147/AK10 level and duration only of its own take', async () => {
    expect(practice.level).toBe(0);
    await practice.turnOn(de);
    await armed(1);
    t.rec.level = 0.5;
    await t.until(() => practice.level === 0.5, 'level');
    expect(practice.seconds).toBe(0);
    t.rec.seconds = 12;
    await sound(4);
    await t.until(() => practice.seconds === 4, 'duration');
    await practice.turnOff();
    expect(practice.level).toBe(0);
    expect(practice.seconds).toBe(0);
  });

  it('#147/AK10 the level of a recording of the record button is not its own', async () => {
    expect(await t.recording.start(de)).toBeNull();
    t.rec.level = 0.7;
    t.rec.seconds = 3;
    t.tick();
    expect(t.recording.level).toBe(0.7);
    expect(practice.level).toBe(0);
    expect(practice.seconds).toBe(0);
    expect(practice.takeRunning).toBe(false);
    await stopButton();
  });

  it('#147 turning on twice arms once', async () => {
    await practice.turnOn(de);
    let told = 0;
    practice.addListener(() => told++);
    expect(await practice.turnOn(de)).toBeNull();
    expect(told).toBe(0);
    await armed(1);
    expect(t.rec.starts).toBe(1);
    await practice.turnOff();
    await practice.turnOff(); // off twice does nothing more
    expect(practice.on).toBe(false);
  });
});

describe('takes', () => {
  it('#147/AK2 a take starts when the sound comes, its start 1 s before', async () => {
    await practice.turnOn(de);
    await armed(1);
    clock = new Date(2026, 10, 25, 9, 31, 0);
    await sound(1);
    expect(t.recording.startedAt).toEqual(new Date(2026, 10, 25, 9, 30, 59));
    await pause(1);
    expect(t.app.library.tracks[0]?.title).toBe('09:30:59');
    await practice.turnOff();
  });

  it('#147/AK3 the pause ends the take; it is saved, not loaded, and the next one is armed', async () => {
    await practice.turnOn(de);
    await armed(1);
    await sound();
    expect(t.rec.recording).toBe(true);
    await pause(1, 7);
    expect(t.rec.tailSeconds).toBe(1);
    expect(t.app.player.hasTrack).toBe(false); // not loaded, not played
    await armed(2);
    expect(practice.on).toBe(true);
    await practice.turnOff();
  });

  it('#147/AK4 the space bar ends a running take at once; armed it does nothing', async () => {
    await practice.turnOn(de);
    await armed(1);
    await practice.endTake(); // still waiting for sound
    expect(t.rec.recording).toBe(true);
    expect(t.app.library.tracks).toEqual([]);
    await sound();
    t.rec.keptSeconds = 2.5;
    await practice.endTake();
    expect(t.app.library.tracks).toHaveLength(1);
    expect(practice.on).toBe(true);
    await armed(2);
    await practice.turnOff();
  });

  it('#147/AK5 three phases of playing with pauses between them give three takes', async () => {
    await practice.turnOn(de);
    for (let i = 1; i <= 3; i++) {
      await armed(i);
      clock = new Date(2026, 10, 25, 10, i, 0);
      await sound();
      await pause(i);
    }
    await armed(4);
    expect(practice.on).toBe(true);
    expect(t.app.library.tracks.map((x) => x.title)).toEqual(['10:00:59', '10:01:59', '10:02:59']);
    // all in the same folder of the day
    expect(new Set(t.app.library.tracks.map((x) => x.folderId)).size).toBe(1);
    await practice.turnOff();
    expect(t.app.library.tracks).toHaveLength(3);
  });

  it('#147/AK6 off while recording stops and saves the take; armed, off leaves nothing', async () => {
    await practice.turnOn(de);
    await armed(1);
    const empty = t.rec.path as string;
    await practice.turnOff();
    expect(t.rec.recording).toBe(false);
    expect(sources.has(empty)).toBe(false);
    expect(t.app.library.tracks).toEqual([]);
    await practice.turnOn(de);
    await armed(2);
    await sound();
    await practice.turnOff();
    expect(t.app.library.tracks).toHaveLength(1);
    expect(t.rec.recording).toBe(false);
    expect(t.recording.phase).toBe('idle');
  });

  it('#147/AK6 the switch stays on when the area changes to Player', async () => {
    t.app.controller.setArea('practice');
    await practice.turnOn(de);
    await armed(1);
    t.app.controller.setArea('player');
    expect(practice.on).toBe(true);
    expect(t.rec.recording).toBe(true);
    await practice.turnOff();
  });

  it('#147/AK7 takes go to Recordings › date, the folders are created once and used again', async () => {
    const existing = t.app.library.createFolder(recordingsFolder);
    await practice.turnOn(de);
    await armed(1);
    await sound();
    await pause(1);
    const first = t.app.library.tracks[0];
    expect(folderName(first)).toBe('2026-11-25');
    const day = t.app.library.folders.find((f) => f.id === first?.folderId);
    expect(day?.parentId).toBe(existing.id);
    await armed(2);
    clock = new Date(2026, 10, 26, 8, 0, 1);
    await sound();
    await pause(2);
    const next = t.app.library.tracks.find((x) => x.id !== first?.id);
    expect(folderName(next)).toBe('2026-11-26');
    expect(t.app.library.folders.filter((f) => f.name === recordingsFolder)).toHaveLength(1);
    expect(t.app.library.folders).toHaveLength(3);
    await practice.turnOff();
  });

  it('#147/AK7 the take is a FLAC file of its own, also two in the same second', async () => {
    await practice.turnOn(de);
    await armed(1);
    const first = t.rec.path as string;
    await sound();
    await pause(1);
    await armed(2);
    expect(t.rec.path).not.toBe(first);
    expect(first.endsWith('.flac')).toBe(true);
    expect(t.rec.path?.endsWith(' 2.flac')).toBe(true);
    await practice.turnOff();
  });

  it('#147/AK8 in Practice with a loaded track the take is named «<Title> <HH:MM:SS>»', async () => {
    const r = await t.app.library.importFiles([src('Etude.mp3')]);
    const loaded = t.app.controller.select(r.imported[0] as Track);
    t.app.finishLoads();
    expect(await loaded).toBe(true);
    t.app.controller.setArea('practice');
    await practice.turnOn(de);
    await armed(1);
    clock = new Date(2026, 10, 25, 7, 5, 9);
    await sound();
    await pause(2);
    expect(t.app.library.tracks.map((x) => x.title)).toContain('Etude 07:05:08');
    // In the area Metronome only the time.
    t.app.controller.setArea('metronome');
    await armed(2);
    await sound();
    await pause(3);
    expect(t.app.library.tracks.map((x) => x.title)).toContain('07:05:08');
    await practice.turnOff();
  });

  it('#147/AK8 in Practice without a loaded track only the time', async () => {
    t.app.controller.setArea('practice');
    await practice.turnOn(de);
    await armed(1);
    clock = new Date(2026, 10, 25, 7, 5, 9);
    await sound();
    await pause(1);
    expect(t.app.library.tracks[0]?.title).toBe('07:05:08');
    await practice.turnOff();
  });
});

describe('settings', () => {
  it('#147/AK9 threshold and pause are kept on this device and limited to their range', async () => {
    let told = 0;
    practice.addListener(() => told++);
    practice.setThresholdDb(-45);
    practice.setSilenceSeconds(12);
    expect(told).toBe(2);
    expect(practice.thresholdDb).toBe(-45);
    expect(practice.silenceSeconds).toBe(12);
    expect(t.app.library.armThresholdDb).toBe(-45);
    expect(t.app.library.armSilenceSeconds).toBe(12);
    practice.setThresholdDb(-80);
    practice.setSilenceSeconds(0.5);
    expect(practice.thresholdDb).toBe(-60);
    expect(practice.silenceSeconds).toBe(1);
    practice.setThresholdDb(6);
    practice.setSilenceSeconds(31);
    expect(practice.thresholdDb).toBe(0);
    expect(practice.silenceSeconds).toBe(30);
    expect(t.app.library.armThresholdDb).toBe(0);
    expect(t.app.library.armSilenceSeconds).toBe(30);
  });

  it('#147/AK9 values out of range in device.json are limited as well', async () => {
    await t.app.library.setArmSettings({ thresholdDb: -100, silenceSeconds: 99 });
    expect(practice.thresholdDb).toBe(-60);
    expect(practice.silenceSeconds).toBe(30);
    await t.app.library.setArmSettings({ thresholdDb: 10, silenceSeconds: 0.1 });
    expect(practice.thresholdDb).toBe(0);
    expect(practice.silenceSeconds).toBe(1);
  });

  it('#147/AK9 new settings arm anew while waiting, a running take keeps its own', async () => {
    await practice.turnOn(de);
    await armed(1);
    practice.setThresholdDb(-40);
    await practice.applySettings();
    await armed(2);
    expect(t.rec.arming).toEqual({ thresholdDb: -40, silenceSeconds: 5 });
    expect(t.app.library.tracks).toEqual([]); // the empty arming left nothing
    await sound();
    practice.setSilenceSeconds(9);
    await practice.applySettings();
    expect(practice.takeRunning).toBe(true);
    await pause(1);
    await armed(3);
    expect(t.rec.arming).toEqual({ thresholdDb: -40, silenceSeconds: 9 });
    await practice.turnOff();
  });

  it('#147/AK9 applying settings while off or during a recording of the record button stops nothing', async () => {
    await practice.applySettings();
    expect(await t.recording.start(de, { arming: {} })).toBeNull();
    await practice.applySettings();
    expect(t.rec.recording).toBe(true);
    expect(t.recording.phase).toBe('armed');
    await t.recording.stop();
  });

  it('#147/AK9 unreadable values in device.json fall back', () => {
    const d = new DeviceSettings({ deviceId: '0123456789abcdef', armThresholdDb: -20, armSilenceSeconds: 3 });
    expect(d.toJson()['armThresholdDb']).toBe(-20);
    expect(d.toJson()['armSilenceSeconds']).toBe(3);
    expect(new DeviceSettings({ deviceId: '0123456789abcdef' }).toJson()).not.toHaveProperty('armThresholdDb');
    const copy = d.copyWith({ armThresholdDb: -10 });
    expect(copy.armThresholdDb).toBe(-10);
    expect(copy.armSilenceSeconds).toBe(3);
  });
});

describe('off after a take', () => {
  beforeEach(() => t.app.library.setArmKeepsOn(false));

  it('#156/AK1 by default the switch goes off after a take', async () => {
    const fresh = await recordingTest();
    expect(fresh.app.library.armKeepsOn).toBe(false);
    expect(new DeviceSettings({ deviceId: '0123456789abcdef' }).armKeepsOn).toBe(false);
  });

  it('#156/AK2 the pause ends the take, it is saved and the switch goes off', async () => {
    await practice.turnOn(de);
    await armed(1);
    await sound();
    await pause(1);
    await t.until(() => !practice.on, 'switch off');
    expect(t.recording.phase).toBe('idle');
    expect(t.recording.reserved).toBe(false);
    expect(t.rec.recording).toBe(false);
    // Sound afterwards starts nothing: one take for three phases of playing.
    t.rec.gate = 'recording';
    for (let i = 0; i < 5; i++) {
      t.tick();
      await settle();
    }
    expect(t.rec.starts).toBe(1);
    expect(t.app.library.tracks).toHaveLength(1);
  });

  it('#156/AK2 #140 a take armed again by the core has not ended: the switch stays on', async () => {
    await practice.turnOn(de);
    await armed(1);
    await sound();
    t.rec.gate = 'armed';
    await t.until(() => t.recording.phase === 'armed', 'armed again');
    await settle();
    expect(practice.on).toBe(true);
    expect(t.rec.recording).toBe(true);
    await practice.turnOff();
  });

  it('#156/AK2 the space bar ends the take and the switch goes off', async () => {
    await practice.turnOn(de);
    await armed(1);
    await sound();
    t.rec.keptSeconds = 2.5;
    await practice.endTake();
    expect(t.app.library.tracks).toHaveLength(1);
    await t.until(() => !practice.on, 'switch off');
    expect(t.rec.starts).toBe(1);
  });

  it('#156/AK2 new settings while waiting arm anew, the switch stays on', async () => {
    await practice.turnOn(de);
    await armed(1);
    practice.setThresholdDb(-40);
    await practice.applySettings();
    await armed(2);
    expect(practice.on).toBe(true);
    await practice.turnOff();
  });

  it('#156/AK3 set to stay on, three phases give three takes', async () => {
    let told = 0;
    practice.addListener(() => told++);
    practice.setKeepsOn(true);
    expect(told).toBe(1);
    expect(practice.keepsOn).toBe(true);
    await practice.turnOn(de);
    for (let i = 1; i <= 3; i++) {
      await armed(i);
      await sound();
      await pause(i);
    }
    await armed(4);
    expect(practice.on).toBe(true);
    await practice.turnOff();
  });

  it('#156/AK4 changed during a take, the new choice applies when it ends', async () => {
    await practice.turnOn(de);
    await armed(1);
    await sound();
    practice.setKeepsOn(true);
    await pause(1);
    await armed(2);
    expect(practice.on).toBe(true);
    await sound();
    practice.setKeepsOn(false);
    await pause(2);
    await t.until(() => !practice.on, 'switch off');
    expect(t.rec.starts).toBe(2);
  });

  it('#156/AK1 the choice is kept on this device', () => {
    practice.setKeepsOn(true);
    expect(t.app.library.armKeepsOn).toBe(true);
    expect(t.app.library.device.toJson()['armKeepsOn']).toBe(true);
    practice.setKeepsOn(false);
    expect(t.app.library.device.toJson()).not.toHaveProperty('armKeepsOn');
  });
});

describe('lock', () => {
  it('#147/AK11 while on, the record button cannot start a recording', async () => {
    await practice.turnOn(de);
    await armed(1);
    expect(t.recording.reserved).toBe(true);
    expect(await t.recording.start(de)).toEqual({ kind: 'busy' });
    await practice.turnOff();
    expect(t.recording.reserved).toBe(false);
    expect(await t.recording.start(de)).toBeNull();
    await stopButton();
  });

  it('#147/AK11 with another recording running the switch stays off', async () => {
    expect(await t.recording.start(de)).toBeNull();
    expect(await practice.turnOn(de)).toBe('busy');
    expect(practice.on).toBe(false);
    expect(practice.problem).toBe('busy');
    expect(t.recording.reserved).toBe(false);
    await stopButton();
    expect(await practice.turnOn(de)).toBeNull();
    expect(practice.problem).toBeNull();
    await practice.turnOff();
  });

  it('#147/AK11 reserved by someone else, the start of the switch is busy', async () => {
    const other = new PracticeRecording({ app: t.app.controller, recording: t.recording });
    expect(await other.turnOn(de)).toBeNull();
    await armed(1);
    expect(await practice.turnOn(de)).toBe('busy');
    await other.turnOff();
    other.dispose();
  });

  it('#147/AK12 microphone refused: the switch goes off with the hint, no file', async () => {
    t.app.files.microphoneGranted = false;
    expect(await practice.turnOn(de)).toBe('microphoneDenied');
    expect(practice.on).toBe(false);
    expect(practice.problem).toBe('microphoneDenied');
    expect(t.recording.reserved).toBe(false);
    expect(t.rec.starts).toBe(0);
    expect(recordedFiles()).toEqual([]);
    // the record button keeps no hint of its own
    expect(t.recording.microphoneDenied).toBe(false);
    expect(de.t('armedMicrophoneDenied')).toContain('Systemeinstellungen › Datenschutz & Sicherheit › Mikrofon');
  });

  it('#147 a failing core turns the switch off; the error is named', async () => {
    t.rec.failWith = { code: -11, osStatus: 0, message: 'No input device' };
    expect(await practice.turnOn(de)).toBe('failed');
    expect(practice.on).toBe(false);
    expect(t.recording.error?.code).toBe(-11);
    expect(practice.recordingError).toBe(t.rec.failWith);
  });

  it('#147 no folder for recordings turns the switch off', async () => {
    t.app.files.recordings = null;
    expect(await practice.turnOn(de)).toBe('failed');
    expect(practice.on).toBe(false);
    expect(practice.recordingError).toBeNull();
  });

  it('#147 switched off while the permission is asked, nothing is recorded', async () => {
    const asked = practice.turnOn(de);
    await practice.turnOff();
    expect(await asked).toBeNull();
    expect(t.rec.recording).toBe(false);
    expect(practice.on).toBe(false);
    expect(t.recording.phase).toBe('idle');
    expect(t.app.library.tracks).toEqual([]);
  });
});

describe('listeners', () => {
  it('#147/AK9 #147/AK10 the switch tells its listeners of each change', async () => {
    let told = 0;
    let startsWhenOn: number | null = null;
    practice.addListener(() => {
      told++;
      if (practice.on) startsWhenOn ??= t.rec.starts;
    });
    practice.setThresholdDb(-35);
    expect(told).toBe(1);
    practice.setSilenceSeconds(6);
    expect(told).toBe(2);
    await practice.turnOn(de);
    // on shows before the microphone is armed
    expect(startsWhenOn).toBe(0);
    await armed(1);
    const before = told;
    t.tick();
    expect(told).toBe(before + 1); // each tick of its take
    await practice.turnOff();
    expect(told).toBeGreaterThan(before + 1);
    expect(practice.on).toBe(false);
  });

  it('#147/AK11 a refused start is told', async () => {
    expect(await t.recording.start(de)).toBeNull();
    let told = 0;
    practice.addListener(() => told++);
    expect(await practice.turnOn(de)).toBe('busy');
    expect(told).toBe(1);
    await stopButton();
  });

  it('#147 disposed, it stops listening to the recording', () => {
    practice.dispose();
    expect(t.recording.hasListeners).toBe(false);
  });

  it('#147 disposed, it lets the recording go and hears nothing more', async () => {
    const other = new PracticeRecording({ app: t.app.controller, recording: t.recording });
    await other.turnOn(de);
    await armed(1);
    other.dispose();
    expect(t.recording.reserved).toBe(false);
    expect(() => other.addListener(() => undefined)).toThrow();
    // the recording goes on telling its other listeners without error, nothing is armed anew
    await t.recording.stop();
    await settle();
    expect(t.rec.starts).toBe(1);
  });
});

describe('names', () => {
  it('#147/AK8 «<Title> <HH:MM:SS>», or only the time', () => {
    const at = new Date(2026, 0, 2, 3, 4, 5);
    expect(practiceTakeNaming('Blues in F', at).title).toBe('Blues in F 03:04:05');
    expect(practiceTakeNaming(null, at).title).toBe('03:04:05');
    expect(practiceTakeNaming('  ', at).title).toBe('03:04:05');
    expect(practiceTakeNaming(' Waltz ', at).title).toBe('Waltz 03:04:05');
    expect(practiceTakeNaming(null, new Date(2026, 11, 31, 23, 59, 59)).title).toBe('23:59:59');
  });

  it('#147/AK7 folders Recordings › YYYY-MM-DD', () => {
    expect(practiceTakeNaming(null, new Date(2026, 2, 4, 5)).folders).toEqual(['Recordings', '2026-03-04']);
    const old = new Date(2000, 9, 11);
    old.setFullYear(987);
    expect(dateStamp(old)).toBe('0987-10-11');
    expect(clockStamp(new Date(2026, 0, 1, 13, 7, 9))).toBe('13:07:09');
  });

  it('#147/AK7 folderPath creates what is missing and uses what exists', () => {
    const lib = t.app.library;
    expect(lib.folderPath([])).toBeNull();
    const a = lib.folderPath(['Recordings', '2026-11-25']);
    expect(lib.folders).toHaveLength(2);
    expect(lib.folderPath(['Recordings', '2026-11-25'])).toBe(a);
    expect(lib.folders).toHaveLength(2);
    const b = lib.folderPath(['Recordings', '2026-11-26']);
    expect(b).not.toBe(a);
    expect(lib.folders).toHaveLength(3);
  });
});

describe('#157 ended by the browser', () => {
  it('#157/AK8 storage full during a take: the take is saved, «Armed» goes off with the reason', async () => {
    expect(await practice.turnOn(de)).toBeNull();
    await armed(1);
    await sound();
    t.rec.interruption = 'storageFull';
    await t.until(() => !practice.on && t.app.library.tracks.length === 1, 'off and saved');
    expect(practice.problem).toBe('storageFull');
    expect(t.rec.starts).toBe(1); // no next take
    expect(t.recording.reserved).toBe(false);
    const outcome = (await t.recording.done) as RecordingOutcome;
    expect(outcome.kind).toBe('saved');
  });

  it('#157/AK7 in the background while waiting for sound: off with the reason, nothing saved', async () => {
    expect(await practice.turnOn(de)).toBeNull();
    await armed(1);
    t.rec.interruption = 'background';
    await t.until(() => !practice.on, 'off');
    expect(practice.problem).toBe('background');
    expect(t.app.library.tracks).toEqual([]);
    expect(t.rec.starts).toBe(1);
    // switched on again: the reason goes, the next take is armed
    expect(await practice.turnOn(de)).toBeNull();
    await armed(2);
    expect(practice.problem).toBeNull();
    expect(practice.on).toBe(true);
    await practice.turnOff();
  });

  it('a failed recording turns «Armed» off as failed', async () => {
    expect(await practice.turnOn(de)).toBeNull();
    await armed(1);
    t.rec.interruption = 'failed';
    await t.until(() => !practice.on, 'off');
    expect(practice.problem).toBe('failed');
  });

  it('#157/AK7 a recording of the record button ended by the browser leaves the switch alone', async () => {
    expect(await t.recording.start(de)).toBeNull();
    t.rec.interruption = 'background';
    await t.until(() => t.recording.phase === 'idle', 'ended');
    expect(practice.on).toBe(false);
    expect(practice.problem).toBeNull();
  });
});
