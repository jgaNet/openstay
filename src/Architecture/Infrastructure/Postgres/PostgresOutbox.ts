import { v4 as uuidv4 } from 'uuid';

import { Event } from '@Architecture/Domain';
import { Outbox, OutboxEntry } from '@Architecture/Application';

import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

/**
 * The transactional outbox over the application's database (ADR 24): an event is a row, written in the
 * transaction of the state it describes, so a rollback drops it and a commit keeps it until it is
 * published. What is pending is read from committed rows only, so the relay never hands out a fact
 * whose transaction has yet to commit.
 */
export class PostgresOutbox implements Outbox {
  constructor(private readonly db: PostgresDatabase) {}

  async append(events: Event<unknown>[]): Promise<OutboxEntry[]> {
    const entries: OutboxEntry[] = [];
    for (const event of events) {
      const entry = { id: uuidv4(), event };
      await this.db.writer.run(
        'INSERT INTO outbox (id, name, payload) VALUES (?, ?, ?)',
        entry.id,
        event.name,
        JSON.stringify(event.payload),
      );
      entries.push(entry);
    }
    return entries;
  }

  async pending(): Promise<OutboxEntry[]> {
    const rows = await this.db.reader.all<{ id: string; name: string; payload: string }>(
      'SELECT id, name, payload FROM outbox ORDER BY seq',
    );
    return rows.map(row => ({
      id: row.id,
      event: new Event({ name: row.name, payload: JSON.parse(row.payload) }),
    }));
  }

  async markPublished(id: string): Promise<void> {
    await this.db.write(() => this.db.writer.run('DELETE FROM outbox WHERE id = ?', id));
  }
}
