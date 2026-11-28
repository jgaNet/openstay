import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { CalendarSource } from '@Contexts/Booking/Domain/Calendar/CalendarReadModels';
import { ICalendarQueries } from '@Contexts/Booking/Domain/Calendar/Ports/ICalendarQueries';

/** The calendar a secret address reads, from the tables PostgresListingCalendars keeps (feature 95). */
export class PostgresCalendarExports implements ICalendarQueries {
  constructor(private readonly database: PostgresDatabase) {}

  async findExportBySecret(secret: string): Promise<CalendarSource | null> {
    const row = await this.database.get<{ listing_id: string }>(
      'SELECT listing_id FROM listing_calendars WHERE calendar_link = ?',
      secret,
    );
    if (!row) return null;

    const blocked = await this.database.all<{ night: string }>(
      'SELECT night FROM blocked_nights WHERE listing_id = ? ORDER BY night COLLATE "C"',
      row.listing_id,
    );
    const booked = await this.database.all<{
      night: string;
      booking_id: string;
      held_until: string | null;
      held_for: string | null;
    }>(
      'SELECT night, booking_id, held_until, held_for FROM booked_nights WHERE listing_id = ? ORDER BY night COLLATE "C"',
      row.listing_id,
    );
    return {
      listingId: row.listing_id,
      blockedNights: blocked.map(each => each.night),
      bookedNights: booked.map(each => ({
        night: each.night,
        bookingId: each.booking_id,
        heldUntil: each.held_until,
        heldFor: each.held_for,
      })),
    };
  }
}
