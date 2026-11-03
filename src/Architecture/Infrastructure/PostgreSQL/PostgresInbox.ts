import { Inbox } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';

/**
 * The durable inbox (ADR 44): which messages each reaction has handled. A reaction claims a message in its own
 * transaction, so the claim commits with what the reaction saves, and a reaction that fails undoes the claim with
 * the rest. A message the reaction already handled, on this server or another, is claimed by no one again.
 */
export class PostgresInbox implements Inbox {
  constructor(private database: PostgresDatabase) {}

  async claim(subscriber: string, messageId: string): Promise<boolean> {
    const { rowCount } = await this.database.query(
      'INSERT INTO architecture.inbox (subscriber, message_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [subscriber, messageId],
    );
    return rowCount === 1;
  }
}
