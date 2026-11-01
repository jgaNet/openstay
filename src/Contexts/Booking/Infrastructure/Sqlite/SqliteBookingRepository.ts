import { IResult, Result } from '@Architecture/Domain';

import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { Booking, BookingLine, BookingSnapshot } from '@Contexts/Booking/Domain/Booking/Booking';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';

type BookingRow = {
  id: string;
  quote_id: string;
  listing_id: string;
  host_id: string;
  traveller_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  lines: string;
  total: number;
  cancellation_policy: string;
  idempotency_key: string | null;
  created_at: string;
};

/** Bookings in the application's database. A booking is added once; the key lookup reads what the writer has. */
export class SqliteBookingRepository implements IBookingRepository {
  constructor(private readonly db: SqliteDatabase) {}

  async findByIdempotencyKey(travellerId: string, key: string): Promise<Booking | undefined> {
    const row = this.db.writer
      .prepare(
        `SELECT id, quote_id, listing_id, host_id, traveller_id, check_in, check_out, guests, lines, total,
           cancellation_policy, idempotency_key, created_at
         FROM bookings WHERE traveller_id = ? AND idempotency_key = ?`,
      )
      .get(travellerId, key) as BookingRow | undefined;
    return row ? Booking.fromSnapshot(toSnapshot(row)) : undefined;
  }

  async save(booking: Booking): Promise<IResult<unknown>> {
    const s = booking.toSnapshot();
    try {
      this.db.writer
        .prepare(
          `INSERT INTO bookings (id, quote_id, listing_id, host_id, traveller_id, check_in, check_out, guests, lines,
             total, cancellation_policy, idempotency_key, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?)`,
        )
        .run(
          s.id,
          s.quoteId,
          s.listingId,
          s.hostId,
          s.travellerId,
          s.checkIn,
          s.checkOut,
          s.guests,
          JSON.stringify(s.lines),
          s.total,
          s.cancellationPolicy,
          s.idempotencyKey ?? null,
          s.createdAt,
        );
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}

function toSnapshot(row: BookingRow): BookingSnapshot {
  return {
    id: row.id,
    quoteId: row.quote_id,
    listingId: row.listing_id,
    hostId: row.host_id,
    travellerId: row.traveller_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: Number(row.guests),
    lines: JSON.parse(row.lines) as BookingLine[],
    total: Number(row.total),
    cancellationPolicy: row.cancellation_policy,
    idempotencyKey: row.idempotency_key ?? undefined,
    createdAt: row.created_at,
    version: 0,
  };
}
