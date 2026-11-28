import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { NoticeWindow, NoticeWindowSnapshot } from '@Contexts/Notifications/Domain/MessageNotice/NoticeWindow';
import { INoticeWindowRepository } from '@Contexts/Notifications/Domain/MessageNotice/Ports/INoticeWindowRepository';

/**
 * One row a window. `(account_id, conversation_id)` is unique: two messages at the same moment, on two servers, both find no
 * window and both try to open one, and storage lets only one of them in; the other is a conflict, and re-reads the window
 * the first one wrote.
 */
export const NOTICE_WINDOWS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS notice_windows (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    conversation_id TEXT NOT NULL,
    last_noticed_at TEXT,
    last_message_id TEXT,
    version INTEGER NOT NULL,
    UNIQUE (account_id, conversation_id)
  );
`;

type NoticeWindowRow = {
  id: string;
  account_id: string;
  conversation_id: string;
  last_noticed_at: string | null;
  last_message_id: string | null;
  version: number;
};

/**
 * The windows in the database. A window is written when it is opened, at version 0 and stored at 1; each later write stores
 * the version it was read at plus one, and only if the row is still at that version (a conflict otherwise).
 */
export class PostgresNoticeWindows implements INoticeWindowRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('notifications', NOTICE_WINDOWS_SCHEMA);
  }

  async findFor(accountId: string, conversationId: string): Promise<NoticeWindow | null> {
    const row = await this.database.get<NoticeWindowRow>(
      'SELECT * FROM notice_windows WHERE account_id = ? AND conversation_id = ?',
      accountId,
      conversationId,
    );
    return row ? NoticeWindow.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(window: NoticeWindow): Promise<IResult<undefined>> {
    const s = window.toSnapshot();
    try {
      if (window.version === 0) {
        const changes = await this.database.run(
          'INSERT INTO notice_windows (id, account_id, conversation_id, last_noticed_at, last_message_id, version) VALUES (?, ?, ?, ?, ?, 1) ON CONFLICT (account_id, conversation_id) DO NOTHING',
          s.id,
          s.accountId,
          s.conversationId,
          s.lastNoticedAt,
          s.lastMessageId,
        );
        return changes === 0 ? conflict(s) : Result.ok();
      }

      const changes = await this.database.run(
        'UPDATE notice_windows SET last_noticed_at = ?, last_message_id = ?, version = ? WHERE id = ? AND version = ?',
        s.lastNoticedAt,
        s.lastMessageId,
        window.version + 1,
        s.id,
        window.version,
      );
      return changes === 0 ? conflict(s) : Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}

function conflict(s: NoticeWindowSnapshot): IResult<undefined> {
  return Result.fail(
    new ConcurrencyConflictException('Notifications', 'A notice window changed under this write', {
      accountId: s.accountId,
      conversationId: s.conversationId,
    }),
  );
}

function toSnapshot(row: NoticeWindowRow): NoticeWindowSnapshot {
  return {
    id: row.id,
    accountId: row.account_id,
    conversationId: row.conversation_id,
    lastNoticedAt: row.last_noticed_at,
    lastMessageId: row.last_message_id,
    version: row.version,
  };
}
