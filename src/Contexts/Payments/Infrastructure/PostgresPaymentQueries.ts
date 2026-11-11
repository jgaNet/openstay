import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import {
  BookingRefundsView,
  ClaimRefundView,
  DisputeOutcome,
  PaymentStatus,
  PaymentView,
  RefundStatus,
  RefundView,
} from '@Contexts/Payments/Domain/Payment/PaymentReadModels';
import { IPaymentQueries } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentQueries';

type PaymentViewRow = {
  id: string;
  booking_id: string;
  traveller_id: string;
  listing_id: string | null;
  status: PaymentStatus;
  amount: number;
  fee: number;
  action_url: string | null;
  due_by: string | null;
  disputed: number;
  dispute_outcome: DisputeOutcome | null;
};

type RefundViewRow = {
  id: string;
  amount: number;
  reason: string | null;
  by_account: string | null;
  status: RefundStatus;
  at: string;
};

/** The payments as read models, straight from the tables the payments and their refunds are kept in (ADR 32, ADR 36). */
export class PostgresPaymentQueries implements IPaymentQueries {
  constructor(private readonly database: PostgresDatabase) {}

  async findByBooking(bookingId: string): Promise<PaymentView | null> {
    const row = await this.database.get<PaymentViewRow>(
      'SELECT id, booking_id, traveller_id, listing_id, status, amount, fee, action_url, due_by, disputed, dispute_outcome FROM payments WHERE booking_id = ?',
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
      fee: row.fee,
      refunded,
      // Only the provider's word verifies a payment: a payment declared directly is not (ADR 40).
      verified: row.status === 'paid',
      disputed: row.disputed === 1,
    };
    const withDispute = row.dispute_outcome === null ? view : { ...view, dispute: { outcome: row.dispute_outcome } };
    const withDueBy = row.due_by === null ? withDispute : { ...withDispute, dueBy: row.due_by };
    // The refund a cancellation or a lapse owes is the one a booking shows; a refund a host gave is not (ADR 35, ADR 36).
    const owedBack = refunds.find(refund => refund.by === null);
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
    const row = await this.database.get<{ claim_id: string; amount: number; status: RefundStatus }>(
      'SELECT claim_id, amount, status FROM payment_refunds WHERE claim_id = ?',
      claimId,
    );
    return row ? { claimId: row.claim_id, amount: row.amount, status: row.status } : null;
  }

  async #refundsOf(paymentId: string): Promise<RefundView[]> {
    const rows = await this.database.all<RefundViewRow>(
      'SELECT id, amount, reason, by_account, status, at FROM payment_refunds WHERE payment_id = ? ORDER BY seq ASC',
      paymentId,
    );
    return rows.map(row => ({
      id: row.id,
      amount: row.amount,
      reason: row.reason,
      by: row.by_account,
      status: row.status,
      at: row.at,
    }));
  }
}
