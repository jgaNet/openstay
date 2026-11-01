import { UnitOfWork } from '@Architecture/Application';

import { SqliteDatabase } from './SqliteDatabase';
import { SqliteOutbox } from './SqliteOutbox';

/**
 * A transaction over the SQLite file (ADR 2). `beginTransaction()` takes the database's write
 * turn and opens the transaction; `commitTransaction()` seals the outbox with the writes and
 * commits; `rollbackTransaction()` undoes every write, and the staged facts with them.
 *
 * A failed commit keeps the transaction open, so that the context's rollback, which it always
 * calls after a failure, ends it and gives the turn back.
 */
export class SqliteUnitOfWork implements UnitOfWork {
  readonly outbox: SqliteOutbox;
  #release: (() => void) | null = null;

  constructor(private readonly database: SqliteDatabase) {
    this.outbox = new SqliteOutbox(database);
  }

  async beginTransaction(): Promise<void> {
    if (this.#release) throw new Error('Transaction already in progress');

    const release = await this.database.acquire();
    try {
      this.database.connection.exec('BEGIN IMMEDIATE');
    } catch (error) {
      release();
      throw error;
    }
    this.#release = release;
  }

  async commitTransaction(): Promise<void> {
    if (!this.#release) throw new Error('No active transaction to commit');

    this.outbox.seal();
    this.database.connection.exec('COMMIT');
    this.finish();
  }

  async rollbackTransaction(): Promise<void> {
    if (!this.#release) throw new Error('No active transaction to rollback');

    if (this.database.connection.isTransaction) this.database.connection.exec('ROLLBACK');
    this.finish();
  }

  hasActiveTransaction(): boolean {
    return this.#release !== null;
  }

  /** The same file, for a transaction of its own: a reaction's (ADR 30). It waits for this one's turn. */
  another(): UnitOfWork {
    return new SqliteUnitOfWork(this.database);
  }

  private finish(): void {
    const release = this.#release;
    this.#release = null;
    release?.();
  }
}
