import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';

import { BookingSnapshot, Cancellation, Refund } from '@Contexts/Booking/Domain/Booking/Booking';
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
  expires_at: string | null;
  idempotency_key: string | null;
  cancelled_by: string | null;
  cancelled_at: string | null;
  refundable: number | null;
  refund_status: string | null;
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
    expires_at TEXT,
    idempotency_key TEXT,
    cancelled_by TEXT,
    cancelled_at TEXT,
    refundable INTEGER,
    refund_status TEXT,
    version INTEGER NOT NULL,
    UNIQUE (traveller_id, idempotency_key)
  )`);
  // A file written before requests: every booking it holds was confirmed at once.
  const columns = source.database.prepare('PRAGMA table_info(bookings)').all() as { name: string }[];
  if (!columns.some(({ name }) => name === 'expires_at')) {
    source.database.exec('ALTER TABLE bookings ADD COLUMN expires_at TEXT');
  }
  // A file written before cancellations: no booking it holds was cancelled.
  for (const [column, type] of [
    ['cancelled_by', 'TEXT'],
    ['cancelled_at', 'TEXT'],
    ['refundable', 'INTEGER'],
    ['refund_status', 'TEXT'],
  ]) {
    if (!columns.some(({ name }) => name === column)) {
      source.database.exec(`ALTER TABLE bookings ADD COLUMN ${column} ${type}`);
    }
  }
  source.database.exec('CREATE INDEX IF NOT EXISTS bookings_waiting ON bookings (status, expires_at)');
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
    expiresAt: row.expires_at,
    idempotencyKey: row.idempotency_key,
    cancellation: row.cancelled_by
      ? { by: row.cancelled_by as Cancellation['by'], at: row.cancelled_at!, refundable: row.refundable! }
      : null,
    refund: row.refund_status ? { amount: row.refundable!, status: row.refund_status as Refund['status'] } : null,
    version: row.version,
  };
}

/**
 * The booking as a screen reads it at that time: a request whose time has passed reads as expired
 * whether or not the sweep has written it down yet, and only a request still waiting shows `expiresAt`;
 * only a cancelled booking shows its `cancellation` and its `refund`.
 */
export function toView(row: BookingRow, now: Date): BookingView {
  const waiting = row.status === 'requested' && !!row.expires_at && now.toISOString() < row.expires_at;
  const status = row.status === 'requested' && !waiting ? 'expired' : row.status;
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
    status,
    ...(waiting ? { expiresAt: row.expires_at! } : {}),
    ...(row.cancelled_by
      ? {
          cancellation: { by: row.cancelled_by, at: row.cancelled_at!, refundable: row.refundable! },
          refund: { amount: row.refundable!, status: row.refund_status! },
        }
      : {}),
  };
}
