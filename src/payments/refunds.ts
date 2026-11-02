import type { DatabaseSync } from 'node:sqlite';
import { inWriteTransaction } from '../database';
import type { EventApplier } from './webhook-events';
import type { PaymentProvider } from './provider';
import type { ProviderEvent } from './webhooks';

/** The refund events the provider sends: a refund OpenStay asked for succeeded or failed. */
const REFUND_EVENTS = ['refund.succeeded', 'refund.failed'];

/**
 * The refunds of payments made for lapsed bookings. A payment that succeeds for a booking that has lapsed is refunded in
 * full: `settle` asks the provider for it, with the booking's id as the reference, and keeps the refund as the provider
 * opened it, `pending`. The provider's `refund.succeeded` and `refund.failed` webhooks then give it its final status.
 *
 * A payment has at most one refund pending or succeeded, so a refund that failed, or a request the provider refused, is asked
 * again with the next idempotency key (`refund:<payment>:<n>`, where `n` counts the answers given so far). A request with no
 * usable answer is sent again with the same key, which the provider answers with its first answer.
 */
export class Refunds implements EventApplier {
  /** `provider` is `undefined` on a server with no provider: nothing is asked, and the webhooks still apply. */
  constructor(
    private readonly database: DatabaseSync,
    private readonly provider: PaymentProvider | undefined,
  ) {}

  /**
   * Applies `refund.succeeded` and `refund.failed`: the refund is kept with its status. A webhook may come before OpenStay has
   * the provider's answer to its request, so the refund is kept here too, if its payment and reference are ones kept, and the
   * answer then changes nothing. A refund already succeeded or failed is never changed. Any other event changes nothing.
   */
  apply(event: ProviderEvent): void {
    if (!REFUND_EVENTS.includes(event.type)) {
      return;
    }
    const { id, payment, amount, reference } = event.data;
    if (
      typeof id !== 'string' ||
      typeof payment !== 'string' ||
      typeof reference !== 'string' ||
      typeof amount !== 'number' ||
      !Number.isSafeInteger(amount) ||
      amount < 0
    ) {
      return;
    }
    const status = event.type === 'refund.succeeded' ? 'succeeded' : 'failed';
    this.database
      .prepare(
        `INSERT INTO refunds (id, payment_id, booking_id, amount, status, created_at)
         SELECT ?, p.id, p.booking_id, ?, ?, ? FROM payments AS p WHERE p.id = ? AND p.booking_id = ?
         ON CONFLICT (id) DO UPDATE SET status = excluded.status WHERE refunds.status = 'pending'`,
      )
      .run(id, amount, status, new Date().toISOString(), payment, reference);
  }

  /**
   * Asks the provider for each refund still owed: a paid payment of a lapsed booking with no refund pending or succeeded. A
   * request is kept if the provider accepted it, and counted whether it was accepted or refused. One with no usable answer is
   * left for the next round. Stops between requests once `signal` aborts.
   */
  async settle(signal: AbortSignal): Promise<void> {
    if (this.provider === undefined) {
      return;
    }
    const owed = this.database
      .prepare(
        `SELECT p.id, p.booking_id, p.amount, p.refund_attempts FROM payments AS p
           JOIN bookings AS b ON b.id = p.booking_id
          WHERE p.status = 'paid' AND b.status = 'lapsed'
            AND NOT EXISTS (SELECT 1 FROM refunds AS r WHERE r.payment_id = p.id AND r.status IN ('pending', 'succeeded'))
          ORDER BY p.created_at, p.rowid`,
      )
      .all() as { id: string; booking_id: string; amount: number; refund_attempts: number }[];
    for (const payment of owed) {
      if (signal.aborted) {
        return;
      }
      const key = `refund:${payment.id}:${payment.refund_attempts + 1}`;
      const answer = await this.provider.requestRefund(payment.id, payment.amount, payment.booking_id, key);
      if (answer.kind === 'unanswered') {
        continue;
      }
      inWriteTransaction(this.database, () => {
        if (answer.kind === 'accepted') {
          const { refund } = answer;
          this.database
            .prepare(
              `INSERT INTO refunds (id, payment_id, booking_id, amount, status, created_at)
               VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
            )
            .run(refund.id, payment.id, payment.booking_id, refund.amount, refund.status, new Date().toISOString());
        }
        this.database.prepare('UPDATE payments SET refund_attempts = refund_attempts + 1 WHERE id = ?').run(payment.id);
      });
    }
  }
}
