import { randomUUID } from 'node:crypto';
import type { Account } from '../accounts/accounts';
import { Database, inWriteTransaction } from '../database';
import { HttpError } from '../http';
import { weekdayOf } from '../listings/arrival-days';
import { todayAsDay } from '../dates';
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

/** A requested payout that is waiting to be batched: one booking's, with the host it is for and the account it is paid to. */
interface Waiting {
  id: string;
  booking_id: string;
  host_id: string;
  account_id: string;
  amount: number;
  schedule: 'daily' | 'weekly';
}

/**
 * What a host is paid for each paid booking: the booking's total, less the provider's fee for its payment, less what has been
 * refunded of it. A booking is paid once its check-in date has begun (UTC), if it is confirmed or cancelled after it was paid,
 * never if it lapsed, and only to a host whose payout account is enabled. Each such amount is a payout of its own, kept as
 * `requested` first, so a crash cannot pay it twice: a booking has at most one live payout, `requested`, `pending` or `paid`.
 *
 * What is paid is sent in a batch, a payout to the provider that pays one or more of these payouts: a daily host's payout is sent
 * on its own, with the booking's id as the reference; a weekly host's are sent together on its weekday (UTC), in one batch with
 * the batch's own id as the reference when they are more than one. A payout that is not yet in a batch waits for its host's
 * schedule, so changing the schedule neither pays a booking twice nor skips one. A batch is kept as `requested` before it is
 * asked for, so a crash cannot pay it twice either. The provider's answer makes it `pending`; its `payout.paid` and
 * `payout.failed` webhooks make it final. A batch the provider refused made nothing, so its payouts go back to waiting and the
 * next round decides them afresh.
 *
 * A batch that failed made nothing: what it carried is owed again, and the next round pays it by a new payout for the same
 * amount, while the host's account is enabled. So a failed payout and the one that replaces it never both read `paid`. A batch not
 * yet answered is not sent again while the host's account is disabled, and waits for it to be enabled.
 *
 * A refund counts as refunded from the moment it is requested, so a payout made while a refund is under way never includes what
 * the refund takes back. Refunds requested after a payout was made are not taken back from the host.
 *
 * A booking with a dispute open is held: its payout is not batched, nor sent, while the dispute is open. A dispute won releases it.
 * A dispute lost pays the host nothing more for the booking, so no payout is made for it again (see `Disputes`).
 */
export class Payouts implements EventApplier {
  /** `provider` is `undefined` on a server with no provider: nothing is asked, and the webhooks still apply. */
  constructor(
    private readonly database: Database,
    private readonly provider: PaymentProvider | undefined,
  ) {}

  /**
   * The host's payouts, the most recent first, as a host lists them: each is a batch the provider was asked for, with the bookings
   * it pays. `requested` and `pending` read as `pending`; `paid` and `failed` read as they are. Payouts still waiting for the host's
   * schedule are not listed yet. Only a host may list them; anyone else is `403`.
   */
  async list(actor: Account): Promise<HostPayout[]> {
    if (!actor.roles.includes('host')) {
      throw new HttpError(403, 'only a host can list its payouts');
    }
    const batches = await this.database.all<{
      id: string;
      amount: number;
      status: PayoutStatus | 'requested';
      created_at: string;
    }>(
      `SELECT b.id, b.amount, b.status, b.created_at FROM payout_batches AS b
        WHERE b.host_id = ? AND EXISTS (SELECT 1 FROM payouts AS p WHERE p.batch_id = b.id)
        ORDER BY b.created_at DESC, b.seq DESC`,
      [actor.id],
    );
    const paid = await this.database.all<{ batch_id: string; booking_id: string }>(
      `SELECT p.batch_id, p.booking_id FROM payouts AS p
         JOIN payout_batches AS b ON b.id = p.batch_id
        WHERE b.host_id = ?
        ORDER BY p.seq`,
      [actor.id],
    );
    const bookingsOf = new Map<string, string[]>();
    for (const row of paid) {
      bookingsOf.set(row.batch_id, [...(bookingsOf.get(row.batch_id) ?? []), row.booking_id]);
    }
    return batches.map(batch => ({
      id: batch.id,
      bookingIds: bookingsOf.get(batch.id) ?? [],
      amount: batch.amount,
      status: batch.status === 'requested' ? 'pending' : batch.status,
      at: batch.created_at,
    }));
  }

  /**
   * Applies `payout.paid` and `payout.failed`: a batch the provider has answered is `pending` and takes the event's status. A
   * batch is final once paid or failed. A batch the provider reports before its answer arrives is joined to the request with its
   * reference, when the amount is the one asked for. Any other event, or one for a payout not kept here, changes nothing.
   */
  async apply(event: ProviderEvent): Promise<void> {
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
    const known = await this.database.get<{ id: string; status: string }>(
      'SELECT id, status FROM payout_batches WHERE provider_id = ?',
      [id],
    );
    if (known !== undefined) {
      if (known.status === 'pending') {
        await this.setBatch(known.id, id, status, settledAt);
      }
      return;
    }
    const waiting = await this.database.get<{ id: string }>(
      `SELECT id FROM payout_batches
        WHERE reference = ? AND amount = ? AND status = 'requested' AND provider_id IS NULL
        ORDER BY created_at, seq LIMIT 1`,
      [reference, amount],
    );
    if (waiting !== undefined) {
      await this.setBatch(waiting.id, id, status, settledAt);
    }
  }

  /**
   * Keeps as requested the payout each paid booking is due, where it is due and none is kept yet; puts the payouts that are due
   * for their host's schedule into batches; then asks the provider for each batch still requested. Stops between requests once
   * `signal` aborts. Does nothing without a provider. `now` is the time the round runs at: a booking is due once its check-in has
   * begun by then, and a weekly host is paid on the weekday `now` falls on.
   */
  async settle(signal: AbortSignal, now: Date = new Date()): Promise<void> {
    if (this.provider === undefined) {
      return;
    }
    await this.keepDue(now);
    await this.batchDue(now);
    const requested = await this.database.all<{ id: string }>(
      `SELECT id FROM payout_batches WHERE status = 'requested' AND provider_id IS NULL ORDER BY created_at, seq`,
    );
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
  private keepDue(now: Date): Promise<void> {
    const today = now.toISOString().slice(0, 10);
    return inWriteTransaction(this.database, async () => {
      const due = await this.database.all<{
        booking_id: string;
        host_id: string;
        account_id: string;
        amount: number;
        fee: number | null;
        refunded: number;
        owed_again: number | null;
      }>(
        `SELECT p.booking_id, b.host_id, pa.id AS account_id, p.amount, p.fee,
                  (SELECT COALESCE(SUM(r.amount), 0) FROM refunds AS r WHERE r.payment_id = p.id AND r.status IN ${COUNTED}) AS refunded,
                  (SELECT f.amount FROM payouts AS f WHERE f.booking_id = b.id AND f.status = 'failed'
                    ORDER BY f.created_at DESC, f.seq DESC LIMIT 1) AS owed_again
             FROM payments AS p
             JOIN bookings AS b ON b.id = p.booking_id
             JOIN payout_accounts AS pa ON pa.host_id = b.host_id AND pa.status = 'enabled'
            WHERE p.status = 'paid' AND b.status IN ('confirmed', 'cancelled') AND b.check_in <= ?
              AND NOT EXISTS (SELECT 1 FROM payouts AS o WHERE o.booking_id = b.id AND o.status IN ${LIVE})
              AND NOT ${HELD_FOR_DISPUTE('b.id')}
            ORDER BY p.created_at, p.seq`,
        [today],
      );
      for (const row of due) {
        const amount = row.owed_again ?? row.amount - (row.fee ?? 0) - row.refunded;
        if (amount < 1) {
          continue;
        }
        await this.database.run(
          `INSERT INTO payouts (id, booking_id, host_id, account_id, amount, status, created_at)
           VALUES (?, ?, ?, ?, ?, 'requested', ?)`,
          [randomUUID(), row.booking_id, row.host_id, row.account_id, amount, new Date().toISOString()],
        );
      }
    });
  }

  /**
   * Puts the requested payouts that are waiting for their host's schedule into batches, where the schedule is due at `now`: a
   * daily host's payouts each go in a batch of their own, and a weekly host's go together on its weekday (UTC), in one batch.
   * A payout whose host's account is not enabled, or whose booking is held for a dispute, keeps waiting. A batch is kept with
   * its payouts in one transaction, so a payout is in one batch at most.
   */
  private batchDue(now: Date): Promise<void> {
    const weekday = weekdayOf(todayAsDay(now));
    return inWriteTransaction(this.database, async () => {
      const waiting = await this.database.all<Waiting>(
        `SELECT p.id, p.booking_id, p.host_id, p.account_id, p.amount, COALESCE(s.schedule, 'daily') AS schedule
           FROM payouts AS p
           JOIN payout_accounts AS pa ON pa.id = p.account_id AND pa.status = 'enabled'
           LEFT JOIN payout_schedules AS s ON s.host_id = p.host_id
          WHERE p.status = 'requested' AND p.batch_id IS NULL
            AND (s.schedule IS NULL OR s.schedule = 'daily' OR s.weekday = ?)
            AND NOT ${HELD_FOR_DISPUTE('p.booking_id')}
          ORDER BY p.created_at, p.seq`,
        [weekday],
      );
      const groups = new Map<string, Waiting[]>();
      for (const row of waiting) {
        const key = row.schedule === 'daily' ? `daily:${row.id}` : `weekly:${row.host_id}`;
        groups.set(key, [...(groups.get(key) ?? []), row]);
      }
      for (const rows of groups.values()) {
        const id = randomUUID();
        const reference = rows.length === 1 ? rows[0].booking_id : id;
        const amount = rows.reduce((sum, row) => sum + row.amount, 0);
        await this.database.run(
          `INSERT INTO payout_batches (id, provider_id, host_id, account_id, reference, amount, status, created_at)
           VALUES (?, NULL, ?, ?, ?, ?, 'requested', ?)`,
          [id, rows[0].host_id, rows[0].account_id, reference, amount, new Date().toISOString()],
        );
        for (const row of rows) {
          await this.database.run('UPDATE payouts SET batch_id = ? WHERE id = ?', [id, row.id]);
        }
      }
    });
  }

  /**
   * Asks the provider for one requested batch, and keeps its answer: accepted, the batch joins the provider's id and status,
   * unless a webhook already joined it; refused, its payouts go back to waiting and the batch is dropped. Nothing is kept for an
   * unanswered request, which the next round sends again with the same key, so the provider answers it with its first answer. A
   * batch is not sent while its host's payout account is not enabled, nor while one of its bookings is held for a dispute: it
   * waits there. A batch whose payouts were all dropped, by a dispute lost, is not sent.
   */
  private async ask(id: string): Promise<void> {
    if (this.provider === undefined) {
      return;
    }
    const batch = await this.database.get<{ id: string; account_id: string; reference: string; amount: number }>(
      `SELECT b.id, b.account_id, b.reference, b.amount FROM payout_batches AS b
         JOIN payout_accounts AS pa ON pa.id = b.account_id AND pa.status = 'enabled'
        WHERE b.id = ? AND b.status = 'requested' AND b.provider_id IS NULL
          AND EXISTS (SELECT 1 FROM payouts AS p WHERE p.batch_id = b.id)
          AND NOT EXISTS (SELECT 1 FROM payouts AS p WHERE p.batch_id = b.id AND ${HELD_FOR_DISPUTE('p.booking_id')})`,
      [id],
    );
    if (batch === undefined) {
      return;
    }
    const answer = await this.provider.createPayout(
      batch.account_id,
      batch.amount,
      batch.reference,
      `payout:${batch.id}`,
    );
    if (answer.kind === 'unanswered') {
      return;
    }
    await inWriteTransaction(this.database, async () => {
      if (
        (await this.database.get(`SELECT 1 FROM payout_batches WHERE id = ? AND status = 'requested'`, [id])) ===
        undefined
      ) {
        return;
      }
      if (answer.kind === 'accepted') {
        // A final status the provider gave in its answer is settled now; a `pending` one is settled by a webhook.
        const settledAt = answer.payout.status === 'pending' ? null : new Date().toISOString();
        await this.setBatch(id, answer.payout.id, answer.payout.status, settledAt);
      } else {
        // The payouts go back to waiting for their host's schedule, and are batched afresh, under a new key, when it is due.
        await this.database.run('UPDATE payouts SET batch_id = NULL WHERE batch_id = ?', [id]);
        await this.database.run('DELETE FROM payout_batches WHERE id = ?', [id]);
      }
    });
  }

  /** Gives a batch the provider's id, status and settling time, and its payouts the same status and settling time. */
  private async setBatch(
    id: string,
    providerId: string,
    status: PayoutStatus,
    settledAt: string | null,
  ): Promise<void> {
    await this.database.run('UPDATE payout_batches SET provider_id = ?, status = ?, settled_at = ? WHERE id = ?', [
      providerId,
      status,
      settledAt,
      id,
    ]);
    await this.database.run('UPDATE payouts SET status = ?, settled_at = ? WHERE batch_id = ?', [
      status,
      settledAt,
      id,
    ]);
  }
}
