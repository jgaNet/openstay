import { Inbox, Outbox, UnitOfWork } from '@Architecture/Application';

import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresInbox } from '@Architecture/Infrastructure/Postgres/PostgresInbox';

/**
 * A transaction over the application's database. Beginning one takes the writer's turn in this process and opens
 * the transaction under the database's writer lock; commit and rollback end it and give the turn back. The outbox
 * and the inbox are the database's, so the facts and the handled messages a transaction stores commit or roll back
 * with its writes.
 */
export class PostgresUnitOfWork implements UnitOfWork {
  #release: (() => void) | null = null;
  readonly outbox: Outbox;
  readonly inbox: Inbox;

  constructor(private readonly db: PostgresDatabase) {
    this.outbox = db.outbox;
    this.inbox = new PostgresInbox(() => db.writer);
  }

  async beginTransaction(): Promise<void> {
    if (this.#release) throw new Error('Transaction already in progress');

    const release = await this.db.acquire();
    try {
      await this.db.begin();
    } catch (error) {
      await this.db.writer.exec('ROLLBACK').catch(() => undefined);
      release();
      throw error;
    }
    this.#release = release;
  }

  async commitTransaction(): Promise<void> {
    if (!this.#release) throw new Error('No active transaction to commit');

    // A failed COMMIT leaves the turn held: the caller rolls back, which gives it back.
    await this.db.writer.exec('COMMIT');
    const release = this.#release;
    this.#release = null;
    release();
  }

  async rollbackTransaction(): Promise<void> {
    if (!this.#release) throw new Error('No active transaction to rollback');

    const release = this.#release;
    this.#release = null;
    try {
      await this.db.writer.exec('ROLLBACK');
    } finally {
      release();
    }
  }

  hasActiveTransaction(): boolean {
    return this.#release !== null;
  }

  /** A transaction of its own on the same database, for a reaction: it waits for its turn like any other. */
  another(): UnitOfWork {
    return new PostgresUnitOfWork(this.db);
  }
}
