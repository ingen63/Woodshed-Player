// #54/AK13 (#177, M10): HTTP of the cloud providers. Requests and replies as http_transport.dart; the fetch transport is
// tested with an injected `fetch` that answers in memory, never with a real connection.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CloudOffline } from '../cloud-provider.ts';
import { FetchTransport, HttpCall, HttpReply, type FetchFunction } from './http-transport.ts';

afterEach(() => vi.restoreAllMocks());

const text = (b: Uint8Array | null) => new TextDecoder().decode(b ?? new Uint8Array());

describe('#54/AK13 requests and replies', () => {
  it('#54/AK13 a form, a JSON body and a plain call', () => {
    const f = HttpCall.form('POST', 'https://x.test/token', { a: '1 2', b: 'ä&=' });
    expect(f.method).toBe('POST');
    expect(f.url.href).toBe('https://x.test/token');
    expect(f.headers).toEqual({ 'Content-Type': 'application/x-www-form-urlencoded' });
    expect(text(f.body)).toBe('a=1+2&b=%C3%A4%26%3D');
    expect(f.opaque).toBe(false);
    expect(f.toString()).toBe('POST https://x.test/token');
    const j = HttpCall.json('PATCH', new URL('https://x.test/f'), { n: 'ü' }, { 'X-A': 'b' });
    expect(j.headers).toEqual({ 'Content-Type': 'application/json; charset=UTF-8', 'X-A': 'b' });
    expect(text(j.body)).toBe('{"n":"ü"}');
    expect(HttpCall.json('POST', 'https://x.test/', {}).headers).toEqual({
      'Content-Type': 'application/json; charset=UTF-8',
    });
    const plain = new HttpCall('GET', 'https://x.test/');
    expect(plain.headers).toEqual({});
    expect(plain.body).toBeNull();
    const opaque = new HttpCall('POST', 'https://x.test/', { opaque: true, headers: { A: 'b' } });
    expect(opaque.opaque).toBe(true);
    opaque.headers['C'] = 'd';
    expect(opaque.headers).toEqual({ A: 'b', C: 'd' });
  });

  it('#54/AK13 a reply: header names in lower case, ok, text and JSON', () => {
    const r = new HttpReply(204, { headers: { Location: 'l', RANGE: 'r' } });
    expect(r.headers).toEqual({ location: 'l', range: 'r' });
    expect(r.body).toEqual(new Uint8Array(0));
    expect(r.json).toEqual({});
    expect(new HttpReply(200).headers).toEqual({});
    for (const [status, ok] of [
      [199, false],
      [200, true],
      [299, true],
      [300, false],
    ] as const) {
      expect(new HttpReply(status).ok, `${status}`).toBe(ok);
    }
    const j = HttpReply.json(200, { a: 1 }, { ETag: 'e' });
    expect(j.headers).toEqual({ 'content-type': 'application/json', etag: 'e' });
    expect(j.text).toBe('{"a":1}');
    expect(j.json).toEqual({ a: 1 });
    expect(HttpReply.json(200, {}).headers).toEqual({ 'content-type': 'application/json' });
    expect(HttpReply.json(200, [1]).json, 'an array is no object').toEqual({});
    expect(HttpReply.json(200, null).json).toEqual({});
    expect(HttpReply.json(200, 'x').json).toEqual({});
    expect(new HttpReply(200, { body: new Uint8Array([0x7b]) }).json, 'not JSON').toEqual({});
    expect(new HttpReply(200, { body: new Uint8Array([0xff, 0x41]) }).text, 'malformed UTF-8 allowed').toBe('�A');
  });
});

describe('#54/AK13 HTTP through fetch', () => {
  it('#54/AK13 sends method, headers and body; returns status, headers and body', async () => {
    const seen: { input: string; init: RequestInit }[] = [];
    const fetch: FetchFunction = async (input, init) => {
      seen.push({ input, init });
      return new Response('{"ok":1}', {
        status: 201,
        headers: { 'Content-Type': 'application/json', Range: 'bytes=0-1' },
      });
    };
    const t = new FetchTransport({ fetch });
    const r = await t.send(HttpCall.json('POST', 'https://x.test/a?b=1', { a: 1 }));
    expect(r.status).toBe(201);
    expect(r.headers).toEqual({ 'content-type': 'application/json', range: 'bytes=0-1' });
    expect(r.json).toEqual({ ok: 1 });
    expect(seen[0]?.input).toBe('https://x.test/a?b=1');
    const init = seen[0]?.init as RequestInit;
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json; charset=UTF-8' });
    expect(text(init.body as Uint8Array)).toBe('{"a":1}');
    expect(init.mode).toBe('cors');
    expect(init.redirect).toBe('follow');
    expect(init.signal?.aborted).toBe(false);
    await t.send(new HttpCall('GET', 'https://x.test/'));
    expect('body' in (seen[1]?.init as RequestInit), 'no body').toBe(false);
    await t.send(new HttpCall('POST', 'https://x.test/revoke', { opaque: true }));
    expect(seen[2]?.init.mode).toBe('no-cors');
  });

  it('#54/AK13 without connection CloudOffline; closed: no request, running ones end', async () => {
    let calls = 0;
    const signals: AbortSignal[] = [];
    const fetch: FetchFunction = (_, init) => {
      calls++;
      signals.push(init.signal as AbortSignal);
      return new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
    };
    const failing = new FetchTransport({
      fetch: async () => {
        throw new TypeError('Failed to fetch');
      },
    });
    await expect(failing.send(new HttpCall('GET', 'https://x.test/'))).rejects.toEqual(
      new CloudOffline('TypeError: Failed to fetch'),
    );
    const t = new FetchTransport({ fetch });
    const running = t.send(new HttpCall('GET', 'https://x.test/'));
    expect(calls).toBe(1);
    t.close();
    await expect(running).rejects.toBeInstanceOf(CloudOffline);
    await expect(t.send(new HttpCall('GET', 'https://x.test/'))).rejects.toEqual(new CloudOffline('signed out'));
    expect(calls).toBe(1);
  });

  it('#54/AK13 a request that takes too long ends with CloudOffline; without a limit it waits', async () => {
    const answer: { resolve: (r: Response) => void } = { resolve: () => {} };
    const fetch: FetchFunction = (_, init) =>
      new Promise((resolve, reject) => {
        answer.resolve = resolve;
        init.signal?.addEventListener('abort', () => reject(new Error('timeout')));
      });
    const slow = new FetchTransport({ fetch, timeoutMs: 10 });
    await expect(slow.send(new HttpCall('GET', 'https://x.test/'))).rejects.toBeInstanceOf(CloudOffline);
    const patient = new FetchTransport({ fetch });
    const waiting = patient.send(new HttpCall('GET', 'https://x.test/'));
    await new Promise((r) => setTimeout(r, 30));
    answer.resolve(new Response('x'));
    expect((await waiting).text).toBe('x');
    // close aborts only what runs; the next transport is new
    const later = new FetchTransport({ fetch });
    const first = later.send(new HttpCall('GET', 'https://x.test/'));
    answer.resolve(new Response('y'));
    expect((await first).text).toBe('y');
  });

  it('#54/AK13 the global fetch by default', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('g'));
    const r = await new FetchTransport().send(new HttpCall('GET', 'https://x.test/'));
    expect(r.text).toBe('g');
    expect(spy).toHaveBeenCalledOnce();
    expect(spy.mock.calls[0]?.[0]).toBe('https://x.test/');
  });
});
