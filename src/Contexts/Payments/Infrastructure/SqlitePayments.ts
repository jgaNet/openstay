import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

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
export class SqlitePayments implements IPayments, IPaymentStatuses, IPaymentRefunds {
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
    // lapse, or before its refund, has none of those (ADR 34). One stored before cancellations has no cancelled refundable. The refund
    // columns of the first version of a refund are no longer written: their refund is moved into `payment_refunds` below (ADR 36).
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
      ['listing_id', 'TEXT'],
      ['host_id', 'TEXT'],
      ['check_in', 'TEXT'],
      ['city', 'TEXT'],
      ['tourist_tax', 'INTEGER'],
    ];
    for (const [name, type] of added) {
      if (!columns.includes(name)) database.connection.exec(`ALTER TABLE payments ADD COLUMN ${name} ${type};`);
    }
    if (!columns.includes('refund_amount')) {
      database.connection.exec(`UPDATE payments SET refund_amount = amount WHERE refund_status <> 'none';`);
      database.connection.exec(`UPDATE payments SET refunded = amount WHERE refund_status = 'refunded';`);
    }
    database.connection.exec(`
      CREATE TABLE IF NOT EXISTS payment_refunds (
        id TEXT PRIMARY KEY,
        payment_id TEXT NOT NULL REFERENCES payments(id),
        position INTEGER NOT NULL,
        kind TEXT NOT NULL,
        amount INTEGER NOT NULL,
        reason TEXT NOT NULL,
        by_account TEXT,
        status TEXT NOT NULL,
        provider_refund_id TEXT,
        attempts INTEGER NOT NULL DEFAULT 0,
        at TEXT NOT NULL
      );
    `);
    // A refund the first version of a payment held in its own columns is the payment's one refund, owed by a lapse or a cancellation
    // (ADR 34, ADR 35); it becomes a row of its own once, and its time is when it was moved, since the first version kept none.
    // A dispute the provider opened on a paid payment, with its outcome once it closed; kept by the provider's id of it (feature 39).
    database.connection.exec(`
      CREATE TABLE IF NOT EXISTS payment_disputes (
        provider_dispute_id TEXT PRIMARY KEY,
        payment_id TEXT NOT NULL REFERENCES payments(id),
        position INTEGER NOT NULL,
        amount INTEGER NOT NULL,
        outcome TEXT
      );
    `);
    database.connection.exec(`
      INSERT INTO payment_refunds (id, payment_id, position, kind, amount, reason, by_account, status, provider_refund_id, attempts, at)
      SELECT lower(hex(randomblob(16))), id, 0,
        CASE WHEN cancelled_refundable IS NOT NULL THEN 'cancellation' ELSE 'lapse' END,
        refund_amount,
        CASE WHEN cancelled_refundable IS NOT NULL THEN 'Booking cancelled' ELSE 'Booking lapsed' END,
        NULL, refund_status, refund_id, refund_attempts, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      FROM payments
      WHERE refund_status <> 'none' AND NOT EXISTS (SELECT 1 FROM payment_refunds r WHERE r.payment_id = payments.id);
    `);
  }

  async loadForBooking(bookingId: string): Promise<Payment | null> {
    const row = this.database.connection.prepare('SELECT * FROM payments WHERE booking_id = ?').get(bookingId) as
      Row | undefined;
    return row ? Payment.fromSnapshot(this.toSnapshot(row)) : null;
  }

  /** The payment the provider holds under this id: the paid one a dispute is about, since the provider names its payment (feature 39). */
  async loadForProviderPayment(providerPaymentId: string): Promise<Payment | null> {
    const row = this.database.connection
      .prepare('SELECT * FROM payments WHERE provider_payment_id = ?')
      .get(providerPaymentId) as Row | undefined;
    return row ? Payment.fromSnapshot(this.toSnapshot(row)) : null;
  }

  /**
   * The paid payments, not lapsed, whose stay began by `day` and whose booking has no live payout yet, oldest first (ADR 37, ADR 38). A
   * failed payout is not live, so its booking is owed a new one. The payouts are in the same database, in the table SqlitePayouts keeps.
   */
  async findPayable(day: string): Promise<Payment[]> {
    const rows = this.database.connection
      .prepare(
        `SELECT * FROM payments
         WHERE status = 'paid' AND booking_lapsed = 0 AND host_id IS NOT NULL AND check_in IS NOT NULL AND check_in <= ?
           AND NOT EXISTS (SELECT 1 FROM payouts WHERE payouts.booking_id = payments.booking_id AND payouts.status <> 'failed')
         ORDER BY rowid`,
      )
      .all(day) as Row[];
    return rows.map(row => Payment.fromSnapshot(this.toSnapshot(row)));
  }

  /** The payments with a refund the provider has yet to accept, oldest first (ADR 34, ADR 36). */
  async findOwedRefunds(): Promise<Payment[]> {
    const rows = this.database.connection
      .prepare(
        `SELECT * FROM payments WHERE id IN (SELECT payment_id FROM payment_refunds WHERE status = 'owed') ORDER BY rowid`,
      )
      .all() as Row[];
    return rows.map(row => Payment.fromSnapshot(this.toSnapshot(row)));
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
            `INSERT INTO payments (id, booking_id, listing_id, host_id, check_in, city, tourist_tax, payer_id, amount, status, provider_payment_id,
               pay_url, action_url, attempts, fee, booking_lapsed, cancelled_refundable, version)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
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
          );
      } catch {
        // Another writer owed the booking its payment since it was read: a lost race, re-decided from a fresh read.
        return conflict();
      }
    } else {
      const updated = connection
        .prepare(
          `UPDATE payments SET status = ?, provider_payment_id = ?, pay_url = ?, action_url = ?, attempts = ?, fee = ?,
             booking_lapsed = ?, cancelled_refundable = ?, check_in = ?, version = ?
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
          s.checkIn,
          s.version + 1,
          s.id,
          s.version,
        );
      if (updated.changes === 0) return conflict();
    }

    this.saveRefunds(s.id, s.refunds);
    this.saveDisputes(s.id, s.disputes);
    return Result.ok();
  }

  /** Writes every dispute of the payment, in the order the payment holds them; a dispute is written once, then its outcome is kept (feature 39). */
  private saveDisputes(paymentId: string, disputes: Dispute[]): void {
    const upsert = this.database.connection.prepare(
      `INSERT INTO payment_disputes (provider_dispute_id, payment_id, position, amount, outcome)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(provider_dispute_id) DO UPDATE SET outcome = excluded.outcome`,
    );
    disputes.forEach((dispute, position) =>
      upsert.run(dispute.providerDisputeId, paymentId, position, dispute.amount, dispute.outcome),
    );
  }

  /** Writes every refund of the payment, in the order the payment holds them; a refund is written once, then its state is updated. */
  private saveRefunds(paymentId: string, refunds: RefundSnapshot[]): void {
    const upsert = this.database.connection.prepare(
      `INSERT INTO payment_refunds (id, payment_id, position, kind, amount, reason, by_account, status, provider_refund_id, attempts, at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET status = excluded.status, provider_refund_id = excluded.provider_refund_id,
         attempts = excluded.attempts`,
    );
    refunds.forEach((refund, position) =>
      upsert.run(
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
      ),
    );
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

  private toSnapshot(row: Row): PaymentSnapshot {
    const refunds = this.database.connection
      .prepare('SELECT * FROM payment_refunds WHERE payment_id = ? ORDER BY position')
      .all(row.id) as RefundRow[];
    const disputes = this.database.connection
      .prepare('SELECT * FROM payment_disputes WHERE payment_id = ? ORDER BY position')
      .all(row.id) as DisputeRow[];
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
