import { Inbox, UnitOfWork } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';
import { PostgresInbox } from '@Architecture/Infrastructure/PostgreSQL/PostgresInbox';
import { PostgresOutbox } from '@Architecture/Infrastructure/PostgreSQL/PostgresOutbox';

/**
 * A unit of work over the application's PostgreSQL database: a request's transaction is a PostgreSQL transaction,
 * its outbox and its inbox are the database's. The outbox is flushed just before the commit, so the events a use
 * case appended are stored in the transaction of the state they describe; a rollback undoes them with it.
 */
export class PostgresUnitOfWork implements UnitOfWork {
  #open = false;
  readonly outbox: PostgresOutbox;
  readonly inbox: Inbox;

  constructor(private database: PostgresDatabase) {
    this.outbox = new PostgresOutbox(database);
    this.inbox = new PostgresInbox(database);
  }

  async beginTransaction(): Promise<void> {
    if (this.#open) throw new Error('Transaction already in progress');
    await this.database.begin();
    this.#open = true;
  }

  async commitTransaction(): Promise<void> {
    if (!this.#open) throw new Error('No active transaction to commit');
    try {
      await this.outbox.flush();
      await this.database.commit();
    } catch (error) {
      this.outbox.discard();
      this.#open = false;
      await this.database.rollback();
      throw error;
    }
    this.#open = false;
  }

  async rollbackTransaction(): Promise<void> {
    if (!this.#open) return;
    this.#open = false;
    this.outbox.discard();
    await this.database.rollback();
  }

  hasActiveTransaction(): boolean {
    return this.#open;
  }

  another(): UnitOfWork {
    return new PostgresUnitOfWork(this.database);
  }
}
