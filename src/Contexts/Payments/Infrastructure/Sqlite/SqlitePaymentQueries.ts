import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import {
  BookingRefunds,
  IPaymentQueries,
  PaymentView,
  RefundView,
} from '@Contexts/Payments/Domain/Payment/Ports/IPaymentQueries';

/** What Payments reads of payments, from the reader connection: committed rows only. */
export class SqlitePaymentQueries implements IPaymentQueries {
  constructor(private readonly db: SqliteDatabase) {}

  async ofBooking(bookingId: string): Promise<PaymentView | undefined> {
    const row = this.db.reader
      .prepare(
        `SELECT p.id, p.booking_id, p.status, p.amount, p.fee, p.action_url,
           (SELECT r.state FROM payment_refunds r WHERE r.payment_id = p.id ORDER BY r.rowid DESC LIMIT 1) AS refund,
           (SELECT COALESCE(SUM(r.amount), 0) FROM payment_refunds r WHERE r.payment_id = p.id AND r.state = 'refunded') AS refunded,
           (p.dispute_id IS NOT NULL AND p.dispute_outcome IS NULL) AS disputed, p.dispute_outcome
         FROM payments p WHERE p.booking_id = ?`,
      )
      .get(bookingId) as
      | {
          id: string;
          booking_id: string;
          status: string;
          amount: number;
          fee: number;
          refund: string | null;
          refunded: number;
          action_url: string | null;
          disputed: number;
          dispute_outcome: 'won' | 'lost' | null;
        }
      | undefined;
    return row
      ? {
          id: row.id,
          bookingId: row.booking_id,
          status: row.status,
          amount: Number(row.amount),
          fee: Number(row.fee),
          refund: row.refund,
          refunded: Number(row.refunded),
          actionUrl: row.action_url,
          disputed: Boolean(row.disputed),
          disputeOutcome: row.dispute_outcome,
        }
      : undefined;
  }

  async refundsOfBooking(bookingId: string): Promise<BookingRefunds | undefined> {
    const payment = this.db.reader
      .prepare('SELECT id, listing_id, traveller_id FROM payments WHERE booking_id = ?')
      .get(bookingId) as { id: string; listing_id: string; traveller_id: string } | undefined;
    if (!payment) return undefined;

    const rows = this.db.reader
      .prepare(
        'SELECT id, amount, reason, by_account, state, at FROM payment_refunds WHERE payment_id = ? ORDER BY rowid ASC',
      )
      .all(payment.id) as {
      id: string;
      amount: number;
      reason: string;
      by_account: string | null;
      state: string;
      at: string;
    }[];
    const refunds: RefundView[] = rows.map(row => ({
      id: row.id,
      amount: Number(row.amount),
      reason: row.reason,
      by: row.by_account,
      status: row.state,
      at: row.at,
    }));
    return { travellerId: payment.traveller_id, listingId: payment.listing_id, refunds };
  }
}
