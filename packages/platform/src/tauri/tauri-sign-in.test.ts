// #54/AK1, #161 (#177): the sign-in of the desktop app through its commands.
import { describe, expect, it } from 'vitest';
import type { InvokeArgs, Ipc } from './ipc.ts';
import { TauriLoopbackReceiver, TauriSystemSignIn } from './tauri-sign-in.ts';

/** Answers the commands from `answers` (in turn) and notes every call. */
function fakeIpc(answers: Record<string, unknown[]>): Ipc & { calls: [string, InvokeArgs | undefined][] } {
  const calls: [string, InvokeArgs | undefined][] = [];
  return {
    calls,
    invoke: (cmd, args) => {
      calls.push([cmd, args]);
      const queue = answers[cmd] ?? [];
      return Promise.resolve(queue.length > 0 ? queue.shift() : null);
    },
  };
}

describe('#54/AK1 the sign-in window of the system (macOS)', () => {
  it('opens the window with the URL and the scheme and gives the redirect back', async () => {
    const ipc = fakeIpc({ web_auth_start: ['com.example:/oauthredirect?code=1', null] });
    const s = new TauriSystemSignIn(ipc);
    expect(await s.authenticate('https://accounts.google.com/x', 'com.example')).toBe(
      'com.example:/oauthredirect?code=1',
    );
    expect(await s.authenticate('https://accounts.google.com/y', 'com.example')).toBeNull(); // closed
    await s.cancel();
    expect(ipc.calls).toEqual([
      ['web_auth_start', { url: 'https://accounts.google.com/x', scheme: 'com.example' }],
      ['web_auth_start', { url: 'https://accounts.google.com/y', scheme: 'com.example' }],
      ['web_auth_cancel', undefined],
    ]);
  });
});

describe('#161 the receiver on 127.0.0.1 (Windows, Linux)', () => {
  it('gives the requests one by one with their answers, then null once closed', async () => {
    const ipc = fakeIpc({
      loopback_open: [51234],
      loopback_next: [{ id: 0, target: '/favicon.ico' }, { id: 1, target: '/?code=1&state=s' }, null],
    });
    const server = await new TauriLoopbackReceiver(ipc).start();
    expect(server.port).toBe(51234);
    const first = await server.next();
    expect(first?.target).toBe('/favicon.ico');
    await first?.respond(404, '');
    const second = await server.next();
    expect(second?.target).toBe('/?code=1&state=s');
    await second?.respond(200, '<p>Done</p>');
    expect(await server.next()).toBeNull();
    await server.close();
    expect(ipc.calls).toEqual([
      ['loopback_open', undefined],
      ['loopback_next', undefined],
      ['loopback_respond', { id: 0, status: 404, html: '' }],
      ['loopback_next', undefined],
      ['loopback_respond', { id: 1, status: 200, html: '<p>Done</p>' }],
      ['loopback_next', undefined],
      ['loopback_close', undefined],
    ]);
  });
});
