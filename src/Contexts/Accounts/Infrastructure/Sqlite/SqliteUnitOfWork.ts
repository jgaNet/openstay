import { Outbox, UnitOfWork } from '@Architecture/Application';

import type { SqliteDatabase } from '@Contexts/Accounts/Infrastructure/Sqlite/SqliteDatabase';

/**
 * A transaction over the accounts' database. Beginning one takes the writer's lock and opens
 * BEGIN IMMEDIATE; commit and rollback end it and give the lock back. The outbox is the database's,
 * so the facts a transaction stores commit or roll back with its writes.
 */
export class SqliteUnitOfWork implements UnitOfWork {
  #release: (() => void) | null = null;
  readonly outbox: Outbox;

  constructor(private readonly db: SqliteDatabase) {
    this.outbox = db.outbox;
  }

  async beginTransaction(): Promise<void> {
    if (this.#release) throw new Error('Transaction already in progress');

    const release = await this.db.acquire();
    try {
      this.db.writer.exec('BEGIN IMMEDIATE');
    } catch (error) {
      release();
      throw error;
    }
    this.#release = release;
  }

  async commitTransaction(): Promise<void> {
    if (!this.#release) throw new Error('No active transaction to commit');

    // A failed COMMIT leaves the lock held: the caller rolls back, which gives it back.
    this.db.writer.exec('COMMIT');
    const release = this.#release;
    this.#release = null;
    release();
  }

  async rollbackTransaction(): Promise<void> {
    if (!this.#release) throw new Error('No active transaction to rollback');

    const release = this.#release;
    this.#release = null;
    try {
      this.db.writer.exec('ROLLBACK');
    } finally {
      release();
    }
  }

  hasActiveTransaction(): boolean {
    return this.#release !== null;
  }

  /** A transaction of its own on the same database, for a reaction: it waits for its turn like any other. */
  another(): UnitOfWork {
    return new SqliteUnitOfWork(this.db);
  }
}
