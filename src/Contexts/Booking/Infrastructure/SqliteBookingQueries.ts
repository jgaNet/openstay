import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { statusAt } from '@Contexts/Booking/Domain/Booking/Booking';
import { BookingView } from '@Contexts/Booking/Domain/Booking/BookingReadModels';
import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { QuoteLine, totalOf } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

import { BookingRow } from './SqliteBookings';

/** The bookings' read models, read from the table the bookings are written to. Created by SqliteBookings. */
export class SqliteBookingQueries implements IBookingQueries {
  constructor(private readonly database: SqliteDatabase) {}

  async findView(id: string): Promise<BookingView | null> {
    const row = this.database.connection.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as
      BookingRow | undefined;
    return row ? toView(row) : null;
  }

  async findByTraveller(travellerId: string): Promise<BookingView[]> {
    return this.list('traveller_id', travellerId);
  }

  async findByListing(listingId: string): Promise<BookingView[]> {
    return this.list('listing_id', listingId);
  }

  /** The most recently made first; two made at one instant, the one stored later first. */
  private list(column: 'traveller_id' | 'listing_id', value: string): BookingView[] {
    const rows = this.database.connection
      .prepare(`SELECT * FROM bookings WHERE ${column} = ? ORDER BY made_at DESC, rowid DESC`)
      .all(value) as BookingRow[];
    return rows.map(row => toView(row));
  }
}

/** The view reads the status at the moment it is read: a request past its time reads as expired. */
function toView(row: BookingRow, at: Date = new Date()): BookingView {
  const lines = JSON.parse(row.lines_json) as QuoteLine[];
  const status = statusAt(row.status, row.expires_at, at);
  return {
    id: row.id,
    listingId: row.listing_id,
    travellerId: row.traveller_id,
    hostId: row.host_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    lines,
    total: totalOf(lines),
    cancellationPolicy: row.cancellation_policy,
    status,
    ...(status === 'requested' && row.expires_at ? { expiresAt: row.expires_at } : {}),
    ...(status === 'cancelled' && row.cancelled_by && row.cancelled_at && row.refundable !== null
      ? {
          cancellation: { by: row.cancelled_by, at: row.cancelled_at, refundable: row.refundable },
          refund: { amount: row.refundable, status: 'owed' as const },
        }
      : {}),
  };
}
