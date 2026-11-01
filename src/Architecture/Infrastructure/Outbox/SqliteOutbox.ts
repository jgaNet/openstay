import { v4 as uuidv4 } from 'uuid';

import { DomainEvent, Event } from '@Architecture/Domain';
import { Outbox, OutboxEntry } from '@Architecture/Application';
import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';

type Enqueue = (step: (database: SqliteDataSource['database']) => void) => void;

/**
 * The outbox kept in the same SQLite file as the state (EVENT-AFTER-COMMIT): `append()` adds its
 * rows to the unit of work's transaction, so a fact is stored with the state it describes or not
 * at all. An event published in this process is relayed as the instance that was recorded; one a
 * crash kept from being published is rebuilt from its row, by name and payload, on the next relay.
 */
export class SqliteOutbox implements Outbox {
  static readonly #recorded = new Map<string, Event<unknown>>();

  constructor(
    private readonly source: SqliteDataSource,
    private readonly enqueue: Enqueue = step => source.transaction([step]),
  ) {
    source.database.exec(
      'CREATE TABLE IF NOT EXISTS outbox (id TEXT PRIMARY KEY, name TEXT NOT NULL, payload TEXT NOT NULL, position INTEGER NOT NULL)',
    );
  }

  /** The same outbox, its rows added to another transaction. */
  within(enqueue: Enqueue): SqliteOutbox {
    return new SqliteOutbox(this.source, enqueue);
  }

  append(events: Event<unknown>[]): OutboxEntry[] {
    const entries = events.map(event => ({ id: uuidv4(), event }));
    if (entries.length === 0) return entries;

    this.enqueue(database => {
      const insert = database.prepare(
        'INSERT INTO outbox (id, name, payload, position) VALUES (?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM outbox))',
      );
      for (const { id, event } of entries) insert.run(id, event.name, JSON.stringify(event.payload ?? null));
    });
    for (const { id, event } of entries) SqliteOutbox.#recorded.set(id, event);
    return entries;
  }

  pending(): OutboxEntry[] {
    const rows = this.source.database.prepare('SELECT id, name, payload FROM outbox ORDER BY position').all() as {
      id: string;
      name: string;
      payload: string;
    }[];
    return rows.map(({ id, name, payload }) => ({
      id,
      event: SqliteOutbox.#recorded.get(id) ?? new DomainEvent({ name, payload: JSON.parse(payload) }),
    }));
  }

  markPublished(id: string): void {
    this.source.database.prepare('DELETE FROM outbox WHERE id = ?').run(id);
    SqliteOutbox.#recorded.delete(id);
  }
}
