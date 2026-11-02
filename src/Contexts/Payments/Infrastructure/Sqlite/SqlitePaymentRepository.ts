import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';

import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import {
  DisputeOutcome,
  Payment,
  PaymentSnapshot,
  PaymentStatus,
  RefundSnapshot,
  RefundState,
} from '@Contexts/Payments/Domain/Payment/Payment';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

type Row = {
  id: string;
  booking_id: string;
  listing_id: string;
  host_id: string;
  check_in: string;
  city: string;
  traveller_id: string;
  amount: number;
  tourist_tax: number;
  status: PaymentStatus;
  provider_payment_id: string | null;
  pay_url: string | null;
  action_url: string | null;
  fee: number;
  dispute_id: string | null;
  dispute_amount: number | null;
  dispute_outcome: DisputeOutcome | null;
  version: number;
};

type RefundRow = {
  id: string;
  amount: number;
  reason: string;
  by_account: string | null;
  state: RefundState;
  provider_refund_id: string | null;
  attempts: number;
  tax: number;
  at: string;
};

const COLUMNS =
  'id, booking_id, listing_id, host_id, check_in, city, traveller_id, amount, tourist_tax, status, provider_payment_id, pay_url, action_url, fee, dispute_id, dispute_amount, dispute_outcome, version';

const REFUND_COLUMNS = 'id, amount, reason, by_account, state, provider_refund_id, attempts, tax, at';

/**
 * Payments in the application's database. The payment's row is written with `UPDATE ... WHERE version = ?`, so a save on a stale
 * version is a conflict, and its refunds are written after it, in the same command's transaction. A booking's payment is unique.
 */
export class SqlitePaymentRepository implements IPaymentRepository {
  constructor(private readonly db: SqliteDatabase) {}

  async findByBooking(bookingId: string): Promise<Payment | undefined> {
    return this.one('booking_id', bookingId);
  }

  async findByProviderPayment(providerPaymentId: string): Promise<Payment | undefined> {
    return this.one('provider_payment_id', providerPaymentId);
  }

  async findPaidCheckedInBy(day: string): Promise<Payment[]> {
    const rows = this.db.writer
      .prepare(
        `SELECT ${COLUMNS} FROM payments
         WHERE status = ? AND check_in <= ? AND NOT EXISTS (SELECT 1 FROM payouts p WHERE p.booking_id = payments.booking_id AND p.status != 'failed')
         ORDER BY rowid ASC`,
      )
      .all(PaymentStatus.PAID, day) as Row[];
    return rows.map(row => this.toPayment(row));
  }

  async findRefundsOwed(): Promise<Payment[]> {
    const rows = this.db.writer
      .prepare(
        `SELECT ${COLUMNS} FROM payments WHERE EXISTS (SELECT 1 FROM payment_refunds r WHERE r.payment_id = payments.id AND r.state = ?) ORDER BY rowid ASC`,
      )
      .all(RefundState.OWED) as Row[];
    return rows.map(row => this.toPayment(row));
  }

  async save(payment: Payment): Promise<IResult<unknown>> {
    const s = payment.toSnapshot();
    try {
      if (s.version === 0) {
        this.db.writer
          .prepare(`INSERT INTO payments (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(
            s.id,
            s.bookingId,
            s.listingId,
            s.hostId,
            s.checkIn,
            s.city,
            s.travellerId,
            s.amount,
            s.touristTax,
            s.status,
            s.providerPaymentId,
            s.payUrl,
            s.actionUrl,
            s.fee,
            s.dispute?.id ?? null,
            s.dispute?.amount ?? null,
            s.dispute?.outcome ?? null,
            1,
          );
      } else {
        const { changes } = this.db.writer
          .prepare(
            'UPDATE payments SET status = ?, provider_payment_id = ?, pay_url = ?, action_url = ?, fee = ?, dispute_id = ?, dispute_amount = ?, dispute_outcome = ?, version = ? WHERE id = ? AND version = ?',
          )
          .run(
            s.status,
            s.providerPaymentId,
            s.payUrl,
            s.actionUrl,
            s.fee,
            s.dispute?.id ?? null,
            s.dispute?.amount ?? null,
            s.dispute?.outcome ?? null,
            s.version + 1,
            s.id,
            s.version,
          );
        if (Number(changes) === 0) return conflict(s.id);
      }

      for (const refund of s.refunds) this.saveRefund(s.id, refund);
      return Result.ok();
    } catch (error) {
      if (String(error).includes('UNIQUE')) return conflict(s.id);
      return Result.fail(error);
    }
  }

  private saveRefund(paymentId: string, refund: RefundSnapshot): void {
    this.db.writer
      .prepare(
        `INSERT INTO payment_refunds (id, payment_id, amount, reason, by_account, state, provider_refund_id, attempts, tax, at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET state = excluded.state, provider_refund_id = excluded.provider_refund_id, attempts = excluded.attempts`,
      )
      .run(
        refund.id,
        paymentId,
        refund.amount,
        refund.reason,
        refund.by,
        refund.state,
        refund.providerRefundId,
        refund.attempts,
        refund.tax,
        refund.at,
      );
  }

  private one(column: 'booking_id' | 'provider_payment_id', value: string): Payment | undefined {
    const row = this.db.writer.prepare(`SELECT ${COLUMNS} FROM payments WHERE ${column} = ?`).get(value) as
      Row | undefined;
    return row ? this.toPayment(row) : undefined;
  }

  private toPayment(row: Row): Payment {
    const refunds = this.db.writer
      .prepare(`SELECT ${REFUND_COLUMNS} FROM payment_refunds WHERE payment_id = ? ORDER BY rowid ASC`)
      .all(row.id) as RefundRow[];
    return Payment.fromSnapshot(toSnapshot(row, refunds));
  }
}

function toSnapshot(row: Row, refunds: RefundRow[]): PaymentSnapshot {
  return {
    id: row.id,
    bookingId: row.booking_id,
    listingId: row.listing_id,
    hostId: row.host_id,
    checkIn: row.check_in,
    city: row.city,
    travellerId: row.traveller_id,
    amount: Number(row.amount),
    touristTax: Number(row.tourist_tax),
    status: row.status,
    providerPaymentId: row.provider_payment_id,
    payUrl: row.pay_url,
    actionUrl: row.action_url,
    fee: Number(row.fee),
    dispute:
      row.dispute_id === null
        ? null
        : { id: row.dispute_id, amount: Number(row.dispute_amount), outcome: row.dispute_outcome },
    refunds: refunds.map(refund => ({
      id: refund.id,
      amount: Number(refund.amount),
      reason: refund.reason,
      by: refund.by_account,
      state: refund.state,
      providerRefundId: refund.provider_refund_id,
      attempts: Number(refund.attempts),
      tax: Number(refund.tax),
      at: refund.at,
    })),
    version: Number(row.version),
  };
}

function conflict(paymentId: string): IResult<unknown> {
  return Result.fail(
    new ConcurrencyConflictException('Payments', 'The payment changed since it was read', { paymentId }),
  );
}
