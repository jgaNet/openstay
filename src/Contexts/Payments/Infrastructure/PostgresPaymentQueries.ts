import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { Clock } from '@SharedKernel/Application/Clock';

import {
  RefundableView,
  BookingRefundsView,
  ClaimRefundView,
  DisputeOutcome,
  PaymentStatus,
  PaymentView,
  RefundStatus,
  RefundView,
  TransferProofFileView,
  TransferProofType,
  TransferStatus,
  TransferView,
} from '@Contexts/Payments/Domain/Payment/PaymentReadModels';
import { IPaymentQueries } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentQueries';

import { PAYOUT_PAUSE_SCHEMA } from './PayoutPauseSchema';
import { paymentLock, PostgresPayments } from './PostgresPayments';

type PaymentViewRow = {
  id: string;
  booking_id: string;
  traveller_id: string;
  listing_id: string | null;
  status: PaymentStatus;
  amount: number;
  currency: string;
  fee: number;
  action_url: string | null;
  due_by: string | null;
  disputed: number;
  dispute_outcome: DisputeOutcome | null;
  transfer_proof_id: string | null;
  transfer_name: string | null;
  transfer_type: TransferProofType | null;
  transfer_size: number | null;
  transfer_status: Exclude<TransferStatus, 'unconfirmed'> | null;
  transfer_at: string | null;
};

const DAY_MS = 86_400_000;

type RefundViewRow = {
  id: string;
  amount: number;
  reason: string | null;
  by_account: string | null;
  status: RefundStatus;
  at: string;
};

/**
 * The payments as read models, straight from the tables the payments and their refunds are kept in (ADR 32, ADR 36). `clock` is
 * Akoste's time and `confirmDays` is `TRANSFER_CONFIRM_DAYS`: a proof still waiting for the host side that many days after it was
 * sent reads `unconfirmed`, with nobody acting (feature 73).
 */
export class PostgresPaymentQueries implements IPaymentQueries {
  private readonly payments: PostgresPayments;

  constructor(
    private readonly database: PostgresDatabase,
    private readonly clock: Clock,
    private readonly confirmDays: number,
  ) {
    database.declare('payouts', PAYOUT_PAUSE_SCHEMA);
    this.payments = new PostgresPayments(database);
  }

  async countFailedBetween(from: string, to: string): Promise<number> {
    const row = await this.database.get<{ n: string | number }>(
      'SELECT COUNT(*) AS n FROM payment_failures WHERE at >= ? AND at < ?',
      from,
      to,
    );
    return row ? Number(row.n) : 0;
  }

  /**
   * The paid payments whose stay has begun by `day`, with something left for the host and no payout in hand, that wait: for an enabled
   * payout account or a dispute, and, while payouts are paused, every one of them (feature 100) -- a payout still owed, not yet asked of
   * the provider, is held too. A payout pending or paid is no longer waiting.
   */
  async countHeldPayouts(day: string): Promise<number> {
    const paused =
      (await this.database.get<{ paused: number }>('SELECT paused FROM payout_pause WHERE singleton = 1'))?.paused ===
      1;
    const row = await this.database.get<{ n: string | number }>(
      `SELECT COUNT(*) AS n FROM payments p
        WHERE p.status = 'paid' AND p.host_id IS NOT NULL
          AND p.check_in IS NOT NULL AND p.check_in <= ?
          AND NOT EXISTS (SELECT 1 FROM payout_bookings b JOIN payouts o ON o.id = b.payout_id
                           WHERE b.booking_id = p.booking_id AND b.live = 1 AND (o.status <> 'owed' OR ? = 0))
          AND p.amount - p.fee - COALESCE((SELECT SUM(r.amount) FROM payment_refunds r WHERE r.payment_id = p.id), 0) > 0
          AND (? = 1 OR p.disputed = 1 OR p.held_by_claim IS NOT NULL
               OR NOT EXISTS (SELECT 1 FROM payout_accounts a WHERE a.host_id = p.host_id AND a.status = 'enabled'))`,
      day,
      paused ? 1 : 0,
      paused ? 1 : 0,
    );
    return row ? Number(row.n) : 0;
  }

  /** Read through the aggregate, since what is refundable is its rule (the card fee kept, every refund counted) and is said once. */
  async findRefundableByBooking(bookingId: string): Promise<RefundableView | null> {
    const payment = await this.payments.findByBooking(bookingId);
    if (!payment) return null;
    return {
      bookingId: payment.bookingId,
      travellerId: payment.travellerId,
      listingId: payment.listingId,
      status: payment.status,
      currency: payment.currency,
      refundable: payment.refundable,
    };
  }

  /**
   * Within a transaction, read under the payment's own lock (ADR 217): a change of the booking's dates waits for a payment that is
   * starting, and a payment that starts waits for the change (ADR 214, I10). Outside one, a screen's read, it takes none.
   */
  async findByBooking(bookingId: string): Promise<PaymentView | null> {
    await this.database.lock(paymentLock(bookingId));
    const row = await this.database.get<PaymentViewRow>(
      `SELECT id, booking_id, traveller_id, listing_id, status, amount, currency, fee, action_url, due_by, disputed, dispute_outcome,
              transfer_proof_id, transfer_name, transfer_type, transfer_size, transfer_status, transfer_at
         FROM payments WHERE booking_id = ?`,
      bookingId,
    );
    if (!row) return null;

    const refunds = await this.#refundsOf(row.id);
    const refunded = refunds.reduce((sum, refund) => sum + (refund.status === 'refunded' ? refund.amount : 0), 0);
    const view: PaymentView = {
      id: row.id,
      bookingId: row.booking_id,
      status: row.status,
      amount: row.amount,
      currency: row.currency,
      fee: row.fee,
      refunded,
      // Only the provider's word verifies a payment: a payment declared directly is not (ADR 40).
      verified: row.status === 'paid',
      disputed: row.disputed === 1,
      transfer: this.#transferOf(row),
    };
    const withDispute = row.dispute_outcome === null ? view : { ...view, dispute: { outcome: row.dispute_outcome } };
    const withDueBy = row.due_by === null ? withDispute : { ...withDispute, dueBy: row.due_by };
    // The refund a cancellation or a lapse owes is the one a booking shows; a refund a host gave is not (ADR 35, ADR 36).
    const owedBack = refunds.find(refund => refund.by === null && refund.reason === null);
    const withRefund = owedBack
      ? { ...withDueBy, refund: { amount: owedBack.amount, status: owedBack.status } }
      : withDueBy;
    // The page to act on is in the view only while the traveller must act: otherwise the view has none (ADR 33).
    return row.status === 'requires_action' && row.action_url !== null
      ? { ...withRefund, actionUrl: row.action_url }
      : withRefund;
  }

  async findRefundsByBooking(bookingId: string): Promise<BookingRefundsView | null> {
    const row = await this.database.get<Pick<PaymentViewRow, 'id' | 'booking_id' | 'traveller_id' | 'listing_id'>>(
      'SELECT id, booking_id, traveller_id, listing_id FROM payments WHERE booking_id = ?',
      bookingId,
    );
    if (!row) return null;

    return {
      bookingId: row.booking_id,
      travellerId: row.traveller_id,
      listingId: row.listing_id,
      refunds: await this.#refundsOf(row.id),
    };
  }

  async findClaimRefund(claimId: string): Promise<ClaimRefundView | null> {
    const row = await this.database.get<{ claim_id: string; amount: number; currency: string; status: RefundStatus }>(
      `SELECT r.claim_id, r.amount, p.currency, r.status
         FROM payment_refunds r JOIN payments p ON p.id = r.payment_id WHERE r.claim_id = ?`,
      claimId,
    );
    return row ? { claimId: row.claim_id, amount: row.amount, currency: row.currency, status: row.status } : null;
  }

  async findTransferProofFile(bookingId: string): Promise<TransferProofFileView | null> {
    const row = await this.database.get<{
      booking_id: string;
      traveller_id: string;
      listing_id: string | null;
      type: TransferProofType;
      bytes: Buffer;
    }>(
      `SELECT p.booking_id, p.traveller_id, p.listing_id, f.type, f.bytes
         FROM payments p JOIN transfer_proof_files f ON f.id = p.transfer_proof_id
        WHERE p.booking_id = ?`,
      bookingId,
    );
    if (!row) return null;
    return {
      bookingId: row.booking_id,
      travellerId: row.traveller_id,
      listingId: row.listing_id,
      type: row.type,
      bytes: new Uint8Array(row.bytes),
    };
  }

  /** The proof as a screen reads it: one still waiting for the host side past `confirmDays` days reads `unconfirmed` (feature 73). */
  #transferOf(row: PaymentViewRow): TransferView | null {
    if (
      row.transfer_proof_id === null ||
      row.transfer_name === null ||
      row.transfer_type === null ||
      row.transfer_size === null ||
      row.transfer_status === null ||
      row.transfer_at === null
    ) {
      return null;
    }
    const lapsedWait = this.clock().getTime() >= Date.parse(row.transfer_at) + this.confirmDays * DAY_MS;
    const status: TransferStatus =
      row.transfer_status === 'proof-sent' && lapsedWait ? 'unconfirmed' : row.transfer_status;
    return {
      status,
      proof: { id: row.transfer_proof_id, name: row.transfer_name, type: row.transfer_type, size: row.transfer_size },
      at: row.transfer_at,
    };
  }

  async #refundsOf(paymentId: string): Promise<RefundView[]> {
    const rows = await this.database.all<RefundViewRow & { currency: string }>(
      `SELECT r.id, r.amount, p.currency, r.reason, r.by_account, r.status, r.at
         FROM payment_refunds r JOIN payments p ON p.id = r.payment_id
        WHERE r.payment_id = ? ORDER BY r.seq ASC`,
      paymentId,
    );
    return rows.map(row => ({
      id: row.id,
      amount: row.amount,
      currency: row.currency,
      reason: row.reason,
      by: row.by_account,
      status: row.status,
      at: row.at,
    }));
  }
}
