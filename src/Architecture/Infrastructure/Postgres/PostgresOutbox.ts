import { v4 as uuidv4 } from 'uuid';

import { Event } from '@Architecture/Domain';
import { Outbox, OutboxEntry } from '@Architecture/Application';

import { PostgresDatabase } from './PostgresDatabase';

/**
 * The outbox in the database (ADR 24): a fact is stored with the writes it describes, and is
 * published from there after the commit, so a crash between the two delays it rather than losing it.
 *
 * An entry is `staged` while its transaction is open and becomes `pending` in that transaction's
 * commit (`seal()`, called by the unit of work). Only `pending` entries are relayed, so a fact of
 * a transaction still open, or one that rolls back, is never published: the relay reads the same
 * connection, and that connection may be inside a transaction of this process.
 *
 * What comes back from `pending()` after a restart is the name and the payload of the event, not
 * its class: the bus routes on the name, so a subscriber receives the same message.
 */
export class PostgresOutbox implements Outbox {
  constructor(private readonly database: PostgresDatabase) {}

  async append(events: Event<unknown>[]): Promise<OutboxEntry[]> {
    // Outside a transaction there is no commit to seal it: it is pending at once.
    const status = this.database.inTransaction ? 'staged' : 'pending';
    const entries: OutboxEntry[] = [];
    for (const event of events) {
      const entry = { id: uuidv4(), event };
      await this.database.run(
        'INSERT INTO outbox (id, status, name, payload) VALUES (?, ?, ?, ?)',
        entry.id,
        status,
        event.name,
        JSON.stringify(event.payload ?? null),
      );
      entries.push(entry);
    }
    return entries;
  }

  async pending(): Promise<OutboxEntry[]> {
    const rows = await this.database.all<{ id: string; name: string; payload: string }>(
      "SELECT id, name, payload FROM outbox WHERE status = 'pending' ORDER BY seq",
    );
    return rows.map(row => ({
      id: row.id,
      event: new Event({ name: row.name, payload: JSON.parse(row.payload) }),
    }));
  }

  async markPublished(id: string): Promise<void> {
    await this.database.run('DELETE FROM outbox WHERE id = ?', id);
  }

  /** The unit of work's commit: this transaction's staged entries become pending, with its writes. */
  async seal(): Promise<void> {
    await this.database.run("UPDATE outbox SET status = 'pending' WHERE status = 'staged'");
  }
}
