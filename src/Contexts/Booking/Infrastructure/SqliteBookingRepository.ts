import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';
import { SqliteUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/SqliteUnitOfWork';

import { Booking } from '@Contexts/Booking/Domain/Booking/Booking';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { BookingRow, bookingsTable, toSnapshot } from '@Contexts/Booking/Infrastructure/SqliteBookingStore';

/**
 * The bookings in SQLite (ADR 2). A booking is written once: a save joins the unit of work's
 * transaction — the one its calendar is saved in — and an INSERT the keys refuse throws at commit,
 * so neither is stored.
 */
export class SqliteBookingRepository implements IBookingRepository {
  constructor(private readonly source: SqliteDataSource) {
    bookingsTable(source);
  }

  async findByIdempotencyKey(travellerId: string, key: string): Promise<Booking | null> {
    const row = this.source.database
      .prepare('SELECT * FROM bookings WHERE traveller_id = ? AND idempotency_key = ?')
      .get(travellerId, key) as BookingRow | undefined;
    return row ? Booking.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(booking: Booking): Promise<IResult<void>> {
    const s = booking.toSnapshot();
    const stored = this.source.database.prepare('SELECT version FROM bookings WHERE id = ?').get(s.id);
    if (stored || s.version !== 0) {
      return Result.fail(new ConcurrencyConflictException('Booking', 'A booking is written once', { id: s.id }));
    }
    SqliteUnitOfWork.write(this.source, database => {
      database
        .prepare(
          `INSERT INTO bookings (id, quote_id, traveller_id, host_id, listing_id, check_in, check_out, guests,
             lines, total, cancellation_policy, status, booked_at, idempotency_key, version)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          s.id,
          s.quoteId,
          s.travellerId,
          s.hostId,
          s.listingId,
          s.checkIn,
          s.checkOut,
          s.guests,
          JSON.stringify(s.lines),
          booking.total,
          s.cancellationPolicy,
          s.status,
          s.bookedAt,
          s.idempotencyKey,
          s.version + 1,
        );
    });
    return Result.ok();
  }
}
