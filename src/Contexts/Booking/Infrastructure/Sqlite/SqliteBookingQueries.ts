import { IBookingQueries } from '@Contexts/Booking/Application/Ports/IBookingQueries';
import { BookingView } from '@Contexts/Booking/Application/ReadModel/BookingView';
import { BookingLine } from '@Contexts/Booking/Domain/Booking/Booking';

import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

type BookingViewRow = {
  id: string;
  listing_id: string;
  traveller_id: string;
  host_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  lines: string;
  total: number;
  cancellation_policy: string;
};

const COLUMNS = `id, listing_id, traveller_id, host_id, check_in, check_out, guests, lines, total, cancellation_policy`;

/** Bookings as a screen reads them, from the reader connection: committed rows only. Most recent first where listed. */
export class SqliteBookingQueries implements IBookingQueries {
  constructor(private readonly db: SqliteDatabase) {}

  async findView(id: string): Promise<BookingView | undefined> {
    const row = this.db.reader.prepare(`SELECT ${COLUMNS} FROM bookings WHERE id = ?`).get(id) as
      BookingViewRow | undefined;
    return row ? toView(row) : undefined;
  }

  async forTraveller(travellerId: string): Promise<BookingView[]> {
    return this.list(`WHERE traveller_id = ?`, travellerId);
  }

  async forListing(listingId: string): Promise<BookingView[]> {
    return this.list(`WHERE listing_id = ?`, listingId);
  }

  private list(where: string, key: string): BookingView[] {
    const rows = this.db.reader
      .prepare(`SELECT ${COLUMNS} FROM bookings ${where} ORDER BY created_at DESC, rowid DESC`)
      .all(key) as BookingViewRow[];
    return rows.map(toView);
  }
}

function toView(row: BookingViewRow): BookingView {
  return {
    id: row.id,
    listingId: row.listing_id,
    travellerId: row.traveller_id,
    hostId: row.host_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: Number(row.guests),
    lines: JSON.parse(row.lines) as BookingLine[],
    total: Number(row.total),
    cancellationPolicy: row.cancellation_policy,
    status: 'confirmed',
  };
}
