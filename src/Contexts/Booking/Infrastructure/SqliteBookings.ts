import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { Booking, BookingSnapshot } from '@Contexts/Booking/Domain/Booking/Booking';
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
    version INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS bookings_traveller_key ON bookings (traveller_id, idempotency_key);
  CREATE INDEX IF NOT EXISTS bookings_by_traveller ON bookings (traveller_id);
  CREATE INDEX IF NOT EXISTS bookings_by_listing ON bookings (listing_id);
`;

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
  version: number;
};

/**
 * The bookings in the database. A booking is written once, when it is made: its version is 0 until then, and it is
 * stored at 1. A key the traveller already booked with is a conflict, re-decided from a fresh read as the booking
 * that key made.
 */
export class SqliteBookings implements IBookingRepository {
  constructor(private readonly database: SqliteDatabase) {
    database.connection.exec(BOOKINGS_SCHEMA);
  }

  async findByTravellerAndKey(travellerId: string, key: string): Promise<Booking | null> {
    const row = this.database.connection
      .prepare('SELECT * FROM bookings WHERE traveller_id = ? AND idempotency_key = ?')
      .get(travellerId, key) as BookingRow | undefined;
    return row ? Booking.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(booking: Booking): Promise<IResult<undefined>> {
    const s = booking.toSnapshot();
    const conflict = (message: string) =>
      Result.fail(new ConcurrencyConflictException('Booking', message, { id: s.id }));
    if (booking.version !== 0) return conflict('A booking is never changed once made');

    try {
      this.database.connection
        .prepare(
          'INSERT INTO bookings (id, listing_id, traveller_id, host_id, check_in, check_out, guests, cancellation_policy, lines_json, idempotency_key, made_at, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)',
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
        );
    } catch (error) {
      if (error instanceof Error && /UNIQUE constraint failed/.test(error.message)) {
        return conflict('The traveller already booked with this key');
      }
      throw error;
    }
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
    version: row.version,
  };
}
