import { Client } from 'pg';

/**
 * The key of the advisory lock the leader of the processes holds (docs/adr/0182): beside the write lock (7101), never the same.
 */
export const LEADER_LOCK = 7102;

/**
 * The name the leadership's connection gives itself (`application_name`): every process that serves holds one from its first jobs
 * tick to its stop, leader or not, so that a destructive migration can see a copy still serving (ADR 220).
 */
export const SERVING_CONNECTION = 'akoste-serving';

/**
 * Which one of the processes that share the database leads (docs/adr/0182): the one that holds a session advisory lock, on a
 * connection of its own, for as long as that connection lives. What must run once however many processes serve the application —
 * the sweeps, the sending of the owed notices — runs only where `leads()` answers true.
 *
 * The lock is asked for on each call while this process does not hold it (`pg_try_advisory_lock`, which never waits), and checked
 * while it does: a connection lost, or a lock no longer granted, ends the lead, and the next call asks again. A process that stops,
 * or whose connection drops, lets the lock go with its connection; another takes it at its next call. Two processes never lead at
 * once for longer than PostgreSQL takes to see a connection gone; a sweep run twice in that moment is safe, as each sweep is
 * already (its commands re-read and re-decide under the write lock, and the bus delivers a message once).
 */
export class PostgresLeadership {
  readonly #url: string;
  readonly #key: number;
  #client: Client | null = null;
  #held = false;
  #asking: Promise<boolean> | null = null;
  #closed = false;

  constructor(url: string, key: number = LEADER_LOCK) {
    this.#url = url;
    this.#key = key;
  }

  /** Whether this process leads now. Never throws: a database out of reach answers false, and the next call asks again. */
  leads(): Promise<boolean> {
    if (this.#closed) return Promise.resolve(false);
    this.#asking ??= this.#ask().finally(() => (this.#asking = null));
    return this.#asking;
  }

  async #ask(): Promise<boolean> {
    try {
      const client = await this.#connection();
      const { rows } = this.#held
        ? await client.query<{ held: boolean }>(
            `SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND classid = 0 AND objid = $1
               AND objsubid = 1 AND pid = pg_backend_pid() AND granted) AS held`,
            [this.#key],
          )
        : await client.query<{ held: boolean }>('SELECT pg_try_advisory_lock($1) AS held', [this.#key]);
      this.#held = rows[0]?.held === true;
      return this.#held;
    } catch {
      this.#lose();
      return false;
    }
  }

  async #connection(): Promise<Client> {
    if (this.#client) return this.#client;
    const client = new Client({ connectionString: this.#url, application_name: SERVING_CONNECTION });
    // A connection lost ends the lead: its lock is let go with it, and the next call opens another and asks again.
    client.on('error', () => this.#lose(client));
    client.on('end', () => this.#lose(client));
    try {
      await client.connect();
    } catch (error) {
      await client.end().catch(() => undefined);
      throw error;
    }
    this.#client = client;
    return client;
  }

  #lose(client: Client | null = this.#client): void {
    if (client !== this.#client) return;
    this.#client = null;
    this.#held = false;
    client?.end().catch(() => undefined);
  }

  /** Stops leading: the connection ends, and with it the lock, so another process leads at its next call. */
  /** Lets the lead go with the connection; resolves with whether this process led, once the lock is let go (ADR 221). */
  async close(): Promise<boolean> {
    this.#closed = true;
    await this.#asking?.catch(() => undefined);
    const client = this.#client;
    const led = this.#held;
    this.#client = null;
    this.#held = false;
    // Let go before the connection ends: its end returns before PostgreSQL has let the lock go, and a process woken then would
    // find it still held (ADR 221).
    if (client && led) await client.query('SELECT pg_advisory_unlock($1)', [this.#key]).catch(() => undefined);
    if (client) await client.end().catch(() => undefined);
    return led;
  }
}
