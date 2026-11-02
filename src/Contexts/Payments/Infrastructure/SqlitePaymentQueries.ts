import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { PaymentStatus, PaymentView, RefundStatus } from '@Contexts/Payments/Domain/Payment/PaymentReadModels';
import { IPaymentQueries } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentQueries';

type PaymentViewRow = {
  id: string;
  booking_id: string;
  status: PaymentStatus;
  amount: number;
  fee: number;
  action_url: string | null;
  due_by: string | null;
  refund_status: RefundStatus | null;
  refund_amount: number | null;
};

/** The payments as read models, straight from the table the payments are kept in (ADR 32). */
export class SqlitePaymentQueries implements IPaymentQueries {
  constructor(private readonly database: SqliteDatabase) {}

  async findByBooking(bookingId: string): Promise<PaymentView | null> {
    const row = this.database.connection
      .prepare(
        'SELECT id, booking_id, status, amount, fee, action_url, due_by, refund_status, refund_amount FROM payments WHERE booking_id = ?',
      )
      .get(bookingId) as PaymentViewRow | undefined;
    if (!row) return null;
    const refunded = row.refund_status === 'refunded' ? (row.refund_amount ?? row.amount) : 0;
    const view: PaymentView = {
      id: row.id,
      bookingId: row.booking_id,
      status: row.status,
      amount: row.amount,
      fee: row.fee,
      refunded,
    };
    const withDueBy = row.due_by === null ? view : { ...view, dueBy: row.due_by };
    const withRefund =
      row.refund_status === null
        ? withDueBy
        : { ...withDueBy, refund: { amount: row.refund_amount ?? row.amount, status: row.refund_status } };
    // The page to act on is in the view only while the traveller must act: otherwise the view has none (ADR 33).
    return row.status === 'requires_action' && row.action_url !== null
      ? { ...withRefund, actionUrl: row.action_url }
      : withRefund;
  }
}
