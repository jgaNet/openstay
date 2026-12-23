import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { INoticePreferenceQueries } from '@Contexts/Notifications/Domain/Preferences/Ports/INoticePreferenceQueries';
import { noticePreferencesView, NoticePreferencesView } from '@Contexts/Notifications/Domain/Preferences/ReadModels';

/** The preferences an account has, read from the row `PostgresNoticePreferences` keeps; null when the account has none yet. */
export class PostgresNoticePreferenceQueries implements INoticePreferenceQueries {
  constructor(private readonly database: PostgresDatabase) {}

  async findByAccount(accountId: string): Promise<NoticePreferencesView | null> {
    const row = await this.database.get<{
      booking_confirmed: boolean;
      booking_requested: boolean;
      message: boolean;
      booking_withdrawn: boolean;
    }>(
      'SELECT booking_confirmed, booking_requested, message, booking_withdrawn FROM notice_preferences WHERE account_id = ?',
      accountId,
    );
    if (!row) return null;
    return noticePreferencesView({
      'booking-confirmed': row.booking_confirmed,
      'booking-requested': row.booking_requested,
      message: row.message,
      'booking-withdrawn': row.booking_withdrawn,
    });
  }
}
