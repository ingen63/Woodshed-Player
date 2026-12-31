// #113, #140, #147, #162 (#176): TauriRecorder, the recorder of the desktop app, against a stand-in for the IPC of Tauri
// and the plugin (src/commands.rs).
import { describe, expect, it } from 'vitest';
import { WpCode, WpRecCode, WpRecGate } from '@woodshed/audio-web';
import type { InvokeArgs, TauriIpc } from './ipc.ts';
import { TauriAudioCore, type CoreState, type RecState } from './tauri-audio-core.ts';
import { TauriRecorder } from './tauri-recorder.ts';

/** The plugin: records the commands and answers them with `answer` (a thrown value rejects). */
class FakeIpc implements TauriIpc {
  readonly calls: { cmd: string; args: InvokeArgs | undefined }[] = [];
  onState: ((m: unknown) => void) | null = null;
  answer: (cmd: string, args: InvokeArgs | undefined) => unknown = () => undefined;

  invoke(cmd: string, args?: InvokeArgs): Promise<unknown> {
    this.calls.push({ cmd, args });
    try {
      return Promise.resolve(this.answer(cmd, args));
    } catch (error) {
      return Promise.reject(error);
    }
  }

  channel(onMessage: (m: unknown) => void): unknown {
    this.onState = onMessage;
    return {};
  }

  get commands(): string[] {
    return this.calls.map((c) => c.cmd);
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

const take = (r: Partial<RecState>): RecState => ({
  seconds: 0,
  keptSeconds: 0,
  level: 0,
  gate: WpRecGate.off,
  onlySilence: false,
  ...r,
});

async function make(available: (source: number) => boolean = () => true) {
  const ipc = new FakeIpc();
  ipc.answer = (cmd, args) =>
    cmd === 'rec_source_available' ? available((args as { source: number }).source) : undefined;
  const core = await TauriAudioCore.create(ipc);
  const rec = await TauriRecorder.create(ipc, core);
  const push = (recording: RecState | null) => ipc.onState?.({ ...idle, recording });
  return { ipc, rec, push };
}

describe('#113 TauriRecorder: sources', () => {
  it('#113/AK1 asks once for each source', async () => {
    const { ipc, rec } = await make((s) => s === 1);
    expect(ipc.calls.slice(1)).toEqual([
      { cmd: 'rec_source_available', args: { source: 0 } },
      { cmd: 'rec_source_available', args: { source: 1 } },
    ]);
    expect([rec.sourceAvailable(0), rec.sourceAvailable(1), rec.sourceAvailable(2)]).toEqual([false, true, false]);
  });

  it('only a true answer counts', async () => {
    const ipc = new FakeIpc();
    ipc.answer = () => 1;
    const rec = await TauriRecorder.create(ipc, await TauriAudioCore.create(ipc));
    expect(rec.sourceAvailable(0)).toBe(false);
  });
});

describe('#4 #113 TauriRecorder: a take', () => {
  it('#4/AK1 starts the source into the path; the state comes from the core while it runs', async () => {
    const { ipc, rec, push } = await make();
    expect(rec.isRecording).toBe(false);
    push(take({ seconds: 9, gate: WpRecGate.recording }));
    expect(rec.seconds).toBe(0); // no take of its own yet
    expect(await rec.start('/r/a.flac', 1)).toBeNull();
    expect(ipc.calls.at(-1)).toEqual({ cmd: 'rec_start_source', args: { path: '/r/a.flac', source: 1 } });
    expect(rec.isRecording).toBe(true);
    expect([rec.seconds, rec.keptSeconds, rec.level, rec.gate, rec.onlySilence]).toEqual([
      0,
      0,
      0,
      WpRecGate.off,
      false,
    ]);
    push(take({ seconds: 3, keptSeconds: 2, level: 0.5, gate: WpRecGate.off, onlySilence: true }));
    expect([rec.seconds, rec.keptSeconds, rec.level, rec.onlySilence]).toEqual([3, 2, 0.5, true]);
    // a state without a take (read before the start) keeps the last one
    push(null);
    expect(rec.seconds).toBe(3);
    await rec.stop();
    expect(ipc.commands.at(-1)).toBe('rec_stop');
    expect(rec.isRecording).toBe(false);
    push(take({ seconds: 4 }));
    expect(rec.seconds).toBe(3); // after the stop nothing is taken
  });

  it('#140 armed with the default tail of the core, or with its own tail (#147)', async () => {
    const { ipc, rec, push } = await make();
    expect(
      await rec.startArmed('/r/b.flac', { source: 1, thresholdDb: -30, silenceSeconds: 5, tailSeconds: null }),
    ).toBeNull();
    expect(ipc.calls.at(-1)).toEqual({
      cmd: 'rec_start_armed',
      args: { path: '/r/b.flac', armed: { source: 1, thresholdDb: -30, silenceSeconds: 5 } },
    });
    expect(rec.gate).toBe(WpRecGate.armed);
    push(take({ gate: WpRecGate.recording, keptSeconds: 1 }));
    expect(rec.gate).toBe(WpRecGate.recording);
    await rec.stop();
    expect(rec.gate).toBe(WpRecGate.off);
    expect(
      await rec.startArmed('/r/c.flac', { source: 0, thresholdDb: -20, silenceSeconds: 2, tailSeconds: 1 }),
    ).toBeNull();
    expect(ipc.calls.at(-1)).toEqual({
      cmd: 'rec_start_armed_tail',
      args: { path: '/r/c.flac', armed: { source: 0, thresholdDb: -20, silenceSeconds: 2, tailSeconds: 1 } },
    });
    // a new take starts fresh: the gate of the last one is gone
    expect(rec.gate).toBe(WpRecGate.armed);
    expect(rec.keptSeconds).toBe(0);
  });

  it('#44 #162/AK3 a refused start gives the code, the OSStatus and the text of the core', async () => {
    const { ipc, rec } = await make();
    ipc.answer = (cmd) => {
      if (cmd === 'rec_start_source') throw WpRecCode.accessDenied;
      if (cmd === 'rec_os_status') return -50;
      if (cmd === 'rec_error') return 'refused';
      return undefined;
    };
    expect(await rec.start('/r/a.flac', 1)).toEqual({
      code: WpRecCode.accessDenied,
      osStatus: -50,
      message: 'refused',
    });
    expect(rec.isRecording).toBe(false);
    expect(ipc.commands.slice(-2)).toEqual(['rec_os_status', 'rec_error']);
  });

  it('a failed IPC call counts as an invalid path; without the details the error itself is the text', async () => {
    const { ipc, rec } = await make();
    ipc.answer = (cmd) => {
      if (cmd === 'rec_start_armed') throw 'no permission';
      if (cmd === 'rec_os_status') throw 'gone';
      return undefined;
    };
    expect(
      await rec.startArmed('/r/a.flac', { source: 1, thresholdDb: -30, silenceSeconds: 5, tailSeconds: null }),
    ).toEqual({
      code: WpRecCode.invalidPath,
      osStatus: 0,
      message: 'no permission',
    });
    expect(rec.gate).toBe(WpRecGate.off);
    ipc.answer = (cmd) => {
      if (cmd === 'rec_start_source') throw 3;
      return cmd === 'rec_os_status' ? 0 : '';
    };
    expect((await rec.start('/r/a.flac', 1))?.code).toBe(WpRecCode.invalidPath);
    // only a negative number is a code of the core
    for (const thrown of [0, '-5']) {
      ipc.answer = (cmd) => {
        if (cmd === 'rec_start_source') throw thrown;
        return cmd === 'rec_os_status' ? 0 : '';
      };
      expect((await rec.start('/r/a.flac', 1))?.code).toBe(WpRecCode.invalidPath);
    }
  });

  it('a failing stop still ends the take', async () => {
    const { ipc, rec } = await make();
    await rec.start('/r/a.flac', 0);
    ipc.answer = () => {
      throw -1;
    };
    await rec.stop();
    expect(rec.isRecording).toBe(false);
  });
});

describe('#203 TauriRecorder: start of the file', () => {
  it('#203/AK1 asks the core for the time of the first frame; null while it is not known', async () => {
    const { ipc, rec } = await make();
    ipc.answer = (cmd) => (cmd === 'rec_start_time' ? 1234.5 : undefined);
    expect(await rec.startTime()).toBe(1234.5);
    ipc.answer = () => null;
    expect(await rec.startTime()).toBeNull();
    ipc.answer = () => '12';
    expect(await rec.startTime()).toBeNull(); // only a number counts
    expect(ipc.commands.filter((c) => c === 'rec_start_time')).toHaveLength(3);
  });
});

describe('#216 TauriRecorder: input', () => {
  it('#216/AK6 lists the input devices and gives the choice to the core', async () => {
    const { ipc, rec } = await make();
    const devices = [{ id: 'x', name: 'X', channels: 8, isDefault: false }];
    ipc.answer = (cmd) => (cmd === 'rec_inputs' ? devices : undefined);
    expect(await rec.inputs()).toEqual(devices);
    const choice = { id: 'x', firstChannel: 5, channelCount: 1 } as const;
    await rec.chooseInput(choice);
    expect(ipc.calls.at(-1)).toEqual({ cmd: 'rec_choose_input', args: { choice } });
    await rec.chooseInput(null);
    expect(ipc.calls.at(-1)).toEqual({ cmd: 'rec_choose_input', args: { choice: null } });
  });
});
