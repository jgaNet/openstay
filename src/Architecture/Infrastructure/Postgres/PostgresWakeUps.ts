import { Client, Notification } from 'pg';

/** The channel every process listens on (ADR 221). */
export const WAKE_CHANNEL = 'akoste_wake';

/** The name the listening connection gives itself (`application_name`), beside the leadership's. */
export const WAKING_CONNECTION = 'akoste-waking';

/** How long a lost connection waits before it is opened again. */
const RECONNECT_MS = 1_000;

/**
 * What a process tells the others it changed, so that they act now rather than at their next tick (ADR 221):
 * - `commands`: it gave back the commands it held and did not decide, as it stopped; another takes them now.
 * - `leader`: it let the lead go; another takes it now, and runs the sweeps.
 */
export type WakeUp = 'commands' | 'leader';

/**
 * The processes sharing a database wake each other with PostgreSQL's `LISTEN/NOTIFY` (ADR 221), on a connection of its own that
 * only listens. A wake-up says only that something may be waiting: what wakes reads the database as its tick would, so a wake-up
 * lost, doubled or late changes nothing but how soon. A process ignores its own. A connection lost is opened again after a second,
 * and every listener is then called once, as a wake-up may have been sent while nobody listened.
 */
export class PostgresWakeUps {
  readonly #url: string;
  readonly #instance: string;
  readonly #send: (payload: string) => Promise<unknown>;
  readonly #listeners = new Map<WakeUp, Set<() => void>>();
  #client: Client | null = null;
  #opening: Promise<void> | null = null;
  #retry: NodeJS.Timeout | null = null;
  #closed = false;

  constructor(url: string, instance: string, send: (payload: string) => Promise<unknown>) {
    this.#url = url;
    this.#instance = instance;
    this.#send = send;
  }

  /** Listens from now on; resolves once the connection listens, or failed to (it is then opened again later). */
  listen(): Promise<void> {
    if (this.#closed || this.#client) return Promise.resolve();
    this.#opening ??= this.#open().finally(() => (this.#opening = null));
    return this.#opening;
  }

  /** Calls `listener` at each wake-up of this kind another process sends, and once after a connection lost is opened again. */
  on(wakeUp: WakeUp, listener: () => void): void {
    const listeners = this.#listeners.get(wakeUp) ?? new Set();
    listeners.add(listener);
    this.#listeners.set(wakeUp, listeners);
  }

  /** Wakes the other processes. Never throws: a wake-up that cannot be sent leaves them to their tick. */
  async wake(wakeUp: WakeUp): Promise<void> {
    await this.#send(JSON.stringify({ wakeUp, from: this.#instance })).catch(() => undefined);
  }

  async close(): Promise<void> {
    this.#closed = true;
    if (this.#retry) clearTimeout(this.#retry);
    await this.#opening?.catch(() => undefined);
    const client = this.#client;
    this.#client = null;
    if (client) await client.end().catch(() => undefined);
  }

  async #open(): Promise<void> {
    const client = new Client({ connectionString: this.#url, application_name: WAKING_CONNECTION });
    client.on('notification', message => this.#heard(message));
    client.on('error', () => this.#lose(client));
    client.on('end', () => this.#lose(client));
    try {
      await client.connect();
      await client.query(`LISTEN ${WAKE_CHANNEL}`);
    } catch {
      await client.end().catch(() => undefined);
      this.#later();
      return;
    }
    if (this.#closed) {
      await client.end().catch(() => undefined);
      return;
    }
    this.#client = client;
  }

  #heard(message: Notification): void {
    try {
      const { wakeUp, from } = JSON.parse(message.payload ?? '{}') as { wakeUp?: WakeUp; from?: string };
      if (from === this.#instance || !wakeUp) return;
      this.#call(wakeUp);
    } catch {
      // A payload that is not ours wakes nobody.
    }
  }

  #call(wakeUp: WakeUp): void {
    for (const listener of this.#listeners.get(wakeUp) ?? []) listener();
  }

  #lose(client: Client): void {
    if (client !== this.#client) return;
    this.#client = null;
    void client.end().catch(() => undefined);
    this.#later();
  }

  /** Opens the connection again after a while, then calls every listener once: what was sent meanwhile was heard by nobody. */
  #later(): void {
    if (this.#closed || this.#retry) return;
    this.#retry = setTimeout(() => {
      this.#retry = null;
      void this.listen().then(() => {
        if (!this.#client) return;
        for (const wakeUp of this.#listeners.keys()) this.#call(wakeUp);
      });
    }, RECONNECT_MS);
    this.#retry.unref();
  }
}
