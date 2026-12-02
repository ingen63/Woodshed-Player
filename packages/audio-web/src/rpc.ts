// #170: commands to the worklet and the workers of the core ({ id, cmd, args } out, { id, result } or
// { id, error } back), as in wp_worklet.js, wp_loader.js and wp_recorder.js.

/** A MessagePort or a Worker. */
export interface Endpoint {
  postMessage(message: unknown, transfer: Transferable[]): void;
  onmessage: ((event: MessageEvent) => unknown) | null;
}

type Reply = { resolve: (value: unknown) => void; reject: (error: Error) => void };

/** Messages that are no reply to a pending command (e.g. `{ state }` of the worklet). */
export type Unsolicited = (message: Record<string, unknown>) => void;

export class Rpc {
  #lastId = 0;
  readonly #replies = new Map<number, Reply>();

  constructor(
    private readonly endpoint: Endpoint,
    private readonly unsolicited?: Unsolicited,
  ) {
    endpoint.onmessage = (event) => this.receive(event.data);
  }

  /** Commands still waiting for their reply. */
  get pending(): number {
    return this.#replies.size;
  }

  /** Id of the last command sent. */
  get lastId(): number {
    return this.#lastId;
  }

  /** Sends `cmd` and resolves with its result; rejects with the error the other side reported. */
  call(cmd: string, args: unknown[] = [], transfer: Transferable[] = []): Promise<unknown> {
    const id = ++this.#lastId;
    return new Promise((resolve, reject) => {
      this.#replies.set(id, { resolve, reject });
      this.endpoint.postMessage({ id, cmd, args }, transfer);
    });
  }

  /** Sends `cmd` without waiting for its result; an error is dropped. */
  send(cmd: string, args: unknown[] = []): void {
    this.call(cmd, args).catch(() => undefined);
  }

  /** A message from the other side. */
  receive(data: unknown): void {
    const m = (data ?? {}) as Record<string, unknown>;
    const id = m['id'] as number;
    const reply = this.#replies.get(id);
    if (!reply) {
      this.unsolicited?.(m);
      return;
    }
    this.#replies.delete(id);
    if (m['error'] !== undefined) reply.reject(new Error(String(m['error'])));
    else reply.resolve(m['result']);
  }
}
