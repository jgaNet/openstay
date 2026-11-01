import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';

import {
  BookingHistoryEntry,
  BookingView,
  IBookingQueries,
} from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { BookingRow, bookingHistoryTable, toView } from '@Contexts/Booking/Infrastructure/SqliteBookingStore';

/** The bookings as screens read them, from the table the repository writes; the most recent first. */
export class SqliteBookingQueries implements IBookingQueries {
  constructor(
    private readonly source: SqliteDataSource,
    private readonly now: () => Date = () => new Date(),
  ) {
    bookingHistoryTable(source);
  }

  async findBooking(id: string): Promise<BookingView | null> {
    const row = this.source.database.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as BookingRow | undefined;
    return row ? toView(row, this.now()) : null;
  }

  async bookingsOfTraveller(travellerId: string): Promise<BookingView[]> {
    const rows = this.source.database
      .prepare('SELECT * FROM bookings WHERE traveller_id = ? ORDER BY booked_at DESC, seq DESC')
      .all(travellerId) as BookingRow[];
    return rows.map(row => toView(row, this.now()));
  }

  async bookingsOfListing(listingId: string): Promise<BookingView[]> {
    const rows = this.source.database
      .prepare('SELECT * FROM bookings WHERE listing_id = ? ORDER BY booked_at DESC, seq DESC')
      .all(listingId) as BookingRow[];
    return rows.map(row => toView(row, this.now()));
  }

  async historyOf(bookingId: string): Promise<BookingHistoryEntry[]> {
    const booking = this.source.database
      .prepare('SELECT status, expires_at FROM bookings WHERE id = ?')
      .get(bookingId) as Pick<BookingRow, 'status' | 'expires_at'> | undefined;
    if (!booking) return [];
    const entries = (
      this.source.database
        .prepare('SELECT status, by_account, at FROM booking_history WHERE booking_id = ? ORDER BY seq')
        .all(bookingId) as { status: string; by_account: string | null; at: string }[]
    ).map(({ status, by_account, at }) => ({ status, by: by_account, at }));
    // A request past its time reads as expired at once, before the sweep writes it down (as toView).
    if (booking.status === 'requested' && booking.expires_at && booking.expires_at <= this.now().toISOString()) {
      entries.push({ status: 'expired', by: null, at: booking.expires_at });
    }
    return entries;
  }
}
