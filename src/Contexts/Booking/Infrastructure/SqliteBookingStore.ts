import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';

import { BookingSnapshot } from '@Contexts/Booking/Domain/Booking/Booking';
import { BookingView } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';

export type BookingRow = {
  id: string;
  quote_id: string;
  traveller_id: string;
  host_id: string;
  listing_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  lines: string;
  total: number;
  cancellation_policy: string;
  status: string;
  booked_at: string;
  idempotency_key: string | null;
  version: number;
};

/**
 * The `bookings` table, which the repository writes and the queries read; the lines are kept as JSON.
 * A traveller's key names one booking of theirs at most (UNIQUE), and `seq` orders the bookings made
 * in the same millisecond.
 */
export function bookingsTable(source: SqliteDataSource): SqliteDataSource {
  source.database.exec(`CREATE TABLE IF NOT EXISTS bookings (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    quote_id TEXT NOT NULL,
    traveller_id TEXT NOT NULL,
    host_id TEXT NOT NULL,
    listing_id TEXT NOT NULL,
    check_in TEXT NOT NULL,
    check_out TEXT NOT NULL,
    guests INTEGER NOT NULL,
    lines TEXT NOT NULL,
    total INTEGER NOT NULL,
    cancellation_policy TEXT NOT NULL,
    status TEXT NOT NULL,
    booked_at TEXT NOT NULL,
    idempotency_key TEXT,
    version INTEGER NOT NULL,
    UNIQUE (traveller_id, idempotency_key)
  )`);
  source.database.exec('CREATE INDEX IF NOT EXISTS bookings_by_traveller ON bookings (traveller_id, booked_at)');
  source.database.exec('CREATE INDEX IF NOT EXISTS bookings_by_listing ON bookings (listing_id, booked_at)');
  return source;
}

export function toSnapshot(row: BookingRow): BookingSnapshot {
  return {
    id: row.id,
    quoteId: row.quote_id,
    travellerId: row.traveller_id,
    hostId: row.host_id,
    listingId: row.listing_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    lines: JSON.parse(row.lines),
    cancellationPolicy: row.cancellation_policy,
    status: row.status as BookingSnapshot['status'],
    bookedAt: row.booked_at,
    idempotencyKey: row.idempotency_key,
    version: row.version,
  };
}

export function toView(row: BookingRow): BookingView {
  return {
    id: row.id,
    listingId: row.listing_id,
    travellerId: row.traveller_id,
    hostId: row.host_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    lines: JSON.parse(row.lines),
    total: row.total,
    cancellationPolicy: row.cancellation_policy,
    status: row.status,
  };
}
