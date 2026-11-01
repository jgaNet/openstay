import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { NoticeKind, NoticeSnapshot } from '@Contexts/Notifications/Domain/Notice/DTOs';
import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';
import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';

/**
 * One row a notice. `booking_id` is unique: a booking owes its host one notice, whatever the rule above it says, so
 * storage refuses a second one as well.
 */
export const NOTICES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS notices (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL,
    host_id TEXT NOT NULL,
    booking_id TEXT NOT NULL UNIQUE,
    accepted_at TEXT,
    version INTEGER NOT NULL
  );
`;

type NoticeRow = {
  id: string;
  kind: NoticeKind;
  host_id: string;
  booking_id: string;
  accepted_at: string | null;
  version: number;
};

/**
 * The notices in the database. A notice is written when it is owed, at version 0 and stored at 1; its acceptance is stored
 * at the version it was read at plus one, and only if the row is still at that version (a conflict otherwise).
 */
export class SqliteNotices implements INoticeRepository {
  constructor(private readonly database: SqliteDatabase) {
    database.connection.exec(NOTICES_SCHEMA);
  }

  async findById(id: string): Promise<Notice | null> {
    const row = this.database.connection.prepare('SELECT * FROM notices WHERE id = ?').get(id) as NoticeRow | undefined;
    return row ? Notice.fromSnapshot(toSnapshot(row)) : null;
  }

  async findOwed(): Promise<Notice[]> {
    const rows = this.database.connection
      .prepare('SELECT * FROM notices WHERE accepted_at IS NULL ORDER BY seq')
      .all() as unknown as NoticeRow[];
    return rows.map(row => Notice.fromSnapshot(toSnapshot(row)));
  }

  async existsForBooking(bookingId: string): Promise<boolean> {
    return this.database.connection.prepare('SELECT 1 FROM notices WHERE booking_id = ?').get(bookingId) !== undefined;
  }

  async save(notice: Notice): Promise<IResult<undefined>> {
    const s: NoticeSnapshot = notice.toSnapshot();
    try {
      if (notice.version === 0) {
        this.database.connection
          .prepare(
            'INSERT INTO notices (id, kind, host_id, booking_id, accepted_at, version) VALUES (?, ?, ?, ?, ?, 1)',
          )
          .run(s.id, s.kind, s.hostId, s.bookingId, s.acceptedAt);
        return Result.ok();
      }

      const { changes } = this.database.connection
        .prepare('UPDATE notices SET accepted_at = ?, version = ? WHERE id = ? AND version = ?')
        .run(s.acceptedAt, notice.version + 1, s.id, notice.version);
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Notifications', 'A notice changed under this write', { id: s.id }),
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}

function toSnapshot(row: NoticeRow): NoticeSnapshot {
  return {
    id: row.id,
    kind: row.kind,
    hostId: row.host_id,
    bookingId: row.booking_id,
    acceptedAt: row.accepted_at,
    version: row.version,
  };
}
