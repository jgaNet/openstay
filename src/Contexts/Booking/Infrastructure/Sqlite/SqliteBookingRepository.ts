import { ConcurrencyConflictException, Id, IResult, Result } from '@Architecture/Domain';

import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { Booking, BookingLine, BookingSnapshot } from '@Contexts/Booking/Domain/Booking/Booking';
import { BookingStep } from '@Contexts/Booking/Domain/Booking/BookingHistory';
import { BookingStatus } from '@Contexts/Booking/Domain/Booking/BookingStatus';
import { CancelledBy } from '@Contexts/Booking/Domain/Booking/Refund';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { insertSteps, stepsOf } from '@Contexts/Booking/Infrastructure/Sqlite/bookingHistory';
import { conditionsOf, insertConditions } from '@Contexts/Booking/Infrastructure/Sqlite/bookingConditions';
import { ConditionsVersionSnapshot } from '@Contexts/Booking/Domain/Booking/ConditionsVersion';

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
  house_pets: number;
  house_smoking: number;
  house_events: number;
  house_check_in_from: string;
  house_check_out_before: string;
  idempotency_key: string | null;
  status: string;
  expires_at: string | null;
  cancelled_by: string | null;
  cancelled_at: string | null;
  refundable: number | null;
  created_at: string;
  version: number;
  paid_at: string | null;
  payment_due_by: string | null;
};

const COLUMNS = `id, quote_id, listing_id, host_id, traveller_id, check_in, check_out, guests, lines, total,
  cancellation_policy, house_pets, house_smoking, house_events, house_check_in_from, house_check_out_before,
  idempotency_key, status, expires_at, cancelled_by, cancelled_at, refundable, created_at, version, paid_at, payment_due_by`;

/**
 * Bookings in the application's database. A booking is added once and then changed by its host's decision or its expiry;
 * each write is `UPDATE ... WHERE version = ?`, so a second writer on the same version is a conflict, never a lost change.
 */
export class SqliteBookingRepository implements IBookingRepository {
  constructor(private readonly db: SqliteDatabase) {}

  async findById(id: Id): Promise<Booking | undefined> {
    const row = this.db.writer.prepare(`SELECT ${COLUMNS} FROM bookings WHERE id = ?`).get(id.value) as
      BookingRow | undefined;
    return row ? this.rehydrate(row) : undefined;
  }

  async findByIdempotencyKey(travellerId: string, key: string): Promise<Booking | undefined> {
    const row = this.db.writer
      .prepare(`SELECT ${COLUMNS} FROM bookings WHERE traveller_id = ? AND idempotency_key = ?`)
      .get(travellerId, key) as BookingRow | undefined;
    return row ? this.rehydrate(row) : undefined;
  }

  async findRequestsDueBy(at: Date): Promise<Booking[]> {
    const rows = this.db.writer
      .prepare(
        `SELECT ${COLUMNS} FROM bookings WHERE status = ? AND expires_at <= ? ORDER BY expires_at ASC, rowid ASC`,
      )
      .all(BookingStatus.REQUESTED, at.toISOString()) as BookingRow[];
    return rows.map(row => this.rehydrate(row));
  }

  async findUnpaidDueBy(at: Date): Promise<Booking[]> {
    const rows = this.db.writer
      .prepare(
        `SELECT ${COLUMNS} FROM bookings
         WHERE status = ? AND paid_at IS NULL AND payment_due_by <= ? ORDER BY payment_due_by ASC, rowid ASC`,
      )
      .all(BookingStatus.CONFIRMED, at.toISOString()) as BookingRow[];
    return rows.map(row => this.rehydrate(row));
  }

  /** The booking as its row and its history say it stands. */
  private rehydrate(row: BookingRow): Booking {
    return Booking.fromSnapshot(toSnapshot(row, stepsOf(this.db.writer, row), conditionsOf(this.db.writer, row)));
  }

  async save(booking: Booking): Promise<IResult<unknown>> {
    const s = booking.toSnapshot();
    try {
      if (s.version === 0) {
        this.db.writer
          .prepare(
            `INSERT INTO bookings (id, quote_id, listing_id, host_id, traveller_id, check_in, check_out, guests, lines,
               total, cancellation_policy, house_pets, house_smoking, house_events, house_check_in_from,
               house_check_out_before, idempotency_key, status, expires_at, created_at, version, paid_at, payment_due_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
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
            s.houseRules.pets ? 1 : 0,
            s.houseRules.smoking ? 1 : 0,
            s.houseRules.events ? 1 : 0,
            s.houseRules.checkInFrom,
            s.houseRules.checkOutBefore,
            s.idempotencyKey ?? null,
            s.status,
            s.expiresAt ?? null,
            s.createdAt,
            s.paidAt ?? null,
            s.paymentDueBy ?? null,
          );
        insertSteps(this.db.writer, s.id, s.history);
        insertConditions(this.db.writer, s.id, s.conditions);
        return Result.ok();
      }

      const { changes } = this.db.writer
        .prepare(
          `UPDATE bookings SET check_in = ?, check_out = ?, lines = ?, total = ?, status = ?, cancelled_by = ?,
             cancelled_at = ?, refundable = ?, paid_at = ?, payment_due_by = ?, version = ?
           WHERE id = ? AND version = ?`,
        )
        .run(
          s.checkIn,
          s.checkOut,
          JSON.stringify(s.lines),
          s.total,
          s.status,
          s.cancelledBy ?? null,
          s.cancelledAt ?? null,
          s.refundable ?? null,
          s.paidAt ?? null,
          s.paymentDueBy ?? null,
          s.version + 1,
          s.id,
          s.version,
        );
      if (Number(changes) === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Booking', 'The booking changed since it was read', { id: s.id }),
        );
      }
      insertSteps(this.db.writer, s.id, s.history);
      insertConditions(this.db.writer, s.id, s.conditions);
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}

function toSnapshot(row: BookingRow, history: BookingStep[], conditions: ConditionsVersionSnapshot[]): BookingSnapshot {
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
    houseRules: {
      pets: Number(row.house_pets) === 1,
      smoking: Number(row.house_smoking) === 1,
      events: Number(row.house_events) === 1,
      checkInFrom: row.house_check_in_from,
      checkOutBefore: row.house_check_out_before,
    },
    idempotencyKey: row.idempotency_key ?? undefined,
    status: row.status as BookingStatus,
    expiresAt: row.expires_at ?? undefined,
    cancelledBy: (row.cancelled_by ?? undefined) as CancelledBy | undefined,
    cancelledAt: row.cancelled_at ?? undefined,
    refundable: row.refundable === null ? undefined : Number(row.refundable),
    paidAt: row.paid_at ?? undefined,
    paymentDueBy: row.payment_due_by ?? undefined,
    createdAt: row.created_at,
    history: history.map(step => ({ status: step.status, by: step.by, at: step.at.toISOString() })),
    conditions,
    version: Number(row.version),
  };
}
