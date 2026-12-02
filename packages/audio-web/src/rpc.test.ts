// #170/AK2: commands to the worklet and workers of the core: ids, results, errors.
import { describe, expect, it } from 'vitest';
import { FakeEndpoint, settle } from '../test/fakes.ts';
import { Rpc } from './rpc.ts';

describe('#170/AK2 Rpc', () => {
  it('sends { id, cmd, args } with the transfer list and resolves with the result', async () => {
    const port = new FakeEndpoint((cmd, args) =>
      cmd === 'add' ? (args[0] as number) + (args[1] as number) : undefined,
    );
    const rpc = new Rpc(port);
    const buffer = new ArrayBuffer(4);
    expect(await rpc.call('add', [2, 3], [buffer])).toBe(5);
    expect(port.sent[0]).toEqual({ message: { id: 1, cmd: 'add', args: [2, 3] }, transfer: [buffer] });
    expect(rpc.lastId).toBe(1);
  });

  it('counts the ids up and has no arguments or transfers by default', async () => {
    const port = new FakeEndpoint(() => true);
    const rpc = new Rpc(port);
    expect(rpc.lastId).toBe(0);
    await rpc.call('a');
    await rpc.call('b');
    expect(port.sent.map((s) => s.message)).toEqual([
      { id: 1, cmd: 'a', args: [] },
      { id: 2, cmd: 'b', args: [] },
    ]);
    expect(port.sent[1]!.transfer).toEqual([]);
  });

  it('rejects with the error of the other side', async () => {
    const rpc = new Rpc(new FakeEndpoint(() => new Error('Unknown command x')));
    await expect(rpc.call('x')).rejects.toThrow('Unknown command x');
  });

  it('answers each id once and ignores unknown ids and other messages', async () => {
    const port = new FakeEndpoint();
    const rpc = new Rpc(port);
    let result: unknown = 'pending';
    void rpc.call('a').then((r) => (result = r));
    port.deliver(null);
    port.deliver('text');
    port.deliver({ id: '1', result: 'string id' });
    port.deliver({ id: 9, result: 'unknown' });
    await settle();
    expect(result).toBe('pending');
    port.deliver({ id: 1, result: 0 });
    port.deliver({ id: 1, result: 'twice' });
    await settle();
    expect(result).toBe(0);
  });

  it('a falsy error still counts as an error, a missing one not', async () => {
    const port = new FakeEndpoint();
    const rpc = new Rpc(port);
    const a = rpc.call('a');
    const b = rpc.call('b');
    port.deliver({ id: 1, error: '' });
    port.deliver({ id: 2, error: undefined, result: 7 });
    await expect(a).rejects.toThrow(Error);
    expect(await b).toBe(7);
  });

  it('hands messages that answer no pending command to the unsolicited handler', async () => {
    const port = new FakeEndpoint();
    const seen: unknown[] = [];
    const rpc = new Rpc(port, (m) => seen.push(m));
    let result: unknown;
    void rpc.call('a').then((r) => (result = r));
    port.deliver({ state: { playing: true } });
    port.deliver({ id: 9, result: 'unknown' });
    port.deliver(null);
    port.deliver('text');
    port.deliver({ id: 1, result: 'shown' });
    port.deliver({ id: 1, result: 'twice' });
    await settle();
    expect(result).toBe('shown');
    expect(seen).toEqual([
      { state: { playing: true } },
      { id: 9, result: 'unknown' },
      {},
      'text',
      { id: 1, result: 'twice' },
    ]);
  });

  it('forgets a command once it is answered', async () => {
    const port = new FakeEndpoint(() => 1);
    const rpc = new Rpc(port);
    const a = rpc.call('a');
    expect(rpc.pending).toBe(1);
    await a;
    expect(rpc.pending).toBe(0);
    rpc.send('b');
    await settle();
    expect(rpc.pending).toBe(0);
  });

  it('send drops errors', async () => {
    const port = new FakeEndpoint(() => new Error('boom'));
    const rpc = new Rpc(port);
    rpc.send('x', [1]);
    rpc.send('y');
    await settle();
    expect(port.sent.map((s) => s.message)).toEqual([
      { id: 1, cmd: 'x', args: [1] },
      { id: 2, cmd: 'y', args: [] },
    ]);
  });
});
