import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

import { IPayments } from '@Contexts/Payments/Application/Ports/IPayments';
import { IPaymentStatuses, PaymentStatusView } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentStatuses';
import { Payment, PaymentSnapshot, RefundStatus } from '@Contexts/Payments/Domain/Payment/Payment';
import { PaymentStatus } from '@Contexts/Payments/Domain/Payment/PaymentStatus';

type Row = {
  id: string;
  booking_id: string;
  payer_id: string;
  amount: number;
  status: string;
  provider_payment_id: string | null;
  pay_url: string | null;
  action_url: string | null;
  attempts: number;
  fee: number;
  booking_lapsed: number;
  cancelled_refundable: number | null;
  refund_status: string;
  refund_amount: number;
  refunded: number;
  refund_id: string | null;
  refund_attempts: number;
  version: number;
};

/**
 * The payments in the application's database: one row per booking, written at the version it was read at (ADR 8, ADR 32). A booking
 * owes one payment, so a second one for it is a lost race, and the handler re-reads and answers the first.
 */
export class SqlitePayments implements IPayments, IPaymentStatuses {
  constructor(private database: SqliteDatabase) {
    database.connection.exec(`
      CREATE TABLE IF NOT EXISTS payments (
        id TEXT PRIMARY KEY,
        booking_id TEXT NOT NULL UNIQUE,
        payer_id TEXT NOT NULL,
        amount INTEGER NOT NULL,
        status TEXT NOT NULL,
        provider_payment_id TEXT,
        pay_url TEXT,
        attempts INTEGER NOT NULL DEFAULT 0,
        fee INTEGER NOT NULL DEFAULT 0,
        version INTEGER NOT NULL,
        action_url TEXT
      );
    `);
    // A payment stored before the provider could hold it for action has no action url (ADR 33), and one stored before a booking could
    // lapse, or before its refund, has none of those (ADR 34). One stored before cancellations has no cancelled refundable and no refund
    // amount: a refund it has is the whole payment, as a lapse made it (ADR 35).
    const columns = (database.connection.prepare('PRAGMA table_info(payments)').all() as { name: string }[]).map(
      column => column.name,
    );
    const added: [string, string][] = [
      ['action_url', 'TEXT'],
      ['booking_lapsed', 'INTEGER NOT NULL DEFAULT 0'],
      ['refund_status', "TEXT NOT NULL DEFAULT 'none'"],
      ['refund_id', 'TEXT'],
      ['refund_attempts', 'INTEGER NOT NULL DEFAULT 0'],
      ['cancelled_refundable', 'INTEGER'],
      ['refund_amount', 'INTEGER NOT NULL DEFAULT 0'],
      ['refunded', 'INTEGER NOT NULL DEFAULT 0'],
    ];
    for (const [name, type] of added) {
      if (!columns.includes(name)) database.connection.exec(`ALTER TABLE payments ADD COLUMN ${name} ${type};`);
    }
    if (!columns.includes('refund_amount')) {
      database.connection.exec(`UPDATE payments SET refund_amount = amount WHERE refund_status <> 'none';`);
      database.connection.exec(`UPDATE payments SET refunded = amount WHERE refund_status = 'refunded';`);
    }
  }

  async loadForBooking(bookingId: string): Promise<Payment | null> {
    const row = this.database.connection.prepare('SELECT * FROM payments WHERE booking_id = ?').get(bookingId) as
      Row | undefined;
    return row ? Payment.fromSnapshot(toSnapshot(row)) : null;
  }

  /** The payments whose refund the provider has yet to accept, oldest first (ADR 34). */
  async findOwedRefunds(): Promise<Payment[]> {
    const rows = this.database.connection
      .prepare("SELECT * FROM payments WHERE refund_status = 'owed' ORDER BY rowid")
      .all() as Row[];
    return rows.map(row => Payment.fromSnapshot(toSnapshot(row)));
  }

  async save(payment: Payment): Promise<IResult<unknown>> {
    const s = payment.toSnapshot();
    const connection = this.database.connection;
    const conflict = () =>
      Result.fail(new ConcurrencyConflictException('Payments', 'The payment changed since it was read'));

    if (s.version === 0) {
      try {
        connection
          .prepare(
            `INSERT INTO payments (id, booking_id, payer_id, amount, status, provider_payment_id, pay_url, action_url, attempts, fee,
               booking_lapsed, cancelled_refundable, refund_status, refund_amount, refunded, refund_id, refund_attempts, version)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            s.id,
            s.bookingId,
            s.payerId,
            s.amount,
            s.status,
            s.providerPaymentId,
            s.payUrl,
            s.actionUrl,
            s.attempts,
            s.fee,
            s.bookingLapsed ? 1 : 0,
            s.cancelledRefundable,
            s.refundStatus,
            s.refundAmount,
            s.refunded,
            s.refundId,
            s.refundAttempts,
            s.version + 1,
          );
      } catch {
        // Another writer owed the booking its payment since it was read: a lost race, re-decided from a fresh read.
        return conflict();
      }
      return Result.ok();
    }

    const updated = connection
      .prepare(
        `UPDATE payments SET status = ?, provider_payment_id = ?, pay_url = ?, action_url = ?, attempts = ?, fee = ?,
           booking_lapsed = ?, cancelled_refundable = ?, refund_status = ?, refund_amount = ?, refunded = ?, refund_id = ?,
           refund_attempts = ?, version = ?
         WHERE id = ? AND version = ?`,
      )
      .run(
        s.status,
        s.providerPaymentId,
        s.payUrl,
        s.actionUrl,
        s.attempts,
        s.fee,
        s.bookingLapsed ? 1 : 0,
        s.cancelledRefundable,
        s.refundStatus,
        s.refundAmount,
        s.refunded,
        s.refundId,
        s.refundAttempts,
        s.version + 1,
        s.id,
        s.version,
      );
    return updated.changes === 0 ? conflict() : Result.ok();
  }

  async statusOf(bookingId: string): Promise<PaymentStatusView | null> {
    const row = this.database.connection
      .prepare('SELECT status, amount, fee, action_url, refund_status, refunded FROM payments WHERE booking_id = ?')
      .get(bookingId) as
      Pick<Row, 'status' | 'amount' | 'fee' | 'action_url' | 'refund_status' | 'refunded'> | undefined;
    if (!row) return null;
    const view = {
      status: row.status as PaymentStatusView['status'],
      amount: row.amount,
      fee: row.fee,
      refunded: row.refunded,
      refundStatus: row.refund_status as RefundStatus,
    };
    // Only a payment waiting for the traveller's action says where they act (ADR 33).
    return row.status === PaymentStatus.REQUIRES_ACTION && row.action_url !== null
      ? { ...view, actionUrl: row.action_url }
      : view;
  }
}

function toSnapshot(row: Row): PaymentSnapshot {
  return {
    id: row.id,
    bookingId: row.booking_id,
    payerId: row.payer_id,
    amount: row.amount,
    status: row.status as PaymentStatus,
    providerPaymentId: row.provider_payment_id,
    payUrl: row.pay_url,
    actionUrl: row.action_url,
    attempts: row.attempts,
    fee: row.fee,
    bookingLapsed: row.booking_lapsed === 1,
    cancelledRefundable: row.cancelled_refundable,
    refundStatus: row.refund_status as RefundStatus,
    refundAmount: row.refund_amount,
    refunded: row.refunded,
    refundId: row.refund_id,
    refundAttempts: row.refund_attempts,
    version: row.version,
  };
}
