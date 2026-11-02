import { Inbox } from '@Architecture/Application';
import { InMemoryDataSource } from '@Architecture/Infrastructure/DataSources/InMemoryDataSource';

/**
 * The inbox over an in-memory store: which message each subscriber has handled. It is an InMemoryDataSource, so the
 * in-memory unit of work snapshots it with the other stores and puts it back on a rollback, as the database's inbox
 * rows roll back with the transaction of the reaction that wrote them. One per process, like the outbox.
 */
export class InMemoryInbox implements Inbox {
  /** The process's inbox, for a unit of work built without one: specs, and the in-memory bootstrap. */
  static readonly shared = new InMemoryInbox();

  readonly store = new InMemoryDataSource<true>();

  async handled(subscriber: string, messageId: string): Promise<boolean> {
    return this.store.collection.has(this.key(subscriber, messageId));
  }

  async record(subscriber: string, messageId: string): Promise<void> {
    this.store.collection.set(this.key(subscriber, messageId), true);
  }

  private key(subscriber: string, messageId: string): string {
    return `${subscriber}\u0000${messageId}`;
  }
}
