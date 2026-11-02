import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { IPaymentQueries, PaymentView } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentQueries';

/** What Payments reads of payments, from the reader connection: committed rows only. */
export class SqlitePaymentQueries implements IPaymentQueries {
  constructor(private readonly db: SqliteDatabase) {}

  async ofBooking(bookingId: string): Promise<PaymentView | undefined> {
    const row = this.db.reader
      .prepare(
        'SELECT id, booking_id, status, amount, fee, action_url, refund, refunded FROM payments WHERE booking_id = ?',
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
        }
      : undefined;
  }
}
