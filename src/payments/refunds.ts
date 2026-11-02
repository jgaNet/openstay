import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Account } from '../accounts/accounts';
import type { Bookings } from '../bookings/bookings';
import { inWriteTransaction } from '../database';
import { requireNumber, requireObject, requireString } from '../fields';
import { HttpError } from '../http';
import { accessToListing } from '../organisations/access';
import type { EventApplier } from './webhook-events';
import type { PaymentProvider, ProviderRefund } from './provider';
import { eventTime, type ProviderEvent } from './webhooks';

/** The refund events the provider sends: a refund OpenStay asked for succeeded or failed. */
const REFUND_EVENTS = ['refund.succeeded', 'refund.failed'];

/** The statuses a refund counts toward what its payment has refunded: asked for and granted, or granted and succeeded. */
const COUNTED = `('requested', 'pending', 'succeeded')`;

/**
 * Where a booking's refund stands, as the booking shows it: `owed` until OpenStay has asked the provider for it, `pending` while
 * the provider works on it, and `refunded` once the provider has said it succeeded. A refund that failed, or that the provider
 * refused, reads `owed` again until it is asked for again.
 */
export type RefundStatus = 'owed' | 'pending' | 'refunded';

/**
 * A booking's refund as the booking shows it: `refunded` when the cancellation's or lapse's refund succeeded, `pending` when one
 * is under way, and `owed` otherwise. OpenStay asks for at most one of those at a time, so this reads the one that is.
 */
export function refundStatusOf(database: DatabaseSync, bookingId: string): RefundStatus {
  const live = database
    .prepare(
      `SELECT status FROM refunds WHERE booking_id = ? AND by_account_id IS NULL AND status IN ('pending', 'succeeded')`,
    )
    .get(bookingId) as { status: 'pending' | 'succeeded' } | undefined;
  if (live === undefined) {
    return 'owed';
  }
  return live.status === 'succeeded' ? 'refunded' : 'pending';
}

/**
 * A refund as a booking lists it: its id, the amount in cents, the reason (`null` for a refund OpenStay asked for itself), the
 * account that refunded it (`null` likewise), its status and when it was made. A refund is `pending` until the provider says
 * otherwise, `refunded` once it succeeded, and `failed` when the provider said it failed.
 */
export interface BookingRefund {
  id: string;
  amount: number;
  reason: string | null;
  by: string | null;
  status: 'pending' | 'refunded' | 'failed';
  at: string;
}

/** A refund's status as a booking lists it. `requested` is one OpenStay has asked the provider for, and reads as `pending`. */
const LISTED_STATUS = { requested: 'pending', pending: 'pending', succeeded: 'refunded', failed: 'failed' } as const;

/** The longest reason a host gives for a refund, in characters. */
const MAX_REASON_LENGTH = 200;

/**
 * The refunds of paid bookings, made through the payment provider. A refund is made in one of three ways:
 *
 * - A payment that succeeds for a booking that has lapsed is refunded in full. A paid booking that is cancelled is refunded
 *   what its cancellation owes back (`refundable`). Both are asked for by OpenStay itself (`settle`), and have no account.
 * - A host, or a manager of the listing's organisation, refunds a paid booking by hand, with an amount and a reason. The refund is
 *   asked for at once, and it is whatever the booking's status is.
 *
 * Whatever the way, a refund is kept as `requested` first: the amount it takes counts at once, so all the refunds of a payment
 * together never exceed it, even while two of them are asked for at the same moment. Then the provider is asked, for the payment,
 * the amount, and the booking as the reference, and its answer makes the refund `pending`. The provider's `refund.succeeded` and
 * `refund.failed` webhooks then give its final status. A refund is never `succeeded` before the provider says so. A refund that
 * failed is asked again: a host's as a new refund for the same amount, which counts again at once, and the automatic one as a new
 * refund of what is still owed.
 *
 * A request with no usable answer is sent again with the same key, which the provider answers with its first answer. A request
 * the provider refused is sent again with a new key, which the next round makes.
 */
export class Refunds implements EventApplier {
  /** `provider` is `undefined` on a server with no provider: nothing is asked, and the webhooks still apply. */
  constructor(
    private readonly database: DatabaseSync,
    private readonly provider: PaymentProvider | undefined,
    private readonly bookings: Pick<Bookings, 'read'>,
  ) {}

  /**
   * The refunds of a booking, the oldest first, the cancellation's or lapse's included. Who may read the booking may read them;
   * anyone else is `404`, as for the booking itself.
   */
  listFor(actor: Account, bookingId: string): BookingRefund[] {
    this.bookings.read(actor, bookingId);
    const rows = this.database
      .prepare(
        `SELECT id, amount, reason, by_account_id, status, created_at FROM refunds
          WHERE booking_id = ? ORDER BY created_at, rowid`,
      )
      .all(bookingId) as unknown as {
      id: string;
      amount: number;
      reason: string | null;
      by_account_id: string | null;
      status: keyof typeof LISTED_STATUS;
      created_at: string;
    }[];
    return rows.map(row => ({
      id: row.id,
      amount: row.amount,
      reason: row.reason,
      by: row.by_account_id,
      status: LISTED_STATUS[row.status],
      at: row.created_at,
    }));
  }

  /**
   * Refunds part of a paid booking, as its host or a manager of the host's organisation: `amount` cents, at least 1, and a
   * `reason` of 1 to 200 characters. The booking must be paid, and the refunds it has together, the cancellation's included,
   * must not come to more than the payment. Anyone who may see the booking but may not refund it is `403`; a booking that is not
   * visible is `404`; a booking not paid, or an amount more than is left, is `409`. Without a provider it is `503`.
   *
   * The refund is kept as `requested` and the provider asked at once, so the answer is given with the refund's id. If the
   * provider has not answered, the refund stays requested, and the next round asks again.
   */
  async refundByHost(actor: Account, bookingId: string, body: unknown): Promise<string> {
    const booking = this.bookings.read(actor, bookingId);
    const access = accessToListing(this.database, booking.listingId, actor.id);
    if (access !== 'host' && access !== 'manager') {
      throw new HttpError(403, 'only its host or a manager of its organisation can refund a booking');
    }
    const fields = requireObject(body);
    const amount = requireNumber(fields, 'amount');
    if (!Number.isSafeInteger(amount) || amount < 1) {
      throw new HttpError(400, 'amount must be a whole number of cents, at least 1');
    }
    const reason = requireString(fields, 'reason').trim();
    const length = [...reason].length;
    if (length < 1 || length > MAX_REASON_LENGTH) {
      throw new HttpError(400, `reason must have 1 to ${MAX_REASON_LENGTH} characters`);
    }
    if (this.provider === undefined) {
      throw new HttpError(503, 'refunds are not set up: the server has no payment provider');
    }
    // The check and the request are one transaction, so a refund made at the same moment is counted by this one.
    const id = inWriteTransaction(this.database, () => {
      const paid = this.database
        .prepare(`SELECT id, amount FROM payments WHERE booking_id = ? AND status = 'paid'`)
        .get(bookingId) as { id: string; amount: number } | undefined;
      if (paid === undefined) {
        throw new HttpError(409, 'only a paid booking can be refunded');
      }
      const left = paid.amount - this.countedOf(paid.id);
      if (amount > left) {
        throw new HttpError(409, `only ${left} cents are left to refund of this booking`);
      }
      return this.insertRequested(paid.id, bookingId, amount, reason, actor.id);
    });
    await this.ask(id);
    return id;
  }

  /**
   * Applies `refund.succeeded` and `refund.failed`: the refund is kept with its status. A webhook may come before OpenStay has
   * the provider's answer to its request, so the refund is kept here too, if its payment and booking are ones kept, and the answer
   * then joins the two. A refund already succeeded or failed is never changed. Any other event changes nothing.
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
    const settledAt = eventTime(event);
    const known = this.database.prepare('SELECT id, status FROM refunds WHERE provider_id = ?').get(id) as
      { id: string; status: string } | undefined;
    if (known !== undefined) {
      if (known.status !== 'pending') {
        return;
      }
      this.database
        .prepare('UPDATE refunds SET status = ?, settled_at = ? WHERE id = ?')
        .run(status, settledAt, known.id);
      if (status === 'failed') {
        this.requestAgainIfHost(known.id);
      }
      return;
    }
    this.database
      .prepare(
        `INSERT INTO refunds (id, provider_id, payment_id, booking_id, amount, reason, by_account_id, status, attempts, created_at, settled_at)
         SELECT ?, ?, p.id, p.booking_id, ?, NULL, NULL, ?, 0, ?, ? FROM payments AS p WHERE p.id = ? AND p.booking_id = ?`,
      )
      .run(id, id, amount, status, new Date().toISOString(), settledAt, payment, reference);
  }

  /**
   * Asks the provider for each refund still requested, and for each refund OpenStay owes on its own: a paid payment of a lapsed
   * booking, or of a cancelled booking that owes something back, with no automatic refund requested, pending or succeeded. The
   * amount is the whole payment for a lapsed booking, and for a cancelled one what it owes back, and in either case never more
   * than is left of the payment. Stops between requests once `signal` aborts.
   */
  async settle(signal: AbortSignal): Promise<void> {
    if (this.provider === undefined) {
      return;
    }
    this.requestAutomaticRefunds();
    const requested = this.database
      .prepare(`SELECT id FROM refunds WHERE status = 'requested' ORDER BY created_at, rowid`)
      .all() as { id: string }[];
    for (const { id } of requested) {
      if (signal.aborted) {
        return;
      }
      await this.ask(id);
    }
  }

  /** Keeps as requested the automatic refund each paid payment is owed, if it is owed and none is requested, pending or succeeded. */
  private requestAutomaticRefunds(): void {
    inWriteTransaction(this.database, () => {
      const owed = this.database
        .prepare(
          `SELECT p.id, p.booking_id, p.amount, b.status AS booking_status, b.refundable,
                  (SELECT COALESCE(SUM(r.amount), 0) FROM refunds AS r WHERE r.payment_id = p.id AND r.status IN ${COUNTED}) AS counted,
                  EXISTS (SELECT 1 FROM refunds AS r WHERE r.payment_id = p.id AND r.by_account_id IS NULL
                                                         AND r.status IN ${COUNTED}) AS automatic
             FROM payments AS p JOIN bookings AS b ON b.id = p.booking_id
            WHERE p.status = 'paid' AND (b.status = 'lapsed' OR (b.status = 'cancelled' AND b.refundable > 0))
            ORDER BY p.created_at, p.rowid`,
        )
        .all() as {
        id: string;
        booking_id: string;
        amount: number;
        booking_status: 'lapsed' | 'cancelled';
        refundable: number | null;
        counted: number;
        automatic: number;
      }[];
      for (const payment of owed) {
        if (payment.automatic === 1) {
          continue;
        }
        const target =
          payment.booking_status === 'lapsed' ? payment.amount : Math.min(payment.refundable ?? 0, payment.amount);
        const amount = Math.min(target, payment.amount - payment.counted);
        if (amount > 0) {
          this.insertRequested(payment.id, payment.booking_id, amount, null, null);
        }
      }
    });
  }

  /**
   * Asks the provider for one requested refund, and keeps its answer: accepted, the refund joins the provider's id and status;
   * refused, the next request carries a new key. Nothing is kept for an unanswered request. Does nothing once the refund is no
   * longer requested, or without a provider.
   */
  private async ask(refundId: string): Promise<void> {
    if (this.provider === undefined) {
      return;
    }
    const row = this.database
      .prepare(
        `SELECT r.id, r.payment_id, r.booking_id, r.amount, r.by_account_id, r.attempts, p.refund_attempts
           FROM refunds AS r JOIN payments AS p ON p.id = r.payment_id
          WHERE r.id = ? AND r.status = 'requested'`,
      )
      .get(refundId) as
      | {
          id: string;
          payment_id: string;
          booking_id: string;
          amount: number;
          by_account_id: string | null;
          attempts: number;
          refund_attempts: number;
        }
      | undefined;
    if (row === undefined) {
      return;
    }
    // A refund OpenStay asks for itself counts its payment's requests, as it always has. A host's refund counts its own.
    const automatic = row.by_account_id === null;
    const key = automatic
      ? `refund:${row.payment_id}:${row.refund_attempts + 1}`
      : `refund:${row.id}:${row.attempts + 1}`;
    const answer = await this.provider.requestRefund(row.payment_id, row.amount, row.booking_id, key);
    if (answer.kind === 'unanswered') {
      return;
    }
    inWriteTransaction(this.database, () => {
      if (
        this.database.prepare(`SELECT 1 FROM refunds WHERE id = ? AND status = 'requested'`).get(refundId) === undefined
      ) {
        return;
      }
      if (answer.kind === 'accepted') {
        this.accept(refundId, answer.refund);
      } else {
        this.database.prepare('UPDATE refunds SET attempts = attempts + 1 WHERE id = ?').run(refundId);
      }
      if (automatic) {
        this.database
          .prepare('UPDATE payments SET refund_attempts = refund_attempts + 1 WHERE id = ?')
          .run(row.payment_id);
      }
    });
  }

  /**
   * Keeps the provider's answer to a requested refund. A refund the provider reported before its answer arrived is joined to it:
   * that refund's status is the one kept, and it is replaced by the refund asked for, which keeps who asked for it and why.
   */
  private accept(refundId: string, refund: ProviderRefund): void {
    const reported = this.database
      .prepare('SELECT id, status, settled_at FROM refunds WHERE provider_id = ?')
      .get(refund.id) as { id: string; status: string; settled_at: string | null } | undefined;
    let status: string = refund.status;
    // A final status the provider gave in its answer is settled now; one a webhook gave keeps the webhook's time.
    let settledAt = status === 'pending' ? null : new Date().toISOString();
    if (reported !== undefined) {
      this.database.prepare('DELETE FROM refunds WHERE id = ?').run(reported.id);
      status = reported.status;
      settledAt = reported.settled_at;
    }
    this.database
      .prepare('UPDATE refunds SET provider_id = ?, status = ?, settled_at = ? WHERE id = ?')
      .run(refund.id, status, settledAt, refundId);
    if (status === 'failed') {
      this.requestAgainIfHost(refundId);
    }
  }

  /**
   * A host's refund that failed is asked for again: kept as requested for the same amount, by the same account and for the same
   * reason, so the amount counts again at once. An automatic refund that failed is asked for again by `settle` instead.
   */
  private requestAgainIfHost(refundId: string): void {
    const row = this.database
      .prepare('SELECT payment_id, booking_id, amount, reason, by_account_id FROM refunds WHERE id = ?')
      .get(refundId) as
      | {
          payment_id: string;
          booking_id: string;
          amount: number;
          reason: string | null;
          by_account_id: string | null;
        }
      | undefined;
    if (row !== undefined && row.by_account_id !== null) {
      this.insertRequested(row.payment_id, row.booking_id, row.amount, row.reason, row.by_account_id);
    }
  }

  /** Keeps a refund as requested, under a new id, and returns the id. */
  private insertRequested(
    paymentId: string,
    bookingId: string,
    amount: number,
    reason: string | null,
    byAccountId: string | null,
  ): string {
    const id = randomUUID();
    this.database
      .prepare(
        `INSERT INTO refunds (id, provider_id, payment_id, booking_id, amount, reason, by_account_id, status, attempts, created_at)
         VALUES (?, NULL, ?, ?, ?, ?, ?, 'requested', 0, ?)`,
      )
      .run(id, paymentId, bookingId, amount, reason, byAccountId, new Date().toISOString());
    return id;
  }

  /** The amount of a payment its refunds count toward: requested, pending or succeeded. */
  private countedOf(paymentId: string): number {
    const row = this.database
      .prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM refunds WHERE payment_id = ? AND status IN ${COUNTED}`)
      .get(paymentId) as { total: number };
    return row.total;
  }
}
