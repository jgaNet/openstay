import type { DatabaseSync } from 'node:sqlite';

/** A payment that is owed money back now, and how much: more than 0, and no refund of it is pending. */
export interface OwedRefund {
  readonly paymentId: string;
  readonly bookingId: string;
  /** What to ask the provider to refund, in cents. */
  readonly amount: number;
  /** How many refunds the payment has had, the failed ones too. Each ask after a failure is made with a key of its own. */
  readonly attempts: number;
}

/** A refund the provider accepted, as it is kept: `pending` until the provider says otherwise. */
export interface KeptRefund {
  readonly id: string;
  readonly paymentId: string;
  readonly bookingId: string;
  readonly amount: number;
  readonly createdAt: string;
}

/** What the refunds of a booking stand at: what the provider says is refunded, and what is still pending at it. */
export interface RefundTotals {
  readonly refunded: number;
  readonly pending: number;
}

interface OwedRow {
  payment_id: string;
  booking_id: string;
  amount: number;
  booking_status: 'lapsed' | 'cancelled';
  refundable: number | null;
  refunded: number;
  pending: number;
  attempts: number;
}

/** Reads and writes refunds in the database. */
export class RefundStore {
  constructor(private readonly db: DatabaseSync) {}

  /**
   * The payments owed money back, the oldest first. A payment that succeeded for a lapsed booking is owed all of it; one
   * that succeeded for a cancelled booking is owed its refundable amount, or what is left of it. Either is less what the
   * provider has refunded already. A payment with a refund pending is left alone until the provider says how it went.
   */
  owed(): OwedRefund[] {
    const rows = this.db
      .prepare(
        `SELECT payments.id AS payment_id, payments.booking_id, payments.amount, bookings.status AS booking_status,
           bookings.refundable,
           COALESCE((SELECT SUM(refunds.amount) FROM refunds
             WHERE refunds.payment_id = payments.id AND refunds.status = 'succeeded'), 0) AS refunded,
           EXISTS (SELECT 1 FROM refunds WHERE refunds.payment_id = payments.id AND refunds.status = 'pending') AS pending,
           (SELECT COUNT(*) FROM refunds WHERE refunds.payment_id = payments.id) AS attempts
         FROM payments
         JOIN bookings ON bookings.id = payments.booking_id
         WHERE payments.status = 'succeeded' AND bookings.status IN ('lapsed', 'cancelled')
         ORDER BY payments.rowid`,
      )
      .all() as unknown as OwedRow[];
    const owed: OwedRefund[] = [];
    for (const row of rows) {
      if (row.pending !== 0) {
        continue;
      }
      const due = row.booking_status === 'lapsed' ? row.amount : Math.min(row.refundable ?? 0, row.amount);
      const amount = due - row.refunded;
      if (amount > 0) {
        owed.push({ paymentId: row.payment_id, bookingId: row.booking_id, amount, attempts: row.attempts });
      }
    }
    return owed;
  }

  /** Keeps a refund the provider accepted, as `pending`. Keeping one already kept changes nothing. */
  keep(refund: KeptRefund): void {
    this.db
      .prepare(
        "INSERT OR IGNORE INTO refunds (id, payment_id, booking_id, amount, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)",
      )
      .run(refund.id, refund.paymentId, refund.bookingId, refund.amount, refund.createdAt);
  }

  /**
   * The provider says the refund succeeded. Success is final for a refund, and a failed one may still succeed. An unknown
   * refund changes nothing.
   */
  markSucceeded(id: string): void {
    this.db.prepare("UPDATE refunds SET status = 'succeeded' WHERE id = ? AND status != 'succeeded'").run(id);
  }

  /**
   * The provider says the refund failed. Only a pending refund can fail: a succeeded one stays refunded. An unknown refund
   * changes nothing.
   */
  markFailed(id: string): void {
    this.db.prepare("UPDATE refunds SET status = 'failed' WHERE id = ? AND status = 'pending'").run(id);
  }

  /** What the refunds of the booking `bookingId` stand at. */
  totals(bookingId: string): RefundTotals {
    const row = this.db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN status = 'succeeded' THEN amount END), 0) AS refunded,
           COALESCE(SUM(CASE WHEN status = 'pending' THEN amount END), 0) AS pending
         FROM refunds WHERE booking_id = ?`,
      )
      .get(bookingId) as unknown as { refunded: number; pending: number };
    return { refunded: row.refunded, pending: row.pending };
  }
}
