import { Inbox } from '@Architecture/Application';

import type { Statements } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

/**
 * The inbox over the application's database: which message each subscriber has handled. A reaction records its
 * message in the transaction of its own effects (EventHandler), so a message is handled once, by one process, even
 * when several processes relay the same outbox.
 */
export class PostgresInbox implements Inbox {
  constructor(private readonly statements: () => Statements) {}

  async handled(subscriber: string, messageId: string): Promise<boolean> {
    const row = await this.statements().get(
      'SELECT 1 AS found FROM inbox WHERE subscriber = ? AND message_id = ?',
      subscriber,
      messageId,
    );
    return row !== undefined;
  }

  async record(subscriber: string, messageId: string): Promise<void> {
    await this.statements().run(
      'INSERT INTO inbox (subscriber, message_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
      subscriber,
      messageId,
    );
  }
}
