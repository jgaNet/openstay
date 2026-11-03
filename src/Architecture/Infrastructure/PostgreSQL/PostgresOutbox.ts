import { v4 as uuidv4 } from 'uuid';
import { Event } from '@Architecture/Domain';
import { Outbox, OutboxEntry } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';

/**
 * The outbox in the database (ADR 24, ADR 44): the facts a transaction makes durable with the state they describe.
 * `append()` is synchronous, as `publishDomainEvents()` needs it to be: the entries wait in memory until the unit
 * of work flushes them, just before its COMMIT, so they are stored if and only if the state is. A rollback drops
 * them with the writes they describe. `pending()` answers nothing while a transaction is open, since what it would
 * show is not committed yet; the relay runs after the commit, and then sees what the commit made durable.
 */
export class PostgresOutbox implements Outbox {
  #buffer: OutboxEntry[] = [];
  #writes: Promise<void> = Promise.resolve();

  constructor(private database: PostgresDatabase) {}

  append(events: Event<unknown>[]): OutboxEntry[] {
    const entries = events.map(event => ({ id: uuidv4(), event }));
    this.#buffer.push(...entries);
    // Outside of a transaction nothing will flush it at a commit: it is written at once.
    if (!this.database.inTransaction) this.#writes = this.#writes.then(() => this.flush());
    return entries;
  }

  /** Stores what was appended, inside the open transaction, and forgets it. Called by the unit of work before COMMIT. */
  async flush(): Promise<void> {
    const entries = this.#buffer.splice(0);
    for (const entry of entries) {
      await this.database.query('INSERT INTO architecture.outbox (id, name, payload) VALUES ($1, $2, $3)', [
        entry.id,
        entry.event.name,
        JSON.stringify(entry.event.payload ?? null),
      ]);
    }
  }

  /** Drops what was appended by a transaction that did not commit. */
  discard(): void {
    this.#buffer = [];
  }

  async pending(): Promise<OutboxEntry[]> {
    await this.#writes;
    if (this.database.inTransaction) return [];

    const { rows } = await this.database.query<{ id: string; name: string; payload: string }>(
      'SELECT id, name, payload FROM architecture.outbox ORDER BY seq',
    );
    return rows.map(row => ({
      id: row.id,
      event: new Event({ name: row.name, payload: JSON.parse(row.payload) }),
    }));
  }

  async markPublished(id: string): Promise<void> {
    await this.database.query('DELETE FROM architecture.outbox WHERE id = $1', [id]);
  }
}
