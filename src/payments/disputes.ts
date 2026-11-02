import type { DatabaseSync } from 'node:sqlite';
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
  constructor(private readonly database: DatabaseSync) {}

  apply(event: ProviderEvent): void {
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
    const kept = this.database.prepare('SELECT booking_id FROM payments WHERE id = ?').get(payment) as
      { booking_id: string } | undefined;
    if (kept === undefined) {
      return;
    }
    const at = eventTime(event);

    if (event.type === 'dispute.created') {
      this.database
        .prepare(
          `INSERT INTO disputes (id, payment_id, booking_id, amount, outcome, opened_at, closed_at)
           VALUES (?, ?, ?, ?, NULL, ?, NULL) ON CONFLICT DO NOTHING`,
        )
        .run(id, payment, kept.booking_id, amount, at);
      return;
    }

    if (typeof outcome !== 'string' || !OUTCOMES.includes(outcome)) {
      return;
    }
    const known = this.database.prepare('SELECT outcome FROM disputes WHERE id = ?').get(id) as
      { outcome: string | null } | undefined;
    if (known !== undefined) {
      if (known.outcome !== null) {
        return;
      }
      this.database.prepare('UPDATE disputes SET outcome = ?, closed_at = ? WHERE id = ?').run(outcome, at, id);
    } else {
      this.database
        .prepare(
          `INSERT INTO disputes (id, payment_id, booking_id, amount, outcome, opened_at, closed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(id, payment, kept.booking_id, amount, outcome, at, at);
    }
    if (outcome === 'lost') {
      this.database.prepare(`DELETE FROM payouts WHERE booking_id = ? AND status = 'requested'`).run(kept.booking_id);
    }
  }
}
