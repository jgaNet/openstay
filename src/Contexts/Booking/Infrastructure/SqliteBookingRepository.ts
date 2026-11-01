import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';
import { SqliteUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/SqliteUnitOfWork';

import { Booking } from '@Contexts/Booking/Domain/Booking/Booking';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { BookingRow, bookingHistoryTable, toSnapshot } from '@Contexts/Booking/Infrastructure/SqliteBookingStore';

/**
 * The bookings in SQLite (ADR 2). A save joins the unit of work's transaction — the one its calendar
 * is saved in — and an INSERT the keys refuse, or an UPDATE ... WHERE version = ? that changes no row,
 * throws at commit, so neither is stored. The changes of its state since it was read are appended to
 * its history in the same transaction, so the history never says what the state does not.
 */
export class SqliteBookingRepository implements IBookingRepository {
  constructor(private readonly source: SqliteDataSource) {
    bookingHistoryTable(source);
  }

  async findByIdempotencyKey(travellerId: string, key: string): Promise<Booking | null> {
    const row = this.source.database
      .prepare('SELECT * FROM bookings WHERE traveller_id = ? AND idempotency_key = ?')
      .get(travellerId, key) as BookingRow | undefined;
    return row ? Booking.fromSnapshot(toSnapshot(row)) : null;
  }

  async findById(id: string): Promise<Booking | null> {
    const row = this.source.database.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as BookingRow | undefined;
    return row ? Booking.fromSnapshot(toSnapshot(row)) : null;
  }

  async requestsExpiredAt(now: Date): Promise<Booking[]> {
    const rows = this.source.database
      .prepare("SELECT * FROM bookings WHERE status = 'requested' AND expires_at <= ? ORDER BY expires_at, seq")
      .all(now.toISOString()) as BookingRow[];
    return rows.map(row => Booking.fromSnapshot(toSnapshot(row)));
  }

  async save(booking: Booking): Promise<IResult<void>> {
    const s = booking.toSnapshot();
    const changes = booking.changes;
    const writeHistory = () =>
      SqliteUnitOfWork.write(this.source, database => {
        const insert = database.prepare(
          'INSERT INTO booking_history (booking_id, status, by_account, at) VALUES (?, ?, ?, ?)',
        );
        for (const { status, by, at } of changes) insert.run(s.id, status, by, at);
      });
    const stored = this.source.database.prepare('SELECT version FROM bookings WHERE id = ?').get(s.id) as
      { version: number } | undefined;
    if ((stored?.version ?? 0) !== s.version) {
      return Result.fail(
        new ConcurrencyConflictException('Booking', 'The booking changed since it was read', { id: s.id }),
      );
    }
    if (stored) {
      SqliteUnitOfWork.write(this.source, database => {
        const changes = database
          .prepare(
            `UPDATE bookings SET status = ?, cancelled_by = ?, cancelled_at = ?, refundable = ?, refund_status = ?,
               version = ? WHERE id = ? AND version = ?`,
          )
          .run(
            s.status,
            s.cancellation?.by ?? null,
            s.cancellation?.at ?? null,
            s.cancellation?.refundable ?? null,
            s.refund?.status ?? null,
            s.version + 1,
            s.id,
            s.version,
          ).changes;
        if (changes !== 1) throw new Error(`Booking ${s.id} changed since it was read`);
      });
      writeHistory();
      return Result.ok();
    }
    SqliteUnitOfWork.write(this.source, database => {
      database
        .prepare(
          `INSERT INTO bookings (id, quote_id, traveller_id, host_id, listing_id, check_in, check_out, guests,
             lines, total, cancellation_policy, status, booked_at, expires_at, idempotency_key, version)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
          s.expiresAt,
          s.idempotencyKey,
          s.version + 1,
        );
    });
    writeHistory();
    return Result.ok();
  }
}
