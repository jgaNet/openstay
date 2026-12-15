import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { NotificationInbox } from '@Contexts/Notifications/Domain/Inbox/NotificationInbox';
import { INotificationInboxRepository } from '@Contexts/Notifications/Domain/Inbox/Ports/INotificationInboxRepository';

/**
 * One row per account that has read: the notice it read up to and that notice's place (`read_position`, the notice's `seq`). An
 * account's first read writes the row; `account_id` is unique, so two first reads at once are one row and a conflict for the other.
 */
export const NOTIFICATION_INBOXES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS notification_inboxes (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL UNIQUE,
    read_up_to TEXT,
    read_position INTEGER,
    version INTEGER NOT NULL
  );
`;

type InboxRow = {
  id: string;
  account_id: string;
  read_up_to: string | null;
  read_position: number | null;
  version: number;
};

/** The inboxes in the database: written at version 0 and stored at 1, then each write at the version it was read at plus one. */
export class PostgresNotificationInboxes implements INotificationInboxRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('notifications', NOTIFICATION_INBOXES_SCHEMA);
  }

  async findByAccount(accountId: string): Promise<NotificationInbox | null> {
    const row = await this.database.get<InboxRow>('SELECT * FROM notification_inboxes WHERE account_id = ?', accountId);
    if (!row) return null;
    return NotificationInbox.fromSnapshot({
      id: row.id,
      accountId: row.account_id,
      readUpTo: row.read_up_to === null ? null : { noticeId: row.read_up_to, position: Number(row.read_position) },
      version: row.version,
    });
  }

  async save(inbox: NotificationInbox): Promise<IResult<undefined>> {
    const s = inbox.toSnapshot();
    try {
      const changes =
        inbox.version === 0
          ? await this.database.run(
              'INSERT INTO notification_inboxes (id, account_id, read_up_to, read_position, version) VALUES (?, ?, ?, ?, 1) ON CONFLICT (account_id) DO NOTHING',
              s.id,
              s.accountId,
              s.readUpTo?.noticeId ?? null,
              s.readUpTo?.position ?? null,
            )
          : await this.database.run(
              'UPDATE notification_inboxes SET read_up_to = ?, read_position = ?, version = ? WHERE id = ? AND version = ?',
              s.readUpTo?.noticeId ?? null,
              s.readUpTo?.position ?? null,
              inbox.version + 1,
              s.id,
              inbox.version,
            );
      if (changes > 0) return Result.ok();
      return Result.fail(
        new ConcurrencyConflictException('Notifications', 'The notifications inbox changed under this write', {
          accountId: s.accountId,
        }),
      );
    } catch (error) {
      return Result.fail(error);
    }
  }
}
