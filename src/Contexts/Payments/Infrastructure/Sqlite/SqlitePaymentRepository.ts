import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';

import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { Payment, PaymentSnapshot, PaymentStatus, RefundState } from '@Contexts/Payments/Domain/Payment/Payment';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

type Row = {
  id: string;
  booking_id: string;
  traveller_id: string;
  amount: number;
  status: PaymentStatus;
  provider_payment_id: string | null;
  pay_url: string | null;
  action_url: string | null;
  fee: number;
  refund: RefundState | null;
  refund_amount: number;
  refunded: number;
  provider_refund_id: string | null;
  refund_attempts: number;
  version: number;
};

const COLUMNS =
  'id, booking_id, traveller_id, amount, status, provider_payment_id, pay_url, action_url, fee, refund, refund_amount, refunded, provider_refund_id, refund_attempts, version';

/** Payments in the application's database. Each write is `UPDATE ... WHERE version = ?`; a booking's payment is unique. */
export class SqlitePaymentRepository implements IPaymentRepository {
  constructor(private readonly db: SqliteDatabase) {}

  async findByBooking(bookingId: string): Promise<Payment | undefined> {
    return this.one('booking_id', bookingId);
  }

  async findByProviderPayment(providerPaymentId: string): Promise<Payment | undefined> {
    return this.one('provider_payment_id', providerPaymentId);
  }

  async findRefundsOwed(): Promise<Payment[]> {
    const rows = this.db.writer
      .prepare(`SELECT ${COLUMNS} FROM payments WHERE refund = ? ORDER BY rowid ASC`)
      .all(RefundState.OWED) as Row[];
    return rows.map(row => Payment.fromSnapshot(toSnapshot(row)));
  }

  async save(payment: Payment): Promise<IResult<unknown>> {
    const s = payment.toSnapshot();
    try {
      if (s.version === 0) {
        this.db.writer
          .prepare(`INSERT INTO payments (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(
            s.id,
            s.bookingId,
            s.travellerId,
            s.amount,
            s.status,
            s.providerPaymentId,
            s.payUrl,
            s.actionUrl,
            s.fee,
            s.refund,
            s.refundAmount,
            s.refunded,
            s.providerRefundId,
            s.refundAttempts,
            1,
          );
      } else {
        const { changes } = this.db.writer
          .prepare(
            'UPDATE payments SET status = ?, provider_payment_id = ?, pay_url = ?, action_url = ?, fee = ?, refund = ?, refund_amount = ?, refunded = ?, provider_refund_id = ?, refund_attempts = ?, version = ? WHERE id = ? AND version = ?',
          )
          .run(
            s.status,
            s.providerPaymentId,
            s.payUrl,
            s.actionUrl,
            s.fee,
            s.refund,
            s.refundAmount,
            s.refunded,
            s.providerRefundId,
            s.refundAttempts,
            s.version + 1,
            s.id,
            s.version,
          );
        if (Number(changes) === 0) return conflict(s.id);
      }
      return Result.ok();
    } catch (error) {
      if (String(error).includes('UNIQUE')) return conflict(s.id);
      return Result.fail(error);
    }
  }

  private one(column: 'booking_id' | 'provider_payment_id', value: string): Payment | undefined {
    const row = this.db.writer.prepare(`SELECT ${COLUMNS} FROM payments WHERE ${column} = ?`).get(value) as
      Row | undefined;
    return row ? Payment.fromSnapshot(toSnapshot(row)) : undefined;
  }
}

function toSnapshot(row: Row): PaymentSnapshot {
  return {
    id: row.id,
    bookingId: row.booking_id,
    travellerId: row.traveller_id,
    amount: Number(row.amount),
    status: row.status,
    providerPaymentId: row.provider_payment_id,
    payUrl: row.pay_url,
    actionUrl: row.action_url,
    fee: Number(row.fee),
    refund: row.refund,
    refundAmount: Number(row.refund_amount),
    refunded: Number(row.refunded),
    providerRefundId: row.provider_refund_id,
    refundAttempts: Number(row.refund_attempts),
    version: Number(row.version),
  };
}

function conflict(paymentId: string): IResult<unknown> {
  return Result.fail(
    new ConcurrencyConflictException('Payments', 'The payment changed since it was read', { paymentId }),
  );
}
