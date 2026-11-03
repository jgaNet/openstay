import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { Payment, PaymentRefund, PaymentSnapshot } from '@Contexts/Payments/Domain/Payment/Payment';
import { DisputeOutcome, PaymentStatus, RefundStatus } from '@Contexts/Payments/Domain/Payment/PaymentReadModels';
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
 * has none of it. `action_url` came with strong authentication (ADR 33); the deadline, the lapse and the first refund with ADR 34;
 * the cancellation's refund amount with ADR 35; the listing with ADR 36; the dispute with ADR 43. The refund_* columns hold one refund
 * per payment: they are read once, to move that refund into payment_refunds, and written no more.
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
  ['listing_id', 'ALTER TABLE payments ADD COLUMN listing_id TEXT;'],
  ['host_id', 'ALTER TABLE payments ADD COLUMN host_id TEXT;'],
  ['check_in', 'ALTER TABLE payments ADD COLUMN check_in TEXT;'],
  ['city', 'ALTER TABLE payments ADD COLUMN city TEXT;'],
  ['tourist_tax', 'ALTER TABLE payments ADD COLUMN tourist_tax INTEGER NOT NULL DEFAULT 0;'],
  ['disputed', 'ALTER TABLE payments ADD COLUMN disputed INTEGER NOT NULL DEFAULT 0;'],
  ['dispute_id', 'ALTER TABLE payments ADD COLUMN dispute_id TEXT;'],
  ['dispute_outcome', 'ALTER TABLE payments ADD COLUMN dispute_outcome TEXT;'],
];

/**
 * Every refund of a payment, one row each, oldest first by `seq` (ADR 36). A refund is never deleted; its status and provider id
 * move with the provider's word, and its amount never changes.
 */
export const PAYMENT_REFUNDS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS payment_refunds (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    payment_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    reason TEXT,
    by_account TEXT,
    status TEXT NOT NULL,
    provider_refund_id TEXT UNIQUE,
    attempt INTEGER NOT NULL,
    at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS payment_refunds_by_payment ON payment_refunds (payment_id, seq);
  CREATE INDEX IF NOT EXISTS payment_refunds_by_status ON payment_refunds (status);
`;

/**
 * Moves the one refund a payment kept in its own columns, before payment_refunds existed, into payment_refunds, once: it owes what
 * the payment owed, and its id is derived from the payment's. A refund stored before ADR 35 has no amount of its own: it was the whole
 * payment.
 */
const MOVE_LEGACY_REFUNDS = `
  INSERT OR IGNORE INTO payment_refunds (id, payment_id, amount, reason, by_account, status, provider_refund_id, attempt, at)
  SELECT id || '-refund', id, COALESCE(refund_amount, amount), NULL, NULL, refund_status, refund_id,
         COALESCE(refund_attempt, 1), COALESCE(due_by, '1970-01-01T00:00:00.000Z')
    FROM payments
   WHERE refund_status IS NOT NULL;
`;

type PaymentRow = {
  id: string;
  booking_id: string;
  traveller_id: string;
  listing_id: string | null;
  host_id: string | null;
  check_in: string | null;
  city: string | null;
  tourist_tax: number;
  amount: number;
  status: PaymentStatus;
  attempt: number;
  provider_payment_id: string | null;
  pay_url: string | null;
  action_url: string | null;
  fee: number;
  due_by: string | null;
  lapsed: number;
  cancelled_refund: number;
  disputed: number;
  dispute_id: string | null;
  dispute_outcome: DisputeOutcome | null;
  version: number;
};

type RefundRow = {
  id: string;
  amount: number;
  reason: string | null;
  by_account: string | null;
  status: RefundStatus;
  provider_refund_id: string | null;
  attempt: number;
  at: string;
};

/**
 * The payments in the database, with their refunds. A new payment is written at version 0 and stored at 1; each change after that is
 * stored at the version it was read at plus one, and only if the row is still at that version (a conflict otherwise, and its refunds
 * are not written either).
 */
export class SqlitePayments implements IPaymentRepository {
  constructor(private readonly database: SqliteDatabase) {
    const { connection } = database;
    connection.exec(PAYMENTS_SCHEMA);
    const columns = (connection.prepare('PRAGMA table_info(payments)').all() as { name: string }[]).map(c => c.name);
    for (const [column, statement] of LATER_COLUMNS) {
      if (!columns.includes(column)) connection.exec(statement);
    }
    const existed = connection
      .prepare("SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = 'payment_refunds'")
      .get();
    connection.exec(PAYMENT_REFUNDS_SCHEMA);
    if (!existed) connection.exec(MOVE_LEGACY_REFUNDS);
  }

  async findByBooking(bookingId: string): Promise<Payment | null> {
    const row = this.database.connection.prepare('SELECT * FROM payments WHERE booking_id = ?').get(bookingId) as
      PaymentRow | undefined;
    return row ? this.#hydrate(row) : null;
  }

  async findByProviderPaymentId(providerPaymentId: string): Promise<Payment | null> {
    const row = this.database.connection
      .prepare('SELECT * FROM payments WHERE provider_payment_id = ?')
      .get(providerPaymentId) as PaymentRow | undefined;
    return row ? this.#hydrate(row) : null;
  }

  /** The paid payments of hosts with an enabled payout account, whose stay has begun by `day` and that owe the host something, oldest first. */
  async findPayableToHosts(day: string, limit: number): Promise<Payment[]> {
    const rows = this.database.connection
      .prepare(
        `SELECT p.* FROM payments p
           JOIN payout_accounts a ON a.host_id = p.host_id AND a.status = 'enabled'
          WHERE p.status = 'paid'
            AND p.check_in IS NOT NULL AND p.check_in <= ?
            AND p.disputed = 0 AND COALESCE(p.dispute_outcome, '') <> 'lost'
            AND NOT EXISTS (SELECT 1 FROM payouts o WHERE o.booking_id = p.booking_id AND o.status <> 'failed')
            AND p.amount - p.fee - COALESCE((SELECT SUM(r.amount) FROM payment_refunds r WHERE r.payment_id = p.id), 0) > 0
          ORDER BY p.seq ASC
          LIMIT ?`,
      )
      .all(day, limit) as PaymentRow[];
    return rows.map(row => this.#hydrate(row));
  }

  /** The payments with a refund owed to the traveller, oldest first: a payment is listed once, whatever number it owes. */
  async findOwedRefunds(limit: number): Promise<Payment[]> {
    const rows = this.database.connection
      .prepare(
        `SELECT DISTINCT p.* FROM payments p
           JOIN payment_refunds r ON r.payment_id = p.id
          WHERE r.status = 'owed'
          ORDER BY p.seq ASC
          LIMIT ?`,
      )
      .all(limit) as PaymentRow[];
    return rows.map(row => this.#hydrate(row));
  }

  async save(payment: Payment): Promise<IResult<undefined>> {
    const s = payment.toSnapshot();
    try {
      if (payment.version === 0) {
        this.database.connection
          .prepare(
            'INSERT INTO payments (id, booking_id, traveller_id, listing_id, host_id, check_in, city, tourist_tax, amount, status, attempt, provider_payment_id, pay_url, action_url, fee, due_by, lapsed, cancelled_refund, disputed, dispute_id, dispute_outcome, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)',
          )
          .run(
            s.id,
            s.bookingId,
            s.travellerId,
            s.listingId,
            s.hostId,
            s.checkIn,
            s.city,
            s.touristTax,
            s.amount,
            s.status,
            s.attempt,
            s.providerPaymentId,
            s.payUrl,
            s.actionUrl,
            s.fee,
            s.dueBy,
            s.lapsed ? 1 : 0,
            s.cancelledRefund,
            s.disputed ? 1 : 0,
            s.disputeId,
            s.disputeOutcome,
          );
        this.#saveRefunds(s);
        return Result.ok();
      }

      const { changes } = this.database.connection
        .prepare(
          `UPDATE payments
              SET amount = ?, status = ?, attempt = ?, provider_payment_id = ?, pay_url = ?, action_url = ?, fee = ?,
                  due_by = ?, lapsed = ?, cancelled_refund = ?, check_in = ?, tourist_tax = ?,
                  disputed = ?, dispute_id = ?, dispute_outcome = ?, version = ?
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
          s.cancelledRefund,
          s.checkIn,
          s.touristTax,
          s.disputed ? 1 : 0,
          s.disputeId,
          s.disputeOutcome,
          payment.version + 1,
          s.id,
          payment.version,
        );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Payments', 'A payment changed under this write', { id: s.id }),
        );
      }
      this.#saveRefunds(s);
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }

  /** Stores each refund of the payment: a new one is inserted, and a known one takes its status and provider id as they are now. */
  #saveRefunds(s: PaymentSnapshot): void {
    const statement = this.database.connection.prepare(
      `INSERT INTO payment_refunds (id, payment_id, amount, reason, by_account, status, provider_refund_id, attempt, at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         status = excluded.status,
         provider_refund_id = excluded.provider_refund_id,
         attempt = excluded.attempt`,
    );
    for (const refund of s.refunds) {
      statement.run(
        refund.id,
        s.id,
        refund.amount,
        refund.reason,
        refund.by,
        refund.status,
        refund.providerRefundId,
        refund.attempt,
        refund.at,
      );
    }
  }

  #hydrate(row: PaymentRow): Payment {
    const refunds = this.database.connection
      .prepare('SELECT * FROM payment_refunds WHERE payment_id = ? ORDER BY seq ASC')
      .all(row.id) as RefundRow[];
    return Payment.fromSnapshot(toSnapshot(row, refunds.map(toRefund)));
  }
}

function toRefund(row: RefundRow): PaymentRefund {
  return {
    id: row.id,
    amount: row.amount,
    reason: row.reason,
    by: row.by_account,
    status: row.status,
    providerRefundId: row.provider_refund_id,
    attempt: row.attempt,
    at: row.at,
  };
}

function toSnapshot(row: PaymentRow, refunds: PaymentRefund[]): PaymentSnapshot {
  return {
    id: row.id,
    bookingId: row.booking_id,
    travellerId: row.traveller_id,
    listingId: row.listing_id,
    hostId: row.host_id,
    checkIn: row.check_in,
    city: row.city,
    touristTax: row.tourist_tax,
    amount: row.amount,
    status: row.status,
    attempt: row.attempt,
    providerPaymentId: row.provider_payment_id,
    payUrl: row.pay_url,
    actionUrl: row.action_url,
    fee: row.fee,
    dueBy: row.due_by,
    lapsed: row.lapsed === 1,
    refunds,
    cancelledRefund: row.cancelled_refund,
    disputed: row.disputed === 1,
    disputeId: row.dispute_id,
    disputeOutcome: row.dispute_outcome,
    version: row.version,
  };
}
