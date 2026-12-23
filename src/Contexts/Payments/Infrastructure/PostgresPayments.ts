import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Payment, PaymentRefund, PaymentSnapshot, PaymentTransfer } from '@Contexts/Payments/Domain/Payment/Payment';
import { Weekday } from '@Contexts/Payments/Domain/PayoutAccount/DTOs';
import {
  DisputeOutcome,
  PaymentStatus,
  RefundStatus,
  TransferProofType,
} from '@Contexts/Payments/Domain/Payment/PaymentReadModels';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

/**
 * One row a payment. `booking_id` is unique: a booking owes one payment, whatever the rule above it says, so storage refuses a
 * second one as well. The provider's payment id is unique where there is one, and is looked up by a webhook (ADR 32).
 * The columns after the first payments are added with IF NOT EXISTS: `action_url` came with strong authentication (ADR 33); the
 * deadline, the lapse with ADR 34; the cancellation's refund amount with ADR 35; the listing with ADR 36; the dispute with ADR 43;
 * the proof of a direct transfer with feature 73 (its bytes are in `transfer_proof_files`).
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
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS repriced_total INTEGER;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS listing_id TEXT;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS host_id TEXT;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS check_in TEXT;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS city TEXT;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS tourist_tax INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS disputed INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS dispute_id TEXT;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS dispute_outcome TEXT;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS transfer_proof_id TEXT;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS transfer_name TEXT;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS transfer_type TEXT;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS transfer_size INTEGER;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS transfer_status TEXT;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS transfer_at TEXT;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS transfer_reason TEXT;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS transfer_decided_at TEXT;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'EUR';
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS card_fee INTEGER NOT NULL DEFAULT 0;
  -- The arrival-held payout (ADR 118): a payment made before it reads released (the default 1); a new one is written unreleased.
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS released INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS held_by_claim TEXT;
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
  card_fee: number;
  amount: number;
  currency: string;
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
  repriced_total: number | null;
  disputed: number;
  released: number;
  held_by_claim: string | null;
  dispute_id: string | null;
  dispute_outcome: DisputeOutcome | null;
  transfer_proof_id: string | null;
  transfer_name: string | null;
  transfer_type: TransferProofType | null;
  transfer_size: number | null;
  transfer_status: PaymentTransfer['status'] | null;
  transfer_at: string | null;
  transfer_reason: string | null;
  transfer_decided_at: string | null;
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

  /**
   * Within a transaction, a payment read is the reader's until the commit (ADR 217): a refund, the payout sweep, a payment that
   * starts and the provider's answers about it are decided one after the other, each on what the one before wrote (ADR 214, I2, I3).
   */
  async findByBooking(bookingId: string): Promise<Payment | null> {
    await this.database.lock(paymentLock(bookingId));
    const row = await this.database.get<PaymentRow>('SELECT * FROM payments WHERE booking_id = ?', bookingId);
    return row ? this.#hydrate(row) : null;
  }

  async findByProviderPaymentId(providerPaymentId: string): Promise<Payment | null> {
    const found = await this.database.get<{ booking_id: string }>(
      'SELECT booking_id FROM payments WHERE provider_payment_id = ?',
      providerPaymentId,
    );
    return found ? this.findByBooking(found.booking_id) : null;
  }

  /**
   * The paid payments of hosts with an enabled payout account that is paid on `weekday` (a daily account every day, a weekly one on its
   * weekday), whose stay has begun by `day` and that owe the host something, oldest first. A payment with a live payout is left out.
   */
  async findPayableToHosts(day: string, weekday: Weekday): Promise<Payment[]> {
    return this.#locked(() => this.#payableToHosts(day, weekday));
  }

  async #payableToHosts(day: string, weekday: Weekday): Promise<PaymentRow[]> {
    return this.database.all<PaymentRow>(
      `SELECT p.* FROM payments p
         JOIN payout_accounts a ON a.host_id = p.host_id AND a.status = 'enabled'
        WHERE p.status = 'paid'
          AND p.check_in IS NOT NULL AND p.check_in <= ?
          AND (a.schedule = 'daily' OR (a.schedule = 'weekly' AND a.weekday = ?))
          AND p.disputed = 0 AND COALESCE(p.dispute_outcome, '') <> 'lost'
          AND p.released = 1 AND p.held_by_claim IS NULL
          AND NOT EXISTS (SELECT 1 FROM payout_bookings b WHERE b.booking_id = p.booking_id AND b.live = 1)
          AND p.amount - p.fee - COALESCE((SELECT SUM(r.amount) FROM payment_refunds r WHERE r.payment_id = p.id), 0) > 0
        ORDER BY p.seq ASC`,
      day,
      weekday,
    );
  }

  /** The payments with a refund owed to the traveller, oldest first: a payment is listed once, whatever number it owes. */
  async findOwedRefunds(limit: number): Promise<Payment[]> {
    return this.#locked(() => this.#owedRefunds(limit));
  }

  async #owedRefunds(limit: number): Promise<PaymentRow[]> {
    return this.database.all<PaymentRow>(
      `SELECT DISTINCT p.* FROM payments p
         JOIN payment_refunds r ON r.payment_id = p.id
        WHERE r.status = 'owed'
        ORDER BY p.seq ASC
        LIMIT ?`,
      limit,
    );
  }

  /**
   * The payments a query finds, each locked as `findByBooking` locks one, then read again: what another transaction changed while
   * this one waited is what is answered, and a payment the query no longer finds, or found only now, unlocked, is left out.
   */
  async #locked(query: () => Promise<PaymentRow[]>): Promise<Payment[]> {
    const first = await query();
    if (first.length === 0) return [];
    await this.database.lock(...first.map(row => paymentLock(row.booking_id)));
    const locked = new Set(first.map(row => row.booking_id));
    const again = (await query()).filter(row => locked.has(row.booking_id));
    return Promise.all(again.map(row => this.#hydrate(row)));
  }

  async save(payment: Payment): Promise<IResult<undefined>> {
    const s = payment.toSnapshot();
    await this.database.lock(paymentLock(s.bookingId));
    try {
      if (payment.version === 0) {
        await this.database.run(
          'INSERT INTO payments (id, booking_id, traveller_id, listing_id, host_id, check_in, city, tourist_tax, card_fee, amount, currency, status, attempt, provider_payment_id, pay_url, action_url, fee, due_by, lapsed, cancelled, cancelled_refund, repriced_total, disputed, dispute_id, dispute_outcome, released, held_by_claim, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)',
          s.id,
          s.bookingId,
          s.travellerId,
          s.listingId,
          s.hostId,
          s.checkIn,
          s.city,
          s.touristTax,
          s.cardFee,
          s.amount,
          s.currency,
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
          s.repricedTotal,
          s.disputed ? 1 : 0,
          s.disputeId,
          s.disputeOutcome,
          s.released ? 1 : 0,
          s.heldByClaim,
        );
        await this.#saveRefunds(s);
        await this.#saveTransfer(s);
        return Result.ok();
      }

      const changes = await this.database.run(
        `UPDATE payments
            SET amount = ?, status = ?, attempt = ?, provider_payment_id = ?, pay_url = ?, action_url = ?, fee = ?,
                due_by = ?, lapsed = ?, cancelled = ?, cancelled_refund = ?, repriced_total = ?, check_in = ?, tourist_tax = ?, card_fee = ?,
                disputed = ?, dispute_id = ?, dispute_outcome = ?, released = ?, held_by_claim = ?, version = ?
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
        s.repricedTotal,
        s.checkIn,
        s.touristTax,
        s.cardFee,
        s.disputed ? 1 : 0,
        s.disputeId,
        s.disputeOutcome,
        s.released ? 1 : 0,
        s.heldByClaim,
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
      await this.#saveTransfer(s);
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

  /** Stores the proof of transfer as it is now, on the payment's row, which this write already holds at its new version. */
  async #saveTransfer(s: PaymentSnapshot): Promise<void> {
    const t = s.transfer;
    await this.database.run(
      `UPDATE payments
          SET transfer_proof_id = ?, transfer_name = ?, transfer_type = ?, transfer_size = ?, transfer_status = ?, transfer_at = ?,
              transfer_reason = ?, transfer_decided_at = ?
        WHERE id = ?`,
      t?.proofId ?? null,
      t?.name ?? null,
      t?.type ?? null,
      t?.size ?? null,
      t?.status ?? null,
      t?.at ?? null,
      t?.reason ?? null,
      t?.decidedAt ?? null,
      s.id,
    );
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
    cardFee: row.card_fee,
    amount: row.amount,
    currency: row.currency,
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
    repricedTotal: row.repriced_total ?? null,
    disputed: row.disputed === 1,
    released: row.released === 1,
    heldByClaim: row.held_by_claim ?? null,
    disputeId: row.dispute_id,
    disputeOutcome: row.dispute_outcome,
    transfer: toTransfer(row),
    version: row.version,
  };
}

function toTransfer(row: PaymentRow): PaymentTransfer | null {
  if (row.transfer_proof_id === null || row.transfer_proof_id === undefined) return null;
  if (
    row.transfer_name === null ||
    row.transfer_type === null ||
    row.transfer_size === null ||
    row.transfer_status === null ||
    row.transfer_at === null
  ) {
    throw new Error(`Payment ${row.id} has a proof of transfer with missing fields`);
  }
  return {
    proofId: row.transfer_proof_id,
    name: row.transfer_name,
    type: row.transfer_type,
    size: row.transfer_size,
    status: row.transfer_status,
    at: row.transfer_at,
    reason: row.transfer_reason,
    decidedAt: row.transfer_decided_at,
  };
}

/** The lock a payment is read under in a transaction (ADR 217): one per booking, as a booking has one payment. */
export function paymentLock(bookingId: string): string {
  return `payment:${bookingId}`;
}
