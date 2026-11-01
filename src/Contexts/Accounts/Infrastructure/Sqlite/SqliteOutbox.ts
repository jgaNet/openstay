import { v4 as uuidv4 } from 'uuid';

import { Event } from '@Architecture/Domain';
import { Outbox, OutboxEntry } from '@Architecture/Application';

import type { SqliteDatabase } from '@Contexts/Accounts/Infrastructure/Sqlite/SqliteDatabase';

/**
 * The transactional outbox over the accounts' database (ADR 24): an event is a row, written in the
 * transaction of the state it describes, so a rollback drops it and a commit keeps it until it is
 * published.
 */
export class SqliteOutbox implements Outbox {
  constructor(private readonly db: SqliteDatabase) {}

  append(events: Event<unknown>[]): OutboxEntry[] {
    const insert = this.db.writer.prepare('INSERT INTO outbox (id, name, payload) VALUES (?, ?, ?)');
    return events.map(event => {
      const entry = { id: uuidv4(), event };
      insert.run(entry.id, event.name, JSON.stringify(event.payload));
      return entry;
    });
  }

  /**
   * What is committed and not yet published, oldest first. Nothing is relayed while a transaction
   * is open: its rows are not durable yet, and the relay after its commit sends them.
   */
  pending(): OutboxEntry[] {
    if (this.db.isLocked()) return [];

    const rows = this.db.writer.prepare('SELECT id, name, payload FROM outbox ORDER BY seq').all() as Array<{
      id: string;
      name: string;
      payload: string;
    }>;
    return rows.map(row => ({
      id: row.id,
      event: new Event({ name: row.name, payload: JSON.parse(row.payload) }),
    }));
  }

  markPublished(id: string): void {
    this.db.writer.prepare('DELETE FROM outbox WHERE id = ?').run(id);
  }
}
