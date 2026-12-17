import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { NoticeToSend } from '@Contexts/Notifications/Application/Ports/INoticeService';
import { INoticePositions } from '@Contexts/Notifications/Domain/Inbox/Ports/INoticePositions';
import { INotificationQueries } from '@Contexts/Notifications/Domain/Inbox/Ports/INotificationQueries';
import { ListedNotification, ListedNotifications } from '@Contexts/Notifications/Domain/Inbox/ReadModels';
import { LISTED_KINDS, notificationWordsOf } from '@Contexts/Notifications/Infrastructure/NotificationWording';
import { NOTIFICATION_INBOXES_SCHEMA } from '@Contexts/Notifications/Infrastructure/PostgresNotificationInboxes';
import { NoticeRow, toSnapshot } from '@Contexts/Notifications/Infrastructure/PostgresNotices';

/** The notices owed to an account and listed: its own as a host (`host_id`) or as itself (`account_id`), of a listed kind. */
const MINE = '(host_id = ? OR account_id = ?) AND kind = ANY(?)';

/** The id a notice names under `key` (`bookingId`, `listingId`), or null when it names none. */
function idNamed(notice: object, key: 'bookingId' | 'listingId'): string | null {
  const value = (notice as Record<string, unknown>)[key];
  return typeof value === 'string' && value ? value : null;
}

/**
 * The inbox read from the notices' own table: an account's notices of the listed kinds, newest first by the order they were owed in
 * (`seq`), each new when it comes after the account's mark, worded by `notificationWordsOf`. The same order places a notice for the
 * mark (`positionOf`).
 */
export class PostgresNotificationQueries implements INotificationQueries, INoticePositions {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('notifications', NOTIFICATION_INBOXES_SCHEMA);
  }

  async positionOf(accountId: string, noticeId: string): Promise<number | null> {
    const row = await this.database.get<{ seq: number }>(
      `SELECT seq FROM notices WHERE id = ? AND ${MINE}`,
      noticeId,
      accountId,
      accountId,
      [...LISTED_KINDS],
    );
    return row ? Number(row.seq) : null;
  }

  async listFor(accountId: string, limit: number): Promise<ListedNotifications> {
    const mark = await this.database.get<{ read_position: number | null }>(
      'SELECT read_position FROM notification_inboxes WHERE account_id = ?',
      accountId,
    );
    const readUpTo = Number(mark?.read_position ?? 0);
    const rows = await this.database.all<NoticeRow & { seq: number }>(
      `SELECT * FROM notices WHERE ${MINE} ORDER BY seq DESC LIMIT ?`,
      accountId,
      accountId,
      [...LISTED_KINDS],
      limit,
    );
    const unread = await this.database.get<{ count: string | number }>(
      `SELECT COUNT(*) AS count FROM notices WHERE ${MINE} AND seq > ?`,
      accountId,
      accountId,
      [...LISTED_KINDS],
      readUpTo,
    );

    const notifications: ListedNotification[] = [];
    for (const row of rows) {
      const notice = toSnapshot(row);
      const words = notificationWordsOf(notice as NoticeToSend);
      if (!words) continue;
      notifications.push({
        id: notice.id,
        kind: notice.kind,
        ...words,
        at: notice.acceptedAt,
        unread: Number(row.seq) > readUpTo,
        bookingId: idNamed(notice, 'bookingId'),
        listingId: idNamed(notice, 'listingId'),
        language: notice.lang,
      });
    }
    return { unread: Number(unread?.count ?? 0), notifications };
  }
}
