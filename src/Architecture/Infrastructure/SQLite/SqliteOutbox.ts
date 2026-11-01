import { v4 as uuidv4 } from 'uuid';
import { Event } from '@Architecture/Domain';
import { Outbox, OutboxEntry } from '@Architecture/Application';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

/**
 * The outbox in the database (ADR 24): `append()` runs in the transaction of the state the events
 * describe, so they are stored if and only if that state is. `pending()` answers nothing while a
 * transaction is open on the connection, since what it would show is not committed yet; the relay
 * runs after the commit, and then sees what the commit made durable.
 */
export class SqliteOutbox implements Outbox {
  constructor(private database: SqliteDatabase) {}

  append(events: Event<unknown>[]): OutboxEntry[] {
    const insert = this.database.connection.prepare('INSERT INTO outbox (id, name, payload) VALUES (?, ?, ?)');
    return events.map(event => {
      const entry = { id: uuidv4(), event };
      insert.run(entry.id, event.name, JSON.stringify(event.payload ?? null));
      return entry;
    });
  }

  pending(): OutboxEntry[] {
    if (this.database.inTransaction) return [];

    const rows = this.database.connection.prepare('SELECT id, name, payload FROM outbox ORDER BY rowid').all();
    return rows.map(row => ({
      id: String(row.id),
      event: new Event({ name: String(row.name), payload: JSON.parse(String(row.payload)) }),
    }));
  }

  markPublished(id: string): void {
    this.database.connection.prepare('DELETE FROM outbox WHERE id = ?').run(id);
  }
}
