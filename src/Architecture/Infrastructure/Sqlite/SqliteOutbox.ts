import { v4 as uuidv4 } from 'uuid';

import { Event } from '@Architecture/Domain';
import { Outbox, OutboxEntry } from '@Architecture/Application';

import { SqliteDatabase } from './SqliteDatabase';

/**
 * The outbox in the database (ADR 24): a fact is stored with the writes it describes, and is
 * published from there after the commit, so a crash between the two delays it rather than losing it.
 *
 * An entry is `staged` while its transaction is open and becomes `pending` in that transaction's
 * commit (`seal()`, called by the unit of work). Only `pending` entries are relayed, so a fact of
 * a transaction still open, or one that rolls back, is never published: the relay reads the same
 * connection, and that connection may be inside another request's transaction.
 *
 * What comes back from `pending()` after a restart is the name and the payload of the event, not
 * its class: the bus routes on the name, so a subscriber receives the same message.
 */
export class SqliteOutbox implements Outbox {
  constructor(private readonly database: SqliteDatabase) {}

  append(events: Event<unknown>[]): OutboxEntry[] {
    const { connection } = this.database;
    // Outside a transaction there is no commit to seal it: it is pending at once.
    const status = connection.isTransaction ? 'staged' : 'pending';
    const insert = connection.prepare('INSERT INTO outbox (id, status, name, payload) VALUES (?, ?, ?, ?)');

    return events.map(event => {
      const entry = { id: uuidv4(), event };
      insert.run(entry.id, status, event.name, JSON.stringify(event.payload ?? null));
      return entry;
    });
  }

  pending(): OutboxEntry[] {
    const rows = this.database.connection
      .prepare("SELECT id, name, payload FROM outbox WHERE status = 'pending' ORDER BY seq")
      .all() as { id: string; name: string; payload: string }[];

    return rows.map(row => ({
      id: row.id,
      event: new Event({ name: row.name, payload: JSON.parse(row.payload) }),
    }));
  }

  markPublished(id: string): void {
    this.database.connection.prepare('DELETE FROM outbox WHERE id = ?').run(id);
  }

  /** The unit of work's commit: this transaction's staged entries become pending, with its writes. */
  seal(): void {
    this.database.connection.exec("UPDATE outbox SET status = 'pending' WHERE status = 'staged'");
  }
}
