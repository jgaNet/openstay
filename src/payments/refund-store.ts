import type { DatabaseSync } from 'node:sqlite';
import type { ProviderRefund } from './payment-provider';

/** A payment that succeeded for a lapsed booking, and so is owed back in full, and has no refund yet. */
export interface PaymentToRefund {
  readonly paymentId: string;
  readonly bookingId: string;
  readonly amount: number;
}

/** A refund the provider accepted, as it was kept. */
export interface KeptRefund extends ProviderRefund {
  readonly paymentId: string;
  readonly bookingId: string;
  readonly amount: number;
  readonly createdAt: string;
}

/** Reads and writes refunds in the database. */
export class RefundStore {
  constructor(private readonly db: DatabaseSync) {}

  /**
   * The payments owed back: those that succeeded for a booking that lapsed, and that have no refund kept yet, the oldest
   * first.
   */
  due(): PaymentToRefund[] {
    const rows = this.db
      .prepare(
        `SELECT payments.id AS payment_id, payments.booking_id, payments.amount FROM payments
         JOIN bookings ON bookings.id = payments.booking_id
         WHERE payments.status = 'succeeded' AND bookings.status = 'lapsed'
           AND NOT EXISTS (SELECT 1 FROM refunds WHERE refunds.payment_id = payments.id)
         ORDER BY payments.rowid`,
      )
      .all() as unknown as { payment_id: string; booking_id: string; amount: number }[];
    return rows.map(row => ({ paymentId: row.payment_id, bookingId: row.booking_id, amount: row.amount }));
  }

  /** Keeps a refund the provider accepted. A payment already refunded keeps its refund: the first one stands. */
  keep(refund: KeptRefund): void {
    this.db
      .prepare(
        'INSERT OR IGNORE INTO refunds (id, payment_id, booking_id, amount, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(refund.id, refund.paymentId, refund.bookingId, refund.amount, refund.status, refund.createdAt);
  }
}
