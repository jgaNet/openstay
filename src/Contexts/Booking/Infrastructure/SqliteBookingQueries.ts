import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';

import { BookingView, IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { BookingRow, bookingsTable, toView } from '@Contexts/Booking/Infrastructure/SqliteBookingStore';

/** The bookings as screens read them, from the table the repository writes; the most recent first. */
export class SqliteBookingQueries implements IBookingQueries {
  constructor(
    private readonly source: SqliteDataSource,
    private readonly now: () => Date = () => new Date(),
  ) {
    bookingsTable(source);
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
}
