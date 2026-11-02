import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { PaymentStatus, PaymentView } from '@Contexts/Payments/Domain/Payment/PaymentReadModels';
import { IPaymentQueries } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentQueries';

type PaymentViewRow = {
  id: string;
  booking_id: string;
  status: PaymentStatus;
  amount: number;
  fee: number;
};

/** The payments as read models, straight from the table the payments are kept in (ADR 32). */
export class SqlitePaymentQueries implements IPaymentQueries {
  constructor(private readonly database: SqliteDatabase) {}

  async findByBooking(bookingId: string): Promise<PaymentView | null> {
    const row = this.database.connection
      .prepare('SELECT id, booking_id, status, amount, fee FROM payments WHERE booking_id = ?')
      .get(bookingId) as PaymentViewRow | undefined;
    return row ? { id: row.id, bookingId: row.booking_id, status: row.status, amount: row.amount, fee: row.fee } : null;
  }
}
