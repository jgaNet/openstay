import { Outbox, UnitOfWork } from '@Architecture/Application';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';
import { SqliteOutbox } from '@Architecture/Infrastructure/SQLite/SqliteOutbox';

/**
 * A unit of work over the application's SQLite database: a request's transaction is a SQLite
 * transaction, and its outbox is the database's. A rollback undoes what the use case wrote and the
 * events it appended with it.
 */
export class SqliteUnitOfWork implements UnitOfWork {
  #open = false;
  readonly outbox: Outbox;

  constructor(private database: SqliteDatabase) {
    this.outbox = new SqliteOutbox(database);
  }

  async beginTransaction(): Promise<void> {
    if (this.#open) throw new Error('Transaction already in progress');
    await this.database.begin();
    this.#open = true;
  }

  async commitTransaction(): Promise<void> {
    if (!this.#open) throw new Error('No active transaction to commit');
    this.#open = false;
    this.database.commit();
  }

  async rollbackTransaction(): Promise<void> {
    if (!this.#open) return;
    this.#open = false;
    this.database.rollback();
  }

  hasActiveTransaction(): boolean {
    return this.#open;
  }

  another(): UnitOfWork {
    return new SqliteUnitOfWork(this.database);
  }
}
