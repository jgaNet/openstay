import { UnitOfWork } from '@Architecture/Application';

import { PostgresDatabase, PostgresTransaction } from './PostgresDatabase';
import { PostgresOutbox } from './PostgresOutbox';

/**
 * A transaction over the PostgreSQL database (docs/adr/0044-the-state-is-kept-in-postgresql.md).
 * `beginTransaction()` takes the process's write turn and opens the transaction, on a connection of its own, under the
 * database's write lock (ADR 204); `within()` runs the use case so that its statements run in that transaction;
 * `commitTransaction()` seals the outbox with the writes and commits; `rollbackTransaction()` undoes every write, and the staged
 * facts with them. Either gives the connection back.
 *
 * A failed commit keeps the transaction open, so that the context's rollback, which it always
 * calls after a failure, ends it and gives the turn back.
 *
 * `receive()` is the inbox (ADR 24): a subscriber's record that it handled a message, written in the
 * transaction of its reaction, so the record and the reaction's writes commit together, and a second
 * delivery of the message, from this process or another, finds the record and does nothing.
 */
export class PostgresUnitOfWork implements UnitOfWork {
  readonly outbox: PostgresOutbox;
  #release: (() => void) | null = null;
  #transaction: PostgresTransaction | null = null;

  constructor(private readonly database: PostgresDatabase) {
    this.outbox = new PostgresOutbox(database);
  }

  async beginTransaction(): Promise<void> {
    if (this.#release) throw new Error('Transaction already in progress');

    const release = await this.database.acquire();
    try {
      this.#transaction = await this.database.transaction();
    } catch (error) {
      release();
      throw error;
    }
    this.#release = release;
  }

  /** Runs `work` in the open transaction: its statements run on the transaction's connection (ADR 204). Outside one, as it is. */
  within<T>(work: () => Promise<T>): Promise<T> {
    return this.#transaction ? this.#transaction.within(work) : work();
  }

  async commitTransaction(): Promise<void> {
    if (!this.#release || !this.#transaction) throw new Error('No active transaction to commit');

    const transaction = this.#transaction;
    await transaction.within(() => this.outbox.seal());
    await transaction.commit();
    this.finish();
  }

  async rollbackTransaction(): Promise<void> {
    if (!this.#release || !this.#transaction) throw new Error('No active transaction to rollback');

    await this.#transaction.rollback();
    this.finish();
  }

  hasActiveTransaction(): boolean {
    return this.#release !== null;
  }

  async receive(subscriber: string, messageId: string): Promise<boolean> {
    const inserted = await this.database.run(
      'INSERT INTO inbox (subscriber, message_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
      subscriber,
      messageId,
    );
    return inserted === 1;
  }

  /** The same database, for a transaction of its own: a reaction's (ADR 30). It waits for this one's turn. */
  another(): UnitOfWork {
    return new PostgresUnitOfWork(this.database);
  }

  private finish(): void {
    const release = this.#release;
    this.#release = null;
    this.#transaction = null;
    release?.();
  }
}
