import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import {
  NoticePreferences,
  NoticePreferencesSnapshot,
} from '@Contexts/Notifications/Domain/Preferences/NoticePreferences';
import { INoticePreferencesRepository } from '@Contexts/Notifications/Domain/Preferences/Ports/INoticePreferencesRepository';

/**
 * One row per account. `account_id` is unique: two first changes of one account at the same moment both find no row, and storage lets
 * only one of them in; the other is a conflict, and re-reads the row the first one wrote. `booking_withdrawn` came later (the
 * withdraw-a-request storm): a row written before it is on, as every kind is until its account turns it off.
 */
export const NOTICE_PREFERENCES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS notice_preferences (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL UNIQUE,
    booking_confirmed BOOLEAN NOT NULL,
    booking_requested BOOLEAN NOT NULL,
    message BOOLEAN NOT NULL,
    version INTEGER NOT NULL
  );
  ALTER TABLE notice_preferences ADD COLUMN IF NOT EXISTS booking_withdrawn BOOLEAN NOT NULL DEFAULT TRUE;
`;

type NoticePreferencesRow = {
  id: string;
  account_id: string;
  booking_confirmed: boolean;
  booking_requested: boolean;
  message: boolean;
  booking_withdrawn: boolean;
  version: number;
};

/**
 * The preferences in the database. An account's row is written at its first change, at version 0 and stored at 1; each later write
 * stores the version it was read at plus one, and only if the row is still at that version (a conflict otherwise).
 */
export class PostgresNoticePreferences implements INoticePreferencesRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('notifications', NOTICE_PREFERENCES_SCHEMA);
  }

  async findByAccount(accountId: string): Promise<NoticePreferences | null> {
    const row = await this.database.get<NoticePreferencesRow>(
      'SELECT * FROM notice_preferences WHERE account_id = ?',
      accountId,
    );
    return row ? NoticePreferences.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(preferences: NoticePreferences): Promise<IResult<undefined>> {
    const s = preferences.toSnapshot();
    const {
      'booking-confirmed': bookingConfirmed,
      'booking-requested': bookingRequested,
      message,
      'booking-withdrawn': bookingWithdrawn,
    } = s.values;
    try {
      if (preferences.version === 0) {
        const changes = await this.database.run(
          'INSERT INTO notice_preferences (id, account_id, booking_confirmed, booking_requested, message, booking_withdrawn, version) VALUES (?, ?, ?, ?, ?, ?, 1) ON CONFLICT (account_id) DO NOTHING',
          s.id,
          s.accountId,
          bookingConfirmed,
          bookingRequested,
          message,
          bookingWithdrawn,
        );
        return changes === 0 ? conflict(s) : Result.ok();
      }

      const changes = await this.database.run(
        'UPDATE notice_preferences SET booking_confirmed = ?, booking_requested = ?, message = ?, booking_withdrawn = ?, version = ? WHERE id = ? AND version = ?',
        bookingConfirmed,
        bookingRequested,
        message,
        bookingWithdrawn,
        preferences.version + 1,
        s.id,
        preferences.version,
      );
      return changes === 0 ? conflict(s) : Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}

function conflict(s: NoticePreferencesSnapshot): IResult<undefined> {
  return Result.fail(
    new ConcurrencyConflictException('Notifications', 'The notice preferences changed under this write', {
      accountId: s.accountId,
    }),
  );
}

function toSnapshot(row: NoticePreferencesRow): NoticePreferencesSnapshot {
  return {
    id: row.id,
    accountId: row.account_id,
    values: {
      'booking-confirmed': row.booking_confirmed,
      'booking-requested': row.booking_requested,
      message: row.message,
      'booking-withdrawn': row.booking_withdrawn,
    },
    version: row.version,
  };
}
