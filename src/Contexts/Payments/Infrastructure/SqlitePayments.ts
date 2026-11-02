import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { Payment, PaymentSnapshot } from '@Contexts/Payments/Domain/Payment/Payment';
import { PaymentStatus, RefundStatus } from '@Contexts/Payments/Domain/Payment/PaymentReadModels';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

/**
 * One row a payment. `booking_id` is unique: a booking owes one payment, whatever the rule above it says, so storage refuses a
 * second one as well. The provider's payment id is unique where there is one, and is looked up by a webhook (ADR 32).
 */
export const PAYMENTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS payments (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    booking_id TEXT NOT NULL UNIQUE,
    traveller_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    status TEXT NOT NULL,
    attempt INTEGER NOT NULL,
    provider_payment_id TEXT UNIQUE,
    pay_url TEXT,
    fee INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL
  );
`;

/**
 * The columns that came after the first payments, each added once to a database that has not got it: a payment made before one
 * has none of it. `action_url` came with strong authentication (ADR 33); the deadline, the lapse and the refund with ADR 34.
 */
const LATER_COLUMNS: [string, string][] = [
  ['action_url', 'ALTER TABLE payments ADD COLUMN action_url TEXT;'],
  ['due_by', 'ALTER TABLE payments ADD COLUMN due_by TEXT;'],
  ['lapsed', 'ALTER TABLE payments ADD COLUMN lapsed INTEGER NOT NULL DEFAULT 0;'],
  ['refund_status', 'ALTER TABLE payments ADD COLUMN refund_status TEXT;'],
  ['refund_id', 'ALTER TABLE payments ADD COLUMN refund_id TEXT;'],
  ['refund_attempt', 'ALTER TABLE payments ADD COLUMN refund_attempt INTEGER NOT NULL DEFAULT 1;'],
  ['refund_amount', 'ALTER TABLE payments ADD COLUMN refund_amount INTEGER;'],
  ['cancelled_refund', 'ALTER TABLE payments ADD COLUMN cancelled_refund INTEGER NOT NULL DEFAULT 0;'],
];

/*
 * A refund stored before ADR 35 has no amount of its own: it was the whole payment, so `refund_amount` null reads as the payment's
 * amount (see toSnapshot).
 */

/** The refunds owed are looked up by their status: an index on it (ADR 34). */
const REFUND_INDEX = `CREATE INDEX IF NOT EXISTS payments_refund_status ON payments (refund_status);`;

type PaymentRow = {
  id: string;
  booking_id: string;
  traveller_id: string;
  amount: number;
  status: PaymentStatus;
  attempt: number;
  provider_payment_id: string | null;
  pay_url: string | null;
  action_url: string | null;
  fee: number;
  due_by: string | null;
  lapsed: number;
  refund_status: RefundStatus | null;
  refund_id: string | null;
  refund_attempt: number;
  refund_amount: number | null;
  cancelled_refund: number;
  version: number;
};

/**
 * The payments in the database. A new payment is written at version 0 and stored at 1; each change after that is stored at the
 * version it was read at plus one, and only if the row is still at that version (a conflict otherwise).
 */
export class SqlitePayments implements IPaymentRepository {
  constructor(private readonly database: SqliteDatabase) {
    const { connection } = database;
    connection.exec(PAYMENTS_SCHEMA);
    const columns = (connection.prepare('PRAGMA table_info(payments)').all() as { name: string }[]).map(c => c.name);
    for (const [column, statement] of LATER_COLUMNS) {
      if (!columns.includes(column)) connection.exec(statement);
    }
    connection.exec(REFUND_INDEX);
  }

  async findByBooking(bookingId: string): Promise<Payment | null> {
    const row = this.database.connection.prepare('SELECT * FROM payments WHERE booking_id = ?').get(bookingId) as
      PaymentRow | undefined;
    return row ? Payment.fromSnapshot(toSnapshot(row)) : null;
  }

  async findByProviderPaymentId(providerPaymentId: string): Promise<Payment | null> {
    const row = this.database.connection
      .prepare('SELECT * FROM payments WHERE provider_payment_id = ?')
      .get(providerPaymentId) as PaymentRow | undefined;
    return row ? Payment.fromSnapshot(toSnapshot(row)) : null;
  }

  async findOwedRefunds(limit: number): Promise<Payment[]> {
    const rows = this.database.connection
      .prepare("SELECT * FROM payments WHERE refund_status = 'owed' ORDER BY seq ASC LIMIT ?")
      .all(limit) as PaymentRow[];
    return rows.map(row => Payment.fromSnapshot(toSnapshot(row)));
  }

  async save(payment: Payment): Promise<IResult<undefined>> {
    const s = payment.toSnapshot();
    const refund = s.refund;
    try {
      if (payment.version === 0) {
        this.database.connection
          .prepare(
            'INSERT INTO payments (id, booking_id, traveller_id, amount, status, attempt, provider_payment_id, pay_url, action_url, fee, due_by, lapsed, refund_status, refund_id, refund_attempt, refund_amount, cancelled_refund, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)',
          )
          .run(
            s.id,
            s.bookingId,
            s.travellerId,
            s.amount,
            s.status,
            s.attempt,
            s.providerPaymentId,
            s.payUrl,
            s.actionUrl,
            s.fee,
            s.dueBy,
            s.lapsed ? 1 : 0,
            refund?.status ?? null,
            refund?.providerRefundId ?? null,
            refund?.attempt ?? 1,
            refund?.amount ?? null,
            s.cancelledRefund,
          );
        return Result.ok();
      }

      const { changes } = this.database.connection
        .prepare(
          `UPDATE payments
              SET amount = ?, status = ?, attempt = ?, provider_payment_id = ?, pay_url = ?, action_url = ?, fee = ?,
                  due_by = ?, lapsed = ?, refund_status = ?, refund_id = ?, refund_attempt = ?, refund_amount = ?,
                  cancelled_refund = ?, version = ?
            WHERE id = ? AND version = ?`,
        )
        .run(
          s.amount,
          s.status,
          s.attempt,
          s.providerPaymentId,
          s.payUrl,
          s.actionUrl,
          s.fee,
          s.dueBy,
          s.lapsed ? 1 : 0,
          refund?.status ?? null,
          refund?.providerRefundId ?? null,
          refund?.attempt ?? 1,
          refund?.amount ?? null,
          s.cancelledRefund,
          payment.version + 1,
          s.id,
          payment.version,
        );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Payments', 'A payment changed under this write', { id: s.id }),
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}

function toSnapshot(row: PaymentRow): PaymentSnapshot {
  return {
    id: row.id,
    bookingId: row.booking_id,
    travellerId: row.traveller_id,
    amount: row.amount,
    status: row.status,
    attempt: row.attempt,
    providerPaymentId: row.provider_payment_id,
    payUrl: row.pay_url,
    actionUrl: row.action_url,
    fee: row.fee,
    dueBy: row.due_by,
    lapsed: row.lapsed === 1,
    refund:
      row.refund_status === null
        ? null
        : {
            amount: row.refund_amount ?? row.amount,
            status: row.refund_status,
            providerRefundId: row.refund_id,
            attempt: row.refund_attempt,
          },
    cancelledRefund: row.cancelled_refund,
    version: row.version,
  };
}
