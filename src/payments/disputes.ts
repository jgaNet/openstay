import type { Database } from '../database';
import type { EventApplier } from './webhook-events';
import { eventTime, type ProviderEvent } from './webhooks';

/** The dispute events the provider sends: a bank took a payment back, and the dispute was closed, won or lost. */
const DISPUTE_EVENTS = ['dispute.created', 'dispute.closed'];

/** The outcomes a closed dispute has: the payment stands, or the disputed amount is gone. */
const OUTCOMES = ['won', 'lost'];

/**
 * The disputes of payments, from the provider's webhooks. `dispute.created` opens a dispute, which holds the payout of its booking
 * (see `Payouts`) until it closes. `dispute.closed` closes it, `won` or `lost`. A lost dispute takes the disputed amount from the
 * host's statement, and the host is paid nothing more for the booking: a payout not yet sent is dropped. A payout already paid is
 * not taken back here; the statement shows the amount instead.
 *
 * A dispute is kept once, by the provider's `id`: a repeat, or an event that comes after a dispute already closed, changes nothing.
 * A `dispute.closed` that arrives before its `dispute.created` is kept closed, so the late `created` does not reopen it. An event
 * for a payment not kept here, or one with no valid data, changes nothing.
 */
export class Disputes implements EventApplier {
  constructor(private readonly database: Database) {}

  async apply(event: ProviderEvent): Promise<void> {
    if (!DISPUTE_EVENTS.includes(event.type)) {
      return;
    }
    const { id, payment, amount, outcome } = event.data;
    if (
      typeof id !== 'string' ||
      typeof payment !== 'string' ||
      typeof amount !== 'number' ||
      !Number.isSafeInteger(amount) ||
      amount < 0
    ) {
      return;
    }
    const kept = await this.database.get<{ booking_id: string }>('SELECT booking_id FROM payments WHERE id = ?', [
      payment,
    ]);
    if (kept === undefined) {
      return;
    }
    const at = eventTime(event);

    if (event.type === 'dispute.created') {
      await this.database.run(
        `INSERT INTO disputes (id, payment_id, booking_id, amount, outcome, opened_at, closed_at)
         VALUES (?, ?, ?, ?, NULL, ?, NULL) ON CONFLICT DO NOTHING`,
        [id, payment, kept.booking_id, amount, at],
      );
      return;
    }

    if (typeof outcome !== 'string' || !OUTCOMES.includes(outcome)) {
      return;
    }
    const known = await this.database.get<{ outcome: string | null }>('SELECT outcome FROM disputes WHERE id = ?', [
      id,
    ]);
    if (known !== undefined) {
      if (known.outcome !== null) {
        return;
      }
      await this.database.run('UPDATE disputes SET outcome = ?, closed_at = ? WHERE id = ?', [outcome, at, id]);
    } else {
      await this.database.run(
        `INSERT INTO disputes (id, payment_id, booking_id, amount, outcome, opened_at, closed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, payment, kept.booking_id, amount, outcome, at, at],
      );
    }
    if (outcome === 'lost') {
      await this.database.run(`DELETE FROM payouts WHERE booking_id = ? AND status = 'requested'`, [kept.booking_id]);
      // A batch not yet answered that is left with no payouts is dropped too.
      await this.database.run(
        `DELETE FROM payout_batches AS b WHERE b.status = 'requested' AND b.provider_id IS NULL
           AND NOT EXISTS (SELECT 1 FROM payouts AS p WHERE p.batch_id = b.id)`,
      );
    }
  }
}
