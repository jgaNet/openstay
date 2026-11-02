import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Account } from '../accounts/accounts';
import { inWriteTransaction } from '../database';
import { HttpError } from '../http';
import type { PaymentProvider, PayoutStatus } from './provider';
import type { EventApplier } from './webhook-events';
import { eventTime, type ProviderEvent } from './webhooks';

/** The payout events the provider sends: a payout OpenStay made was paid, or failed. */
const PAYOUT_EVENTS = ['payout.paid', 'payout.failed'];

/** The statuses a refund counts toward what its payment has refunded: asked for and granted, or granted and succeeded. */
const COUNTED = `('requested', 'pending', 'succeeded')`;

/** The statuses a payout is live in: asked for, accepted, or paid. A booking has at most one live payout. */
const LIVE = `('requested', 'pending', 'paid')`;

/**
 * Whether a booking's payout is held for a dispute: one still open, or one lost, which leaves the host nothing more to be paid.
 * `booking` is the column holding the booking's id in the query it is put in.
 */
const HELD_FOR_DISPUTE = (booking: string) =>
  `EXISTS (SELECT 1 FROM disputes AS d WHERE d.booking_id = ${booking} AND (d.outcome IS NULL OR d.outcome = 'lost'))`;

/** A payout as a host lists it: its id, the bookings it pays for, the amount in cents, its status and when it was made. */
export interface HostPayout {
  id: string;
  bookingIds: string[];
  amount: number;
  status: 'pending' | 'paid' | 'failed';
  at: string;
}

/**
 * What a host is paid for each paid booking: the booking's total, less the provider's fee for its payment, less what has been
 * refunded of it. A booking is paid once its check-in date has begun (UTC), if it is confirmed or cancelled after it was paid,
 * never if it lapsed, and only to a host whose payout account is enabled. The host is paid through the provider, with the
 * booking's id as the reference, by a payout kept as `requested` first, so a crash cannot pay it twice: a booking has at most one
 * live payout, `requested`, `pending` or `paid`. The provider's answer makes it `pending`; its `payout.paid` and `payout.failed`
 * webhooks make it final. A payout the provider refused made nothing, so its request is dropped and the next round decides it
 * afresh.
 *
 * A payout that failed made nothing: what it carried is owed again, and the next round pays it by a new payout for the same
 * amount, while the host's account is enabled. So a failed payout and the one that replaces it never both read `paid`. A request
 * not yet answered is not sent again while the host's account is disabled, and waits for it to be enabled.
 *
 * A refund counts as refunded from the moment it is requested, so a payout made while a refund is under way never includes what
 * the refund takes back. Refunds requested after a payout was made are not taken back from the host.
 *
 * A booking with a dispute open is held: its payout is not requested, nor sent, while the dispute is open. A dispute won releases it.
 * A dispute lost pays the host nothing more for the booking, so no payout is made for it again (see `Disputes`).
 */
export class Payouts implements EventApplier {
  /** `provider` is `undefined` on a server with no provider: nothing is asked, and the webhooks still apply. */
  constructor(
    private readonly database: DatabaseSync,
    private readonly provider: PaymentProvider | undefined,
  ) {}

  /**
   * The host's payouts, the most recent first, as a host lists them: `requested` and `pending` read as `pending`; `paid` and
   * `failed` read as they are. Only a host may list them; anyone else is `403`.
   */
  list(actor: Account): HostPayout[] {
    if (!actor.roles.includes('host')) {
      throw new HttpError(403, 'only a host can list its payouts');
    }
    const rows = this.database
      .prepare(
        `SELECT id, booking_id, amount, status, created_at FROM payouts
          WHERE host_id = ?
          ORDER BY created_at DESC, rowid DESC`,
      )
      .all(actor.id) as unknown as {
      id: string;
      booking_id: string;
      amount: number;
      status: 'requested' | 'pending' | 'paid' | 'failed';
      created_at: string;
    }[];
    return rows.map(row => ({
      id: row.id,
      bookingIds: [row.booking_id],
      amount: row.amount,
      status: row.status === 'requested' ? 'pending' : row.status,
      at: row.created_at,
    }));
  }

  /**
   * Applies `payout.paid` and `payout.failed`: a payout the provider has answered is `pending` and takes the event's status. A
   * payout is final once paid or failed. A payout the provider reports before its answer arrives is joined to the request for its
   * booking, when the amount is the one asked for. Any other event, or one for a payout not kept here, changes nothing.
   */
  apply(event: ProviderEvent): void {
    if (!PAYOUT_EVENTS.includes(event.type)) {
      return;
    }
    const { id, reference, amount } = event.data;
    if (
      typeof id !== 'string' ||
      typeof reference !== 'string' ||
      typeof amount !== 'number' ||
      !Number.isSafeInteger(amount)
    ) {
      return;
    }
    const status: PayoutStatus = event.type === 'payout.paid' ? 'paid' : 'failed';
    const settledAt = eventTime(event);
    const known = this.database.prepare('SELECT id, status FROM payouts WHERE provider_id = ?').get(id) as
      { id: string; status: string } | undefined;
    if (known !== undefined) {
      if (known.status === 'pending') {
        this.database
          .prepare('UPDATE payouts SET status = ?, settled_at = ? WHERE id = ?')
          .run(status, settledAt, known.id);
      }
      return;
    }
    this.database
      .prepare(
        `UPDATE payouts SET provider_id = ?, status = ?, settled_at = ?
          WHERE booking_id = ? AND amount = ? AND status = 'requested' AND provider_id IS NULL`,
      )
      .run(id, status, settledAt, reference, amount);
  }

  /**
   * Keeps as requested the payout each paid booking is due, where it is due and none is kept yet, then asks the provider for each
   * payout still requested. Stops between requests once `signal` aborts. Does nothing without a provider.
   */
  async settle(signal: AbortSignal, now: Date = new Date()): Promise<void> {
    if (this.provider === undefined) {
      return;
    }
    this.keepDue(now);
    const requested = this.database
      .prepare(`SELECT id FROM payouts WHERE status = 'requested' ORDER BY created_at, rowid`)
      .all() as { id: string }[];
    for (const { id } of requested) {
      if (signal.aborted) {
        return;
      }
      await this.ask(id);
    }
  }

  /**
   * Keeps a payout as requested for each paid booking that is due: confirmed or cancelled, its check-in date begun by `now` in
   * UTC, its host's payout account enabled, and no live payout kept for it. The amount is the payment less its fee and less what
   * its refunds count toward, and a booking that is left with nothing owed is not paid. A booking whose last payout failed is
   * owed what that payout carried, again, and not what its refunds have counted since.
   */
  private keepDue(now: Date): void {
    const today = now.toISOString().slice(0, 10);
    inWriteTransaction(this.database, () => {
      const due = this.database
        .prepare(
          `SELECT p.booking_id, b.host_id, pa.id AS account_id, p.amount, p.fee,
                  (SELECT COALESCE(SUM(r.amount), 0) FROM refunds AS r WHERE r.payment_id = p.id AND r.status IN ${COUNTED}) AS refunded,
                  (SELECT f.amount FROM payouts AS f WHERE f.booking_id = b.id AND f.status = 'failed'
                    ORDER BY f.created_at DESC, f.rowid DESC LIMIT 1) AS owed_again
             FROM payments AS p
             JOIN bookings AS b ON b.id = p.booking_id
             JOIN payout_accounts AS pa ON pa.host_id = b.host_id AND pa.status = 'enabled'
            WHERE p.status = 'paid' AND b.status IN ('confirmed', 'cancelled') AND b.check_in <= ?
              AND NOT EXISTS (SELECT 1 FROM payouts AS o WHERE o.booking_id = b.id AND o.status IN ${LIVE})
              AND NOT ${HELD_FOR_DISPUTE('b.id')}
            ORDER BY p.created_at, p.rowid`,
        )
        .all(today) as {
        booking_id: string;
        host_id: string;
        account_id: string;
        amount: number;
        fee: number | null;
        refunded: number;
        owed_again: number | null;
      }[];
      for (const row of due) {
        const amount = row.owed_again ?? row.amount - (row.fee ?? 0) - row.refunded;
        if (amount < 1) {
          continue;
        }
        this.database
          .prepare(
            `INSERT INTO payouts (id, provider_id, booking_id, host_id, account_id, amount, status, created_at)
             VALUES (?, NULL, ?, ?, ?, ?, 'requested', ?)`,
          )
          .run(randomUUID(), row.booking_id, row.host_id, row.account_id, amount, new Date().toISOString());
      }
    });
  }

  /**
   * Asks the provider for one requested payout, and keeps its answer: accepted, the payout joins the provider's id and status,
   * unless a webhook already joined it; refused, the request is dropped. Nothing is kept for an unanswered request, which the
   * next round sends again with the same key, so the provider answers it with its first answer. A request is not sent while
   * its host's payout account is not enabled: it waits there, and is sent once the account is enabled.
   */
  private async ask(id: string): Promise<void> {
    if (this.provider === undefined) {
      return;
    }
    const row = this.database
      .prepare(
        `SELECT p.id, p.account_id, p.booking_id, p.amount FROM payouts AS p
           JOIN payout_accounts AS pa ON pa.id = p.account_id AND pa.status = 'enabled'
          WHERE p.id = ? AND p.status = 'requested' AND NOT ${HELD_FOR_DISPUTE('p.booking_id')}`,
      )
      .get(id) as { id: string; account_id: string; booking_id: string; amount: number } | undefined;
    if (row === undefined) {
      return;
    }
    const answer = await this.provider.createPayout(row.account_id, row.amount, row.booking_id, `payout:${row.id}`);
    if (answer.kind === 'unanswered') {
      return;
    }
    inWriteTransaction(this.database, () => {
      if (this.database.prepare(`SELECT 1 FROM payouts WHERE id = ? AND status = 'requested'`).get(id) === undefined) {
        return;
      }
      if (answer.kind === 'accepted') {
        // A final status the provider gave in its answer is settled now; a `pending` one is settled by a webhook.
        const settledAt = answer.payout.status === 'pending' ? null : new Date().toISOString();
        this.database
          .prepare('UPDATE payouts SET provider_id = ?, status = ?, settled_at = ? WHERE id = ?')
          .run(answer.payout.id, answer.payout.status, settledAt, id);
      } else {
        this.database.prepare('DELETE FROM payouts WHERE id = ?').run(id);
      }
    });
  }
}
