import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';

import { IPayments } from '@Contexts/Payments/Application/Ports/IPayments';
import { IPaymentRefunds } from '@Contexts/Payments/Application/Ports/IPaymentRefunds';
import { BookingRefund, BookingRefunds } from '@Contexts/Payments/Application/ReadModel/BookingRefund';
import { IPaymentStatuses, PaymentStatusView } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentStatuses';
import { Dispute, DisputeOutcome } from '@Contexts/Payments/Domain/Payment/Dispute';
import { Payment, PaymentSnapshot } from '@Contexts/Payments/Domain/Payment/Payment';
import { PaymentStatus } from '@Contexts/Payments/Domain/Payment/PaymentStatus';
import { RefundKind, RefundSnapshot, RefundStatus } from '@Contexts/Payments/Domain/Payment/Refund';

type Row = {
  id: string;
  booking_id: string;
  listing_id: string | null;
  host_id: string | null;
  check_in: string | null;
  city: string | null;
  tourist_tax: number | null;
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
  version: number;
};

type DisputeRow = {
  provider_dispute_id: string;
  payment_id: string;
  position: number;
  amount: number;
  outcome: string | null;
};

type RefundRow = {
  id: string;
  payment_id: string;
  position: number;
  kind: string;
  amount: number;
  reason: string;
  by_account: string | null;
  status: string;
  provider_refund_id: string | null;
  attempts: number;
  at: string;
};

/**
 * The payments in the application's database: one row per booking, written at the version it was read at (ADR 8, ADR 32), and one row
 * per refund of it (ADR 36). A booking owes one payment, so a second one for it is a lost race, and the handler re-reads and answers the
 * first. The refunds are written with the payment, after its version check has passed, in the transaction the handler runs in.
 */
export class PostgresPayments implements IPayments, IPaymentStatuses, IPaymentRefunds {
  constructor(private database: PostgresDatabase) {
    database.declare(
      'CREATE SCHEMA IF NOT EXISTS payments',
      `CREATE TABLE IF NOT EXISTS payments.payments (
        id TEXT PRIMARY KEY,
        seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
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
      )`,
      // A payment stored before the provider could hold it for action has no action url (ADR 33), and one stored before a booking could
      // lapse has none of those (ADR 34). One stored before cancellations has no cancelled refundable.
      'ALTER TABLE payments.payments ADD COLUMN IF NOT EXISTS action_url TEXT',
      'ALTER TABLE payments.payments ADD COLUMN IF NOT EXISTS booking_lapsed INTEGER NOT NULL DEFAULT 0',
      'ALTER TABLE payments.payments ADD COLUMN IF NOT EXISTS cancelled_refundable INTEGER',
      'ALTER TABLE payments.payments ADD COLUMN IF NOT EXISTS listing_id TEXT',
      'ALTER TABLE payments.payments ADD COLUMN IF NOT EXISTS host_id TEXT',
      'ALTER TABLE payments.payments ADD COLUMN IF NOT EXISTS check_in TEXT',
      'ALTER TABLE payments.payments ADD COLUMN IF NOT EXISTS city TEXT',
      'ALTER TABLE payments.payments ADD COLUMN IF NOT EXISTS tourist_tax INTEGER',
      `CREATE TABLE IF NOT EXISTS payments.payment_refunds (
        id TEXT PRIMARY KEY,
        payment_id TEXT NOT NULL REFERENCES payments.payments(id),
        position INTEGER NOT NULL,
        kind TEXT NOT NULL,
        amount INTEGER NOT NULL,
        reason TEXT NOT NULL,
        by_account TEXT,
        status TEXT NOT NULL,
        provider_refund_id TEXT,
        attempts INTEGER NOT NULL DEFAULT 0,
        at TEXT NOT NULL
      )`,
      // A dispute the provider opened on a paid payment, with its outcome once it closed; kept by the provider's id of it (feature 39).
      `CREATE TABLE IF NOT EXISTS payments.payment_disputes (
        provider_dispute_id TEXT PRIMARY KEY,
        payment_id TEXT NOT NULL REFERENCES payments.payments(id),
        position INTEGER NOT NULL,
        amount INTEGER NOT NULL,
        outcome TEXT
      )`,
    );
  }

  async loadForBooking(bookingId: string): Promise<Payment | null> {
    const { rows } = await this.database.query<Row>('SELECT * FROM payments.payments WHERE booking_id = $1', [
      bookingId,
    ]);
    return rows[0] ? Payment.fromSnapshot(await this.toSnapshot(rows[0])) : null;
  }

  /** The payment the provider holds under this id: the paid one a dispute is about, since the provider names its payment (feature 39). */
  async loadForProviderPayment(providerPaymentId: string): Promise<Payment | null> {
    const { rows } = await this.database.query<Row>('SELECT * FROM payments.payments WHERE provider_payment_id = $1', [
      providerPaymentId,
    ]);
    return rows[0] ? Payment.fromSnapshot(await this.toSnapshot(rows[0])) : null;
  }

  /**
   * The paid payments, not lapsed, whose stay began by `day` and whose booking has no live payout yet, oldest first (ADR 37, ADR 38). A
   * failed payout is not live, so its booking is owed a new one. The payouts are in the same database, in the table PostgresPayouts keeps.
   */
  async findPayable(day: string): Promise<Payment[]> {
    const { rows } = await this.database.query<Row>(
      `SELECT * FROM payments.payments
       WHERE status = 'paid' AND booking_lapsed = 0 AND host_id IS NOT NULL AND check_in IS NOT NULL AND check_in <= $1
         AND NOT EXISTS (SELECT 1 FROM payments.payouts WHERE payouts.booking_id = payments.booking_id AND payouts.status <> 'failed')
       ORDER BY seq`,
      [day],
    );
    return this.toPayments(rows);
  }

  /** The payments with a refund the provider has yet to accept, oldest first (ADR 34, ADR 36). */
  async findOwedRefunds(): Promise<Payment[]> {
    const { rows } = await this.database.query<Row>(
      `SELECT * FROM payments.payments WHERE id IN (SELECT payment_id FROM payments.payment_refunds WHERE status = 'owed') ORDER BY seq`,
      [],
    );
    return this.toPayments(rows);
  }

  async save(payment: Payment): Promise<IResult<unknown>> {
    const s = payment.toSnapshot();
    const conflict = () =>
      Result.fail(new ConcurrencyConflictException('Payments', 'The payment changed since it was read'));

    if (s.version === 0) {
      // Another writer owed the booking its payment since it was read: a lost race, re-decided from a fresh read.
      const inserted = await this.database.query(
        `INSERT INTO payments.payments (id, booking_id, listing_id, host_id, check_in, city, tourist_tax, payer_id, amount, status,
           provider_payment_id, pay_url, action_url, attempts, fee, booking_lapsed, cancelled_refundable, version)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) ON CONFLICT DO NOTHING`,
        [
          s.id,
          s.bookingId,
          s.listingId,
          s.hostId,
          s.checkIn,
          s.city,
          s.touristTax,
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
          s.version + 1,
        ],
      );
      if (inserted.rowCount === 0) return conflict();
    } else {
      const updated = await this.database.query(
        `UPDATE payments.payments SET status = $1, provider_payment_id = $2, pay_url = $3, action_url = $4, attempts = $5, fee = $6,
           booking_lapsed = $7, cancelled_refundable = $8, check_in = $9, version = $10
         WHERE id = $11 AND version = $12`,
        [
          s.status,
          s.providerPaymentId,
          s.payUrl,
          s.actionUrl,
          s.attempts,
          s.fee,
          s.bookingLapsed ? 1 : 0,
          s.cancelledRefundable,
          s.checkIn,
          s.version + 1,
          s.id,
          s.version,
        ],
      );
      if (updated.rowCount === 0) return conflict();
    }

    await this.saveRefunds(s.id, s.refunds);
    await this.saveDisputes(s.id, s.disputes);
    return Result.ok();
  }

  /** Writes every dispute of the payment, in the order the payment holds them; a dispute is written once, then its outcome is kept (feature 39). */
  private async saveDisputes(paymentId: string, disputes: Dispute[]): Promise<void> {
    for (const [position, dispute] of disputes.entries()) {
      await this.database.query(
        `INSERT INTO payments.payment_disputes (provider_dispute_id, payment_id, position, amount, outcome)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (provider_dispute_id) DO UPDATE SET outcome = excluded.outcome`,
        [dispute.providerDisputeId, paymentId, position, dispute.amount, dispute.outcome],
      );
    }
  }

  /** Writes every refund of the payment, in the order the payment holds them; a refund is written once, then its state is updated. */
  private async saveRefunds(paymentId: string, refunds: RefundSnapshot[]): Promise<void> {
    for (const [position, refund] of refunds.entries()) {
      await this.database.query(
        `INSERT INTO payments.payment_refunds (id, payment_id, position, kind, amount, reason, by_account, status, provider_refund_id, attempts, at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (id) DO UPDATE SET status = excluded.status, provider_refund_id = excluded.provider_refund_id,
           attempts = excluded.attempts`,
        [
          refund.id,
          paymentId,
          position,
          refund.kind,
          refund.amount,
          refund.reason,
          refund.by,
          refund.status,
          refund.providerRefundId,
          refund.attempts,
          refund.at,
        ],
      );
    }
  }

  async statusOf(bookingId: string): Promise<PaymentStatusView | null> {
    const payment = await this.loadForBooking(bookingId);
    if (!payment) return null;
    const automatic = payment.automaticRefund;
    const closed = payment.dispute;
    const view: PaymentStatusView = {
      status: payment.status as PaymentStatusView['status'],
      verified: payment.status === PaymentStatus.PAID,
      amount: payment.amount,
      fee: payment.fee,
      refunded: payment.refunded,
      refundStatus: automatic ? automatic.status : 'none',
      disputed: payment.disputed,
      ...(closed ? { dispute: closed } : {}),
    };
    // Only a payment waiting for the traveller's action says where they act (ADR 33).
    return payment.actionUrl !== null ? { ...view, actionUrl: payment.actionUrl } : view;
  }

  async refundsOf(bookingId: string): Promise<BookingRefunds | null> {
    const payment = await this.loadForBooking(bookingId);
    if (!payment) return null;
    const refunds: BookingRefund[] = payment.refunds.map(refund => ({
      id: refund.id,
      amount: refund.amount,
      reason: refund.reason,
      by: refund.by,
      status: refund.status === 'requested' ? 'pending' : refund.status,
      at: refund.at,
    }));
    return { payerId: payment.payerId, listingId: payment.listingId, refunds };
  }

  private async toPayments(rows: Row[]): Promise<Payment[]> {
    const payments: Payment[] = [];
    for (const row of rows) payments.push(Payment.fromSnapshot(await this.toSnapshot(row)));
    return payments;
  }

  private async toSnapshot(row: Row): Promise<PaymentSnapshot> {
    const { rows: refunds } = await this.database.query<RefundRow>(
      'SELECT * FROM payments.payment_refunds WHERE payment_id = $1 ORDER BY position',
      [row.id],
    );
    const { rows: disputes } = await this.database.query<DisputeRow>(
      'SELECT * FROM payments.payment_disputes WHERE payment_id = $1 ORDER BY position',
      [row.id],
    );
    return {
      id: row.id,
      bookingId: row.booking_id,
      listingId: row.listing_id,
      hostId: row.host_id,
      checkIn: row.check_in,
      city: row.city,
      touristTax: row.tourist_tax,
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
      refunds: refunds.map(toRefund),
      disputes: disputes.map(toDispute),
      version: row.version,
    };
  }
}

function toRefund(row: RefundRow): RefundSnapshot {
  return {
    id: row.id,
    kind: row.kind as RefundKind,
    amount: row.amount,
    reason: row.reason,
    by: row.by_account,
    status: row.status as RefundStatus,
    providerRefundId: row.provider_refund_id,
    attempts: row.attempts,
    at: row.at,
  };
}

function toDispute(row: DisputeRow): Dispute {
  return {
    providerDisputeId: row.provider_dispute_id,
    amount: row.amount,
    outcome: row.outcome as DisputeOutcome | null,
  };
}
