import { BookingStatus } from '@Contexts/Booking/Domain/Booking/BookingStatus';
import { IStaysToComeQueries } from '@Contexts/Booking/Domain/Booking/Ports/IStaysToComeQueries';

import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

/** Stays to come, read from the application's database: committed rows only (docs/adr/0051-closing-an-account.md). */
export class PostgresStaysToComeQueries implements IStaysToComeQueries {
  constructor(private readonly db: PostgresDatabase) {}

  async hasStayToCome(accountId: string, at: Date): Promise<boolean> {
    // Dates are stored as their ISO day and the instant ISO string, so the comparisons below are in the same form.
    const today = at.toISOString().slice(0, 10);
    const row = await this.db.reader.get(
      `SELECT id FROM bookings
        WHERE (traveller_id = ? OR host_id = ?) AND check_out > ?
          AND (status = ? OR (status = ? AND expires_at > ?))
        LIMIT 1`,
      accountId,
      accountId,
      today,
      BookingStatus.CONFIRMED,
      BookingStatus.REQUESTED,
      at.toISOString(),
    );
    return row !== undefined;
  }
}
