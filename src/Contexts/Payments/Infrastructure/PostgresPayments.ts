import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Payment, PaymentRefund, PaymentSnapshot } from '@Contexts/Payments/Domain/Payment/Payment';
import { Weekday } from '@Contexts/Payments/Domain/PayoutAccount/DTOs';
import { DisputeOutcome, PaymentStatus, RefundStatus } from '@Contexts/Payments/Domain/Payment/PaymentReadModels';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

/**
 * One row a payment. `booking_id` is unique: a booking owes one payment, whatever the rule above it says, so storage refuses a
 * second one as well. The provider's payment id is unique where there is one, and is looked up by a webhook (ADR 32).
 * The columns after the first payments are added with IF NOT EXISTS: `action_url` came with strong authentication (ADR 33); the
 * deadline, the lapse with ADR 34; the cancellation's refund amount with ADR 35; the listing with ADR 36; the dispute with ADR 43.
 */
export const PAYMENTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS payments (
    seq SERIAL PRIMARY KEY,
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
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS action_url TEXT;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS due_by TEXT;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS lapsed INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS cancelled INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS cancelled_refund INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS listing_id TEXT;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS host_id TEXT;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS check_in TEXT;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS city TEXT;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS tourist_tax INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS disputed INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS dispute_id TEXT;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS dispute_outcome TEXT;
`;

/**
 * Every refund of a payment, one row each, oldest first by `seq` (ADR 36). A refund is never deleted; its status and provider id
 * move with the provider's word, and its amount never changes.
 */
export const PAYMENT_REFUNDS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS payment_refunds (
    seq SERIAL PRIMARY KEY,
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
  ALTER TABLE payment_refunds ADD COLUMN IF NOT EXISTS claim_id TEXT;
  CREATE UNIQUE INDEX IF NOT EXISTS payment_refunds_by_claim ON payment_refunds (claim_id);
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
  cancelled: number;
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
  claim_id: string | null;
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
export class PostgresPayments implements IPaymentRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', PAYMENTS_SCHEMA);
    database.declare('payments', PAYMENT_REFUNDS_SCHEMA);
  }

  async findByBooking(bookingId: string): Promise<Payment | null> {
    const row = await this.database.get<PaymentRow>('SELECT * FROM payments WHERE booking_id = ?', bookingId);
    return row ? this.#hydrate(row) : null;
  }

  async findByProviderPaymentId(providerPaymentId: string): Promise<Payment | null> {
    const row = await this.database.get<PaymentRow>(
      'SELECT * FROM payments WHERE provider_payment_id = ?',
      providerPaymentId,
    );
    return row ? this.#hydrate(row) : null;
  }

  /**
   * The paid payments of hosts with an enabled payout account that is paid on `weekday` (a daily account every day, a weekly one on its
   * weekday), whose stay has begun by `day` and that owe the host something, oldest first. A payment with a live payout is left out.
   */
  async findPayableToHosts(day: string, weekday: Weekday): Promise<Payment[]> {
    const rows = await this.database.all<PaymentRow>(
      `SELECT p.* FROM payments p
         JOIN payout_accounts a ON a.host_id = p.host_id AND a.status = 'enabled'
        WHERE p.status = 'paid'
          AND p.check_in IS NOT NULL AND p.check_in <= ?
          AND (a.schedule = 'daily' OR (a.schedule = 'weekly' AND a.weekday = ?))
          AND p.disputed = 0 AND COALESCE(p.dispute_outcome, '') <> 'lost'
          AND NOT EXISTS (SELECT 1 FROM payout_bookings b WHERE b.booking_id = p.booking_id AND b.live = 1)
          AND p.amount - p.fee - COALESCE((SELECT SUM(r.amount) FROM payment_refunds r WHERE r.payment_id = p.id), 0) > 0
        ORDER BY p.seq ASC`,
      day,
      weekday,
    );
    return Promise.all(rows.map(row => this.#hydrate(row)));
  }

  /** The payments with a refund owed to the traveller, oldest first: a payment is listed once, whatever number it owes. */
  async findOwedRefunds(limit: number): Promise<Payment[]> {
    const rows = await this.database.all<PaymentRow>(
      `SELECT DISTINCT p.* FROM payments p
         JOIN payment_refunds r ON r.payment_id = p.id
        WHERE r.status = 'owed'
        ORDER BY p.seq ASC
        LIMIT ?`,
      limit,
    );
    return Promise.all(rows.map(row => this.#hydrate(row)));
  }

  async save(payment: Payment): Promise<IResult<undefined>> {
    const s = payment.toSnapshot();
    try {
      if (payment.version === 0) {
        await this.database.run(
          'INSERT INTO payments (id, booking_id, traveller_id, listing_id, host_id, check_in, city, tourist_tax, amount, status, attempt, provider_payment_id, pay_url, action_url, fee, due_by, lapsed, cancelled, cancelled_refund, disputed, dispute_id, dispute_outcome, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)',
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
          s.cancelled ? 1 : 0,
          s.cancelledRefund,
          s.disputed ? 1 : 0,
          s.disputeId,
          s.disputeOutcome,
        );
        await this.#saveRefunds(s);
        return Result.ok();
      }

      const changes = await this.database.run(
        `UPDATE payments
            SET amount = ?, status = ?, attempt = ?, provider_payment_id = ?, pay_url = ?, action_url = ?, fee = ?,
                due_by = ?, lapsed = ?, cancelled = ?, cancelled_refund = ?, check_in = ?, tourist_tax = ?,
                disputed = ?, dispute_id = ?, dispute_outcome = ?, version = ?
          WHERE id = ? AND version = ?`,
        s.amount,
        s.status,
        s.attempt,
        s.providerPaymentId,
        s.payUrl,
        s.actionUrl,
        s.fee,
        s.dueBy,
        s.lapsed ? 1 : 0,
        s.cancelled ? 1 : 0,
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
      await this.#saveRefunds(s);
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }

  /** Stores each refund of the payment: a new one is inserted, and a known one takes its status and provider id as they are now. */
  async #saveRefunds(s: PaymentSnapshot): Promise<void> {
    for (const refund of s.refunds) {
      await this.database.run(
        `INSERT INTO payment_refunds (id, payment_id, amount, reason, by_account, claim_id, status, provider_refund_id, attempt, at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET
           status = excluded.status,
           provider_refund_id = excluded.provider_refund_id,
           attempt = excluded.attempt`,
        refund.id,
        s.id,
        refund.amount,
        refund.reason,
        refund.by,
        refund.claimId,
        refund.status,
        refund.providerRefundId,
        refund.attempt,
        refund.at,
      );
    }
  }

  async #hydrate(row: PaymentRow): Promise<Payment> {
    const refunds = await this.database.all<RefundRow>(
      'SELECT * FROM payment_refunds WHERE payment_id = ? ORDER BY seq ASC',
      row.id,
    );
    return Payment.fromSnapshot(toSnapshot(row, refunds.map(toRefund)));
  }
}

function toRefund(row: RefundRow): PaymentRefund {
  return {
    id: row.id,
    amount: row.amount,
    reason: row.reason,
    by: row.by_account,
    claimId: row.claim_id,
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
    cancelled: row.cancelled === 1,
    refunds,
    cancelledRefund: row.cancelled_refund,
    disputed: row.disputed === 1,
    disputeId: row.dispute_id,
    disputeOutcome: row.dispute_outcome,
    version: row.version,
  };
}
