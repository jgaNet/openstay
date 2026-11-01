import { AsyncLocalStorage } from 'node:async_hooks';

import { Outbox, UnitOfWork } from '@Architecture/Application';
import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';
import { SqliteOutbox } from '@Architecture/Infrastructure/Outbox/SqliteOutbox';

export type SqliteWrite = (database: SqliteDataSource['database']) => void;

/**
 * A unit of work over one SQLite file. A transaction collects the writes its adapters make
 * (`write()`) and the outbox rows of its facts, and stores all of them at commit, in one SQLite
 * transaction; a rollback forgets them, so nothing was stored. Reads go to what is committed.
 *
 * An adapter writes through `SqliteUnitOfWork.write()`, which finds the transaction the calling
 * work runs in (`run()`, called by the execution context around a transaction's work).
 *
 * An adapter that saves a versioned aggregate checks the stored version when it is asked to save
 * (and refuses a stale one with a failed Result), and its write checks it again, atomically, at
 * commit: a write that finds another version throws, and the whole transaction is stored nowhere.
 */
export class SqliteUnitOfWork implements UnitOfWork {
  static readonly #running = new AsyncLocalStorage<SqliteUnitOfWork>();
  #writes: SqliteWrite[] | null = null;
  readonly outbox: Outbox;

  constructor(readonly source: SqliteDataSource) {
    this.outbox = new SqliteOutbox(source).within(step => this.write(step));
  }

  /**
   * Where an adapter's write goes: into the transaction the calling work runs in, or, outside
   * any, stored at once and alone.
   */
  static write(source: SqliteDataSource, step: SqliteWrite): void {
    const running = SqliteUnitOfWork.#running.getStore();
    if (running && running.source === source) running.write(step);
    else source.transaction([step]);
  }

  run<T>(work: () => Promise<T>): Promise<T> {
    return SqliteUnitOfWork.#running.run(this, work);
  }

  /** Adds a write to the open transaction; with none open, stores it at once, alone. */
  write(step: SqliteWrite): void {
    if (this.#writes) this.#writes.push(step);
    else this.source.transaction([step]);
  }

  async beginTransaction(): Promise<void> {
    if (this.#writes) throw new Error('Transaction already in progress');
    this.#writes = [];
  }

  async commitTransaction(): Promise<void> {
    if (!this.#writes) throw new Error('No active transaction to commit');
    // Left open if the commit throws: the execution context then rolls it back.
    this.source.transaction(this.#writes);
    this.#writes = null;
  }

  async rollbackTransaction(): Promise<void> {
    if (!this.#writes) throw new Error('No active transaction to rollback');
    this.#writes = null;
  }

  hasActiveTransaction(): boolean {
    return this.#writes !== null;
  }

  another(): UnitOfWork {
    return new SqliteUnitOfWork(this.source);
  }
}
