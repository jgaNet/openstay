import type { Database } from '../database';
import { issueReceipt } from './receipt-store';

/**
 * A payment that is owed money back now, by a cancellation or a lapse, and how much: more than 0, and no such refund of it
 * is pending.
 */
export interface OwedRefund {
  readonly paymentId: string;
  readonly bookingId: string;
  /** What to ask the provider to refund, in cents. */
  readonly amount: number;
  /** How many such refunds the payment has had, the failed ones too. Each ask after a failure is made with a key of its own. */
  readonly attempts: number;
}

/** A refund a host asked for that the provider has not taken yet: owed until one of its refunds is pending or succeeded. */
export interface OwedHostRefund {
  readonly id: string;
  readonly paymentId: string;
  readonly bookingId: string;
  readonly amount: number;
  /** How many refunds of it the provider was asked for, the failed ones too. */
  readonly attempts: number;
}

/** A refund the provider accepted, as it is kept: `pending` until the provider says otherwise. */
export interface KeptRefund {
  readonly id: string;
  readonly paymentId: string;
  readonly bookingId: string;
  readonly amount: number;
  readonly createdAt: string;
  /** The host refund this one is for. Only a refund a host asked for has one. */
  readonly hostRefundId?: string;
}

/** A refund a host asked for, as it is kept. */
export interface NewHostRefund {
  readonly id: string;
  readonly bookingId: string;
  readonly paymentId: string;
  readonly amount: number;
  readonly reason: string;
  readonly byAccountId: string;
  readonly createdAt: string;
}

/**
 * A refund a host asked for, as it stands: `owed` until the provider has one of its refunds pending, `pending` while that
 * refund is with the provider, and `refunded` once the provider says it succeeded.
 */
export interface HostRefund {
  readonly id: string;
  readonly amount: number;
  readonly reason: string;
  readonly byAccountId: string;
  readonly status: 'owed' | 'pending' | 'refunded';
  readonly createdAt: string;
}

/** What the refunds of a booking, or of a payment, stand at: what the provider says is refunded, and what is pending at it. */
export interface RefundTotals {
  readonly refunded: number;
  readonly pending: number;
}

interface OwedRow {
  payment_id: string;
  booking_id: string;
  amount: number;
  booking_status: 'lapsed' | 'cancelled';
  refundable: number | null;
  refunded: number;
  pending: number;
  attempts: number;
}

interface HostRow {
  id: string;
  amount: number;
  reason: string;
  by_account_id: string;
  created_at: string;
  refunded: number;
  pending: number;
}

/**
 * Reads and writes refunds in the database. There are two kinds: the refunds a cancelled or lapsed booking owes, which
 * OpenStay asks for by itself, and the refunds a host asked for, each of which is kept with the refunds the provider took
 * for it. A payment's refunds of both kinds count together toward what it was paid.
 */
export class RefundStore {
  constructor(private readonly db: Database) {}

  /**
   * The payments owed money back by a cancellation or a lapse, the oldest first. A payment that succeeded for a lapsed
   * booking is owed all of it; one that succeeded for a cancelled booking is owed its refundable amount, or what is left of
   * it. Either is less what the provider has refunded of that kind already. A payment with such a refund pending is left
   * alone until the provider says how it went.
   */
  async owed(): Promise<OwedRefund[]> {
    const rows = await this.db.all<OwedRow>(
      `SELECT payments.id AS payment_id, payments.booking_id, payments.amount, bookings.status AS booking_status,
           bookings.refundable,
           COALESCE((SELECT SUM(refunds.amount) FROM refunds
             WHERE refunds.payment_id = payments.id AND refunds.status = 'succeeded' AND refunds.host_refund_id IS NULL), 0)
             AS refunded,
           (EXISTS (SELECT 1 FROM refunds WHERE refunds.payment_id = payments.id AND refunds.status = 'pending'
             AND refunds.host_refund_id IS NULL))::integer AS pending,
           (SELECT COUNT(*) FROM refunds WHERE refunds.payment_id = payments.id AND refunds.host_refund_id IS NULL)
             AS attempts
         FROM payments
         JOIN bookings ON bookings.id = payments.booking_id
         WHERE payments.status = 'succeeded' AND bookings.status IN ('lapsed', 'cancelled')
         ORDER BY payments.seq`,
    );
    const owed: OwedRefund[] = [];
    for (const row of rows) {
      if (row.pending !== 0) {
        continue;
      }
      const due = row.booking_status === 'lapsed' ? row.amount : Math.min(row.refundable ?? 0, row.amount);
      const amount = due - row.refunded;
      if (amount > 0) {
        owed.push({ paymentId: row.payment_id, bookingId: row.booking_id, amount, attempts: row.attempts });
      }
    }
    return owed;
  }

  /**
   * The host refunds the provider has not taken yet, the oldest first: those with no refund of theirs pending or succeeded.
   * A failed refund leaves its host refund owed again.
   */
  async hostOwed(): Promise<OwedHostRefund[]> {
    const rows = await this.db.all<{
      id: string;
      payment_id: string;
      booking_id: string;
      amount: number;
      attempts: number;
    }>(
      `SELECT host_refunds.id, host_refunds.payment_id, host_refunds.booking_id, host_refunds.amount,
           (SELECT COUNT(*) FROM refunds WHERE refunds.host_refund_id = host_refunds.id) AS attempts
         FROM host_refunds
         WHERE NOT EXISTS (SELECT 1 FROM refunds WHERE refunds.host_refund_id = host_refunds.id
           AND refunds.status IN ('pending', 'succeeded'))
         ORDER BY host_refunds.seq`,
    );
    return rows.map(row => ({
      id: row.id,
      paymentId: row.payment_id,
      bookingId: row.booking_id,
      amount: row.amount,
      attempts: row.attempts,
    }));
  }

  /** Keeps a host refund, owed until the provider takes it. Keeping one already kept is an error: each has its own id. */
  async addHost(refund: NewHostRefund): Promise<void> {
    await this.db.run(
      'INSERT INTO host_refunds (id, booking_id, payment_id, amount, reason, by_account_id, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [
        refund.id,
        refund.bookingId,
        refund.paymentId,
        refund.amount,
        refund.reason,
        refund.byAccountId,
        refund.createdAt,
      ],
    );
  }

  /** The host refunds of a booking, the oldest first, each with its status as the provider's refunds say. */
  async hostRefunds(bookingId: string): Promise<HostRefund[]> {
    const rows = await this.db.all<HostRow>(
      `SELECT host_refunds.id, host_refunds.amount, host_refunds.reason, host_refunds.by_account_id, host_refunds.created_at,
           (EXISTS (SELECT 1 FROM refunds WHERE refunds.host_refund_id = host_refunds.id AND refunds.status = 'succeeded'))::integer
             AS refunded,
           (EXISTS (SELECT 1 FROM refunds WHERE refunds.host_refund_id = host_refunds.id AND refunds.status = 'pending'))::integer
             AS pending
         FROM host_refunds WHERE host_refunds.booking_id = $1 ORDER BY host_refunds.created_at, host_refunds.seq`,
      [bookingId],
    );
    return rows.map(row => ({
      id: row.id,
      amount: row.amount,
      reason: row.reason,
      byAccountId: row.by_account_id,
      status: row.refunded !== 0 ? 'refunded' : row.pending !== 0 ? 'pending' : 'owed',
      createdAt: row.created_at,
    }));
  }

  /** The total of the host refunds of a payment, in cents, each counted once whatever its status. */
  async hostAmountOn(paymentId: string): Promise<number> {
    const row = await this.db.get<{ total: number }>(
      'SELECT COALESCE(SUM(amount), 0) AS total FROM host_refunds WHERE payment_id = $1',
      [paymentId],
    );
    return row?.total ?? 0;
  }

  /** The total of the host refunds of a booking, in cents, each counted once whatever its status. */
  async hostAmountOf(bookingId: string): Promise<number> {
    const row = await this.db.get<{ total: number }>(
      'SELECT COALESCE(SUM(amount), 0) AS total FROM host_refunds WHERE booking_id = $1',
      [bookingId],
    );
    return row?.total ?? 0;
  }

  /** Keeps a refund the provider accepted, as `pending`. Keeping one already kept changes nothing. */
  async keep(refund: KeptRefund): Promise<void> {
    await this.db.run(
      "INSERT INTO refunds (id, payment_id, booking_id, amount, status, created_at, host_refund_id) VALUES ($1, $2, $3, $4, 'pending', $5, $6) ON CONFLICT DO NOTHING",
      [refund.id, refund.paymentId, refund.bookingId, refund.amount, refund.createdAt, refund.hostRefundId ?? null],
    );
  }

  /**
   * The provider says the refund succeeded, at `at`, when its webhook was handled. Success is final for a refund, and a
   * failed one may still succeed. An unknown refund changes nothing.
   */
  async markSucceeded(id: string, at: string): Promise<void> {
    // The receipt of a success is kept with it, in one transaction, and only for a success that is new.
    await this.db.transaction(async () => {
      const changed = await this.db.run(
        "UPDATE refunds SET status = 'succeeded', succeeded_at = $1 WHERE id = $2 AND status != 'succeeded'",
        [at, id],
      );
      if (changed === 1) {
        await issueReceipt(this.db, 'refund', id, at);
      }
    });
  }

  /**
   * The provider says the refund failed. Only a pending refund can fail: a succeeded one stays refunded. An unknown refund
   * changes nothing.
   */
  async markFailed(id: string): Promise<void> {
    await this.db.run("UPDATE refunds SET status = 'failed' WHERE id = $1 AND status = 'pending'", [id]);
  }

  /**
   * Whether a refund of the booking is still to settle: one pending at the provider, or one owed and not yet asked for, of
   * either kind. Until it does, what the booking has refunded is not known for sure.
   */
  async isUnsettled(bookingId: string): Promise<boolean> {
    return (
      (await this.totals(bookingId)).pending > 0 ||
      (await this.owed()).some(owed => owed.bookingId === bookingId) ||
      (await this.hostOwed()).some(owed => owed.bookingId === bookingId)
    );
  }

  /** What the refunds of the booking `bookingId` stand at, of both kinds: what the provider has refunded, and what is pending. */
  async totals(bookingId: string): Promise<RefundTotals> {
    return this.totalsWhere('booking_id = $1', bookingId);
  }

  /** What the refunds of the booking `bookingId` stand at, of the kind a cancellation or a lapse owes: no host refund's. */
  async automaticTotals(bookingId: string): Promise<RefundTotals> {
    return this.totalsWhere('booking_id = $1 AND host_refund_id IS NULL', bookingId);
  }

  private async totalsWhere(condition: string, bookingId: string): Promise<RefundTotals> {
    const row = await this.db.get<{ refunded: number; pending: number }>(
      `SELECT COALESCE(SUM(CASE WHEN status = 'succeeded' THEN amount END), 0) AS refunded,
           COALESCE(SUM(CASE WHEN status = 'pending' THEN amount END), 0) AS pending
         FROM refunds WHERE ${condition}`,
      [bookingId],
    );
    return { refunded: row?.refunded ?? 0, pending: row?.pending ?? 0 };
  }
}
