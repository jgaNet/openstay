import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { Booking, BookingSnapshot } from '@Contexts/Booking/Domain/Booking/Booking';
import { BookingStatus } from '@Contexts/Booking/Domain/Booking/BookingReadModels';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { QuoteLine } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

/**
 * One row a booking, its lines kept as the quote showed them. The traveller's key is unique for the traveller, so that
 * of two requests with one key, on any server sharing the file, only one booking is ever made.
 */
export const BOOKINGS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS bookings (
    id TEXT NOT NULL PRIMARY KEY,
    listing_id TEXT NOT NULL,
    traveller_id TEXT NOT NULL,
    host_id TEXT NOT NULL,
    check_in TEXT NOT NULL,
    check_out TEXT NOT NULL,
    guests INTEGER NOT NULL,
    cancellation_policy TEXT NOT NULL,
    lines_json TEXT NOT NULL,
    idempotency_key TEXT,
    made_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'confirmed',
    expires_at TEXT,
    version INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS bookings_traveller_key ON bookings (traveller_id, idempotency_key);
  CREATE INDEX IF NOT EXISTS bookings_by_traveller ON bookings (traveller_id);
  CREATE INDEX IF NOT EXISTS bookings_by_listing ON bookings (listing_id);
`;

/** The status and the expiry came after the first bookings, all of which were confirmed at once: they get that status and no expiry. */
const STATUS_COLUMNS = `
  ALTER TABLE bookings ADD COLUMN status TEXT NOT NULL DEFAULT 'confirmed';
  ALTER TABLE bookings ADD COLUMN expires_at TEXT;
`;

/** The cancellation came last: a booking made before it has none, and is not cancelled. */
const CANCELLATION_COLUMNS = `
  ALTER TABLE bookings ADD COLUMN cancelled_by TEXT;
  ALTER TABLE bookings ADD COLUMN cancelled_at TEXT;
  ALTER TABLE bookings ADD COLUMN refundable INTEGER;
`;

/** The sweep looks for the requests still waiting, by when they expire: an index on the two. */
const WAITING_INDEX = `CREATE INDEX IF NOT EXISTS bookings_waiting ON bookings (status, expires_at);`;

export type BookingRow = {
  id: string;
  listing_id: string;
  traveller_id: string;
  host_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  cancellation_policy: string;
  lines_json: string;
  idempotency_key: string | null;
  made_at: string;
  status: BookingStatus;
  expires_at: string | null;
  cancelled_by: 'traveller' | 'host' | null;
  cancelled_at: string | null;
  refundable: number | null;
  version: number;
};

/**
 * The bookings in the database. A booking is written when it is made, at version 0 and stored at 1; each decision after
 * that is stored at the version it was read at plus one, and only if the row is still at that version. A key the
 * traveller already booked with is a conflict, re-decided from a fresh read as the booking that key made.
 */
export class SqliteBookings implements IBookingRepository {
  constructor(private readonly database: SqliteDatabase) {
    const { connection } = database;
    connection.exec(BOOKINGS_SCHEMA);
    const columns = (connection.prepare('PRAGMA table_info(bookings)').all() as { name: string }[]).map(c => c.name);
    if (!columns.includes('status')) connection.exec(STATUS_COLUMNS);
    if (!columns.includes('cancelled_by')) connection.exec(CANCELLATION_COLUMNS);
    connection.exec(WAITING_INDEX);
  }

  async findById(id: string): Promise<Booking | null> {
    const row = this.database.connection.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as
      BookingRow | undefined;
    return row ? Booking.fromSnapshot(toSnapshot(row)) : null;
  }

  async findByTravellerAndKey(travellerId: string, key: string): Promise<Booking | null> {
    const row = this.database.connection
      .prepare('SELECT * FROM bookings WHERE traveller_id = ? AND idempotency_key = ?')
      .get(travellerId, key) as BookingRow | undefined;
    return row ? Booking.fromSnapshot(toSnapshot(row)) : null;
  }

  async findRequestsPastTime(at: Date, limit: number): Promise<Booking[]> {
    const rows = this.database.connection
      .prepare(
        `SELECT * FROM bookings
          WHERE status = 'requested' AND expires_at <= ?
          ORDER BY expires_at ASC, rowid ASC
          LIMIT ?`,
      )
      .all(at.toISOString(), limit) as BookingRow[];
    return rows.map(row => Booking.fromSnapshot(toSnapshot(row)));
  }

  async save(booking: Booking): Promise<IResult<undefined>> {
    const { connection } = this.database;
    const s = booking.toSnapshot();
    const conflict = (message: string) =>
      Result.fail(new ConcurrencyConflictException('Booking', message, { id: s.id }));

    if (booking.version === 0) {
      try {
        connection
          .prepare(
            'INSERT INTO bookings (id, listing_id, traveller_id, host_id, check_in, check_out, guests, cancellation_policy, lines_json, idempotency_key, made_at, status, expires_at, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)',
          )
          .run(
            s.id,
            s.listingId,
            s.travellerId,
            s.hostId,
            s.checkIn,
            s.checkOut,
            s.guests,
            s.cancellationPolicy,
            JSON.stringify(s.lines),
            s.idempotencyKey,
            s.madeAt,
            s.status,
            s.expiresAt,
          );
      } catch (error) {
        if (error instanceof Error && /UNIQUE constraint failed/.test(error.message)) {
          return conflict('The traveller already booked with this key');
        }
        throw error;
      }
      return Result.ok();
    }

    const { changes } = connection
      .prepare(
        `UPDATE bookings
            SET status = ?, expires_at = ?, cancelled_by = ?, cancelled_at = ?, refundable = ?, version = ?
          WHERE id = ? AND version = ?`,
      )
      .run(
        s.status,
        s.expiresAt,
        s.cancellation?.by ?? null,
        s.cancellation?.at ?? null,
        s.cancellation?.refundable ?? null,
        booking.version + 1,
        s.id,
        booking.version,
      );
    if (changes === 0) return conflict('The booking changed since it was read');
    return Result.ok();
  }
}

function toSnapshot(row: BookingRow): BookingSnapshot {
  return {
    id: row.id,
    listingId: row.listing_id,
    travellerId: row.traveller_id,
    hostId: row.host_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    cancellationPolicy: row.cancellation_policy,
    lines: JSON.parse(row.lines_json) as QuoteLine[],
    idempotencyKey: row.idempotency_key,
    madeAt: row.made_at,
    status: row.status,
    expiresAt: row.expires_at,
    cancellation:
      row.cancelled_by === null || row.cancelled_at === null || row.refundable === null
        ? null
        : { by: row.cancelled_by, at: row.cancelled_at, refundable: row.refundable },
    version: row.version,
  };
}
