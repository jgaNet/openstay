import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { PaymentStatus, PaymentView } from '@Contexts/Payments/Domain/Payment/PaymentReadModels';
import { IPaymentQueries } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentQueries';

type PaymentViewRow = {
  id: string;
  booking_id: string;
  status: PaymentStatus;
  amount: number;
  fee: number;
  action_url: string | null;
  due_by: string | null;
};

/** The payments as read models, straight from the table the payments are kept in (ADR 32). */
export class SqlitePaymentQueries implements IPaymentQueries {
  constructor(private readonly database: SqliteDatabase) {}

  async findByBooking(bookingId: string): Promise<PaymentView | null> {
    const row = this.database.connection
      .prepare('SELECT id, booking_id, status, amount, fee, action_url, due_by FROM payments WHERE booking_id = ?')
      .get(bookingId) as PaymentViewRow | undefined;
    if (!row) return null;
    const view: PaymentView = {
      id: row.id,
      bookingId: row.booking_id,
      status: row.status,
      amount: row.amount,
      fee: row.fee,
    };
    const withDueBy = row.due_by === null ? view : { ...view, dueBy: row.due_by };
    // The page to act on is in the view only while the traveller must act: otherwise the view has none (ADR 33).
    return row.status === 'requires_action' && row.action_url !== null
      ? { ...withDueBy, actionUrl: row.action_url }
      : withDueBy;
  }
}
