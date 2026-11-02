import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Refusal } from '../errors';
import { inTransaction } from '../transactions';
import { PaymentProvider } from './provider';

/** A refund's status: opening (asked, not yet answered with its id), pending (under way at the provider), succeeded or failed. */
export type RefundStatus = 'opening' | 'pending' | 'succeeded' | 'failed';

/** A refund the provider reports, by its own id and the id of the payment it refunds there. */
export interface ProviderRefundEvent {
  id: string;
  payment: string;
}

/** A refund's status as a booking reads it: `owed` (not yet asked), `pending` (asked, not yet said succeeded), or `refunded`. */
export type BookingRefundStatus = 'owed' | 'pending' | 'refunded';

/** The payment rows `send` works from: a payment that succeeded, its booking's state, and what was already refunded of it. */
interface PaidRow {
  id: string;
  booking_id: string;
  amount: number;
  booking_status: 'lapsed' | 'cancelled';
  refundable: number | null;
  refunded: number;
}

/**
 * What is still to refund of a paid payment, in cents. A payment of a lapsed booking is refunded in full. A payment of a
 * cancelled booking is refunded what the cancellation left refundable, or what was paid if less. Either way, what was already
 * refunded is taken off, so the total never exceeds what was paid.
 */
function stillOwed(row: PaidRow): number {
  const due = row.booking_status === 'lapsed' ? row.amount : Math.min(row.refundable ?? 0, row.amount);
  return due - row.refunded;
}

/** The amount refunded so far for a booking: the refunds the provider said succeeded. */
export function refundedOf(database: DatabaseSync, bookingId: string): number {
  const row = database
    .prepare("SELECT COALESCE(SUM(amount), 0) AS total FROM refunds WHERE booking_id = ? AND status = 'succeeded'")
    .get(bookingId) as unknown as { total: number };
  return row.total;
}

/**
 * What a cancelled booking's refund reads, as `{ amount, status }`. A booking with no succeeded payment has nothing to refund
 * through the application: it is `owed` the refundable amount, as the cancellation left it. A paid one is owed its refundable
 * amount, or what was paid if less. It reads `refunded` only once the refunds of that amount have succeeded at the provider,
 * `pending` while a refund is asked for or under way, and `owed` otherwise (a zero amount is owed nothing, and sends nothing).
 */
export function refundStateOf(
  database: DatabaseSync,
  bookingId: string,
  refundable: number,
): { amount: number; status: BookingRefundStatus } {
  const paid = database
    .prepare(
      "SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS total FROM payments WHERE booking_id = ? AND status = 'succeeded'",
    )
    .get(bookingId) as unknown as { n: number; total: number };
  if (paid.n === 0) {
    return { amount: refundable, status: 'owed' };
  }
  const amount = Math.min(refundable, paid.total);
  if (amount === 0) {
    return { amount, status: 'owed' };
  }
  if (refundedOf(database, bookingId) >= amount) {
    return { amount, status: 'refunded' };
  }
  const live = database
    .prepare("SELECT 1 FROM refunds WHERE booking_id = ? AND status IN ('opening', 'pending')")
    .get(bookingId);
  return { amount, status: live === undefined ? 'owed' : 'pending' };
}

/**
 * The refunds of paid bookings that were lapsed or cancelled. A payment that succeeds for a lapsed booking is refunded in full;
 * a paid booking that is cancelled is refunded its refundable amount, or what was paid if less (see `stillOwed`). `send` opens a
 * refund, of what is still owed, for each such payment that has no live refund (one opening or pending), and asks the provider
 * for every refund not yet answered. A request the provider refuses leaves its refund opening, and the next `send` asks again
 * with the same key, so the provider makes one refund however many times it is asked. A refund the provider reports failed
 * leaves its payment without a live refund, so the next `send` asks again, for a new refund. A refund the provider reports
 * succeeded counts towards what was refunded, so nothing is refunded twice.
 */
export class Refunds {
  constructor(
    private readonly database: DatabaseSync,
    private readonly provider: PaymentProvider | undefined,
  ) {}

  /** Opens and asks, as described on the class. Refusals are kept for the next run; nothing else is thrown past this. */
  async send(): Promise<void> {
    if (this.provider === undefined) {
      return;
    }
    const asks = inTransaction(
      this.database,
      () => {
        const paid = this.database
          .prepare(
            `SELECT p.id, p.booking_id, p.amount, b.status AS booking_status, b.refundable,
                    (SELECT COALESCE(SUM(r.amount), 0) FROM refunds r
                      WHERE r.payment_id = p.id AND r.status = 'succeeded') AS refunded
               FROM payments p JOIN bookings b ON b.id = p.booking_id
              WHERE p.status = 'succeeded' AND b.status IN ('lapsed', 'cancelled')
                AND NOT EXISTS (SELECT 1 FROM refunds r WHERE r.payment_id = p.id AND r.status IN ('opening', 'pending'))
              ORDER BY p.rowid`,
          )
          .all() as unknown as PaidRow[];
        const open = this.database.prepare(
          'INSERT INTO refunds (id, payment_id, booking_id, provider_id, amount, status, created_at) VALUES (?, ?, ?, NULL, ?, ?, ?)',
        );
        const at = new Date().toISOString();
        for (const payment of paid) {
          const amount = stillOwed(payment);
          if (amount > 0) {
            open.run(randomUUID(), payment.id, payment.booking_id, amount, 'opening', at);
          }
        }
        return this.database
          .prepare(
            `SELECT r.id, r.booking_id, r.amount, p.provider_id AS payment_provider_id
               FROM refunds r JOIN payments p ON p.id = r.payment_id
              WHERE r.status = 'opening' ORDER BY r.created_at, r.id`,
          )
          .all() as unknown as {
          id: string;
          booking_id: string;
          amount: number;
          payment_provider_id: string;
        }[];
      },
      'IMMEDIATE',
    );
    for (const ask of asks) {
      let answered: { id: string };
      try {
        answered = await this.provider.createRefund(ask.payment_provider_id, ask.amount, ask.booking_id, ask.id);
      } catch (error) {
        if (error instanceof Refusal) {
          continue;
        }
        throw error;
      }
      // The provider's answer is kept only while the refund is still opening: a webhook that already reported it is the later word.
      this.database
        .prepare("UPDATE refunds SET status = 'pending', provider_id = ? WHERE id = ? AND status = 'opening'")
        .run(answered.id, ask.id);
    }
  }

  /**
   * Applies the provider's report of a refund: `succeeded`, or `failed`. It reaches the refund it is about, a live one of the
   * payment the event names (by the provider's id, or still without one): a refund not held, or no longer live, changes nothing.
   */
  applyReport(report: ProviderRefundEvent, outcome: 'succeeded' | 'failed'): void {
    this.database
      .prepare(
        `UPDATE refunds SET status = ?, provider_id = ?
          WHERE status IN ('opening', 'pending') AND (provider_id IS NULL OR provider_id = ?)
            AND payment_id = (SELECT id FROM payments WHERE provider_id = ?)`,
      )
      .run(outcome, report.id, report.id, report.payment);
  }
}
