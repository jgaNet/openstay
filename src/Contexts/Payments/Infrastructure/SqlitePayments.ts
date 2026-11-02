import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { Payment, PaymentSnapshot } from '@Contexts/Payments/Domain/Payment/Payment';
import { PaymentStatus } from '@Contexts/Payments/Domain/Payment/PaymentReadModels';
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

/** The action came after the first payments: a payment made before it waits for no action (ADR 33). */
const ACTION_URL_COLUMN = `ALTER TABLE payments ADD COLUMN action_url TEXT;`;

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
    if (!columns.includes('action_url')) connection.exec(ACTION_URL_COLUMN);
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

  async save(payment: Payment): Promise<IResult<undefined>> {
    const s = payment.toSnapshot();
    try {
      if (payment.version === 0) {
        this.database.connection
          .prepare(
            'INSERT INTO payments (id, booking_id, traveller_id, amount, status, attempt, provider_payment_id, pay_url, action_url, fee, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)',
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
          );
        return Result.ok();
      }

      const { changes } = this.database.connection
        .prepare(
          `UPDATE payments
              SET amount = ?, status = ?, attempt = ?, provider_payment_id = ?, pay_url = ?, action_url = ?, fee = ?, version = ?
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
    version: row.version,
  };
}
