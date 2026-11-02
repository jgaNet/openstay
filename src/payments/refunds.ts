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

/**
 * The refunds of payments made after their booking lapsed. A payment that succeeds for a lapsed booking is refunded in full:
 * `send` opens a refund for each such payment that has no live refund (one opening, pending or succeeded), and asks the
 * provider for every refund not yet answered. A request the provider refuses leaves its refund opening, and the next `send`
 * asks again with the same key, so the provider makes one refund however many times it is asked. A refund the provider
 * reports failed leaves its payment without a live refund, so the next `send` asks again, for a new refund.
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
        const owed = this.database
          .prepare(
            `SELECT p.id, p.booking_id, p.amount FROM payments p JOIN bookings b ON b.id = p.booking_id
              WHERE p.status = 'succeeded' AND b.status = 'lapsed'
                AND NOT EXISTS (SELECT 1 FROM refunds r WHERE r.payment_id = p.id AND r.status IN ('opening', 'pending', 'succeeded'))
              ORDER BY p.rowid`,
          )
          .all() as unknown as { id: string; booking_id: string; amount: number }[];
        const open = this.database.prepare(
          'INSERT INTO refunds (id, payment_id, booking_id, provider_id, amount, status, created_at) VALUES (?, ?, ?, NULL, ?, ?, ?)',
        );
        const at = new Date().toISOString();
        for (const payment of owed) {
          open.run(randomUUID(), payment.id, payment.booking_id, payment.amount, 'opening', at);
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
