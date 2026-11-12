import { clockIso } from '../clock';
import { randomUUID } from 'node:crypto';
import type { Database } from '../database';
import { Refusal } from '../errors';
import { inTransaction } from '../transactions';
import { PaymentProvider } from './provider';
import { issueReceipt } from '../receipts/receipts';
import { Currency, currencyOf } from '../listings/currencies';
import { isCardFee } from '../quotes/card-fees';
import type { QuoteLine } from '../quotes/quotes';

/** A refund's status: opening (asked, not yet answered with its id), pending (under way at the provider), succeeded or failed. */
export type RefundStatus = 'opening' | 'pending' | 'succeeded' | 'failed';

/** A refund the provider reports, by its own id and the id of the payment it refunds there. */
export interface ProviderRefundEvent {
  id: string;
  payment: string;
}

/** A refund's status as a booking reads it: `owed` (not yet asked), `pending` (asked, not yet said succeeded), or `refunded`. */
export type BookingRefundStatus = 'owed' | 'pending' | 'refunded';

/** A refund's status as its readers list it: `pending` (asked, not yet said succeeded), `refunded`, or `failed` (said so by the provider). */
export type ListedRefundStatus = 'pending' | 'refunded' | 'failed';

/**
 * A refund as a booking's readers see it: its amount in cents, its reason (`null` for the refund a cancellation or a lapse
 * makes), the account that refunded (`null` for that same automatic refund), its status, and when it was made.
 */
export interface RefundRead {
  id: string;
  amount: number;
  /** The refund's currency: its payment's (request 87). */
  currency: Currency;
  reason: string | null;
  by: string | null;
  status: ListedRefundStatus;
  at: string;
}

/** A paid payment as the refunds read it: its id, its amount and its currency (request 87). */
interface PaymentAmount {
  id: string;
  amount: number;
  currency: string;
}

/**
 * The card fee a booking's lines carry (request 90), in cents: the provider keeps it, so no refund of the booking takes it back.
 * 0 for a booking without the line.
 */
async function cardFeeOf(database: Database, bookingId: string): Promise<number> {
  const row = await database.prepare('SELECT lines FROM bookings WHERE id = ?').get<{ lines: string }>(bookingId);
  if (row === undefined) {
    return 0;
  }
  return (JSON.parse(row.lines) as QuoteLine[]).filter(isCardFee).reduce((sum, line) => sum + line.amount, 0);
}

/** The payment rows `send` works from: a payment that succeeded, its booking's state, and what was already refunded of it automatically. */
interface PaidRow {
  id: string;
  booking_id: string;
  amount: number;
  currency: string;
  booking_status: 'lapsed' | 'cancelled';
  refundable: number | null;
  refunded: number;
  /** What the host's refunds of this payment, not failed, already take of what was paid. */
  hosted: number;
}

/**
 * What is still to refund of a paid payment, in cents. A payment of a lapsed booking is refunded in full. A payment of a
 * cancelled booking is refunded what the cancellation left refundable, or what is left of what was paid if less (a host's refunds
 * are paid out of it too). Either way, what was already
 * refunded automatically is taken off. A refund a host gave (see `hostRefund`) is on top of this, and never takes it off.
 */
function stillOwed(row: PaidRow): number {
  return dueOf(row.booking_status, Math.max(0, row.amount - row.hosted), row.refundable) - row.refunded;
}

/**
 * What a payment of a booking owes back by the cancellation or the lapse, in cents: all of it for a lapsed booking; for a
 * cancelled one, its refundable amount or what was paid if less; nothing for any other booking.
 */
function dueOf(status: string, paid: number, refundable: number | null): number {
  if (status === 'lapsed') return paid;
  if (status === 'cancelled') return Math.min(refundable ?? 0, paid);
  return 0;
}

/** The amount refunded so far for a booking: the refunds the provider said succeeded. */
export async function refundedOf(database: Database, bookingId: string): Promise<number> {
  const row = (await database
    .prepare("SELECT COALESCE(SUM(amount), 0) AS total FROM refunds WHERE booking_id = ? AND status = 'succeeded'")
    .get(bookingId)) as unknown as { total: number };
  return row.total;
}

/**
 * What a cancelled booking's refund reads, as `{ amount, status }`. A booking with no succeeded payment has nothing to refund
 * through the application: it is `owed` the refundable amount, as the cancellation left it. A paid one is owed its refundable
 * amount, or what was paid if less. It reads `refunded` only once the automatic refunds of that amount have succeeded at the
 * provider, `pending` while one is asked for or under way, and `owed` otherwise (a zero amount is owed nothing, and sends nothing).
 * A refund a host gave is not this refund, and does not count towards it.
 */
export async function refundStateOf(
  database: Database,
  bookingId: string,
  refundable: number,
): Promise<{ amount: number; status: BookingRefundStatus }> {
  const paid = (await database
    .prepare(
      "SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS total FROM payments WHERE booking_id = ? AND status = 'succeeded'",
    )
    .get(bookingId)) as unknown as { n: number; total: number };
  if (paid.n === 0) {
    return { amount: refundable, status: 'owed' };
  }
  const hosted = (await database
    .prepare(
      "SELECT COALESCE(SUM(amount), 0) AS total FROM refunds WHERE booking_id = ? AND by_account IS NOT NULL AND status <> 'failed'",
    )
    .get(bookingId)) as unknown as { total: number };
  const amount = Math.max(0, Math.min(refundable, paid.total - hosted.total));
  if (amount === 0) {
    return { amount, status: 'owed' };
  }
  const automatic = (await database
    .prepare(
      "SELECT COALESCE(SUM(amount), 0) AS total FROM refunds WHERE booking_id = ? AND by_account IS NULL AND status = 'succeeded'",
    )
    .get(bookingId)) as unknown as { total: number };
  if (automatic.total >= amount) {
    return { amount, status: 'refunded' };
  }
  const live = await database
    .prepare("SELECT 1 FROM refunds WHERE booking_id = ? AND by_account IS NULL AND status IN ('opening', 'pending')")
    .get(bookingId);
  return { amount, status: live === undefined ? 'owed' : 'pending' };
}

/** The status of a stored refund as its readers list it: opening and pending both read as `pending`. */
function listedStatusOf(status: RefundStatus): ListedRefundStatus {
  if (status === 'succeeded') return 'refunded';
  if (status === 'failed') return 'failed';
  return 'pending';
}

/**
 * The refunds of paid bookings. Two kinds are kept, in the same table. An automatic one (no `by`) is made for a payment of a
 * booking that was lapsed or cancelled: a payment that succeeds for a lapsed booking is refunded in full; a paid booking that is
 * cancelled is refunded its refundable amount, or what was paid if less (see `stillOwed`). A host's one (`by` set, see
 * `hostRefund`) is an amount the host chose, for any booking.
 *
 * `send` opens an automatic refund, of what is still owed, for each such payment that has no live automatic refund (one opening
 * or pending), and asks the provider for every refund not yet answered, of either kind. A request the provider refuses leaves
 * its refund opening, and the next `send` asks again with the same key, so the provider makes one refund however many times it is
 * asked. A refund the provider reports failed leaves an automatic refund's payment without a live one, so the next `send` asks
 * again, for a new refund; a host's failed refund is asked again at once, as a new refund of the same amount, reason and account.
 * A refund the provider reports succeeded counts towards what was refunded, so nothing is refunded twice.
 *
 * All the refunds of a booking together never exceed what was paid. `hostRefund` checks this with what the booking's
 * cancellation or lapse still owes back counted in (see `committed`), so a host's refund never takes money the automatic one
 * is owed.
 */
export class Refunds {
  constructor(
    private readonly database: Database,
    private readonly provider: PaymentProvider | undefined,
  ) {}

  /** Opens and asks, as described on the class. Refusals are kept for the next run; nothing else is thrown past this. */
  async send(): Promise<void> {
    if (this.provider === undefined) {
      return;
    }
    const asks = await inTransaction(this.database, async () => {
      const paid = (await this.database
        .prepare(
          `SELECT p.id, p.booking_id, p.amount, p.currency, b.status AS booking_status, b.refundable,
                    (SELECT COALESCE(SUM(r.amount), 0) FROM refunds r
                      WHERE r.payment_id = p.id AND r.status = 'succeeded' AND r.by_account IS NULL) AS refunded,
                    (SELECT COALESCE(SUM(r.amount), 0) FROM refunds r
                      WHERE r.payment_id = p.id AND r.status <> 'failed' AND r.by_account IS NOT NULL) AS hosted
               FROM payments p JOIN bookings b ON b.id = p.booking_id
              WHERE p.status = 'succeeded' AND b.status IN ('lapsed', 'cancelled')
                AND NOT EXISTS (SELECT 1 FROM refunds r
                                 WHERE r.payment_id = p.id AND r.by_account IS NULL AND r.status IN ('opening', 'pending'))
              ORDER BY p.seq`,
        )
        .all()) as unknown as PaidRow[];
      const open = this.database.prepare(
        `INSERT INTO refunds (id, payment_id, booking_id, provider_id, amount, reason, by_account, status, created_at, currency)
           VALUES (?, ?, ?, NULL, ?, NULL, NULL, 'opening', ?, ?)`,
      );
      const at = clockIso();
      for (const payment of paid) {
        const amount = stillOwed(payment);
        if (amount > 0) {
          await open.run(randomUUID(), payment.id, payment.booking_id, amount, at, payment.currency);
        }
      }
      return (await this.database
        .prepare(
          `SELECT r.id, r.booking_id, r.amount, r.currency, p.provider_id AS payment_provider_id
               FROM refunds r JOIN payments p ON p.id = r.payment_id
              WHERE r.status = 'opening' ORDER BY r.created_at, r.seq`,
        )
        .all()) as unknown as {
        id: string;
        booking_id: string;
        amount: number;
        currency: string;
        payment_provider_id: string;
      }[];
    });
    for (const ask of asks) {
      let answered: { id: string };
      try {
        answered = await this.provider.createRefund(
          ask.payment_provider_id,
          ask.amount,
          currencyOf(ask.currency),
          ask.booking_id,
          ask.id,
        );
      } catch (error) {
        if (error instanceof Refusal) {
          continue;
        }
        throw error;
      }
      // The provider's answer is kept only while the refund is still opening: a webhook that already reported it is the later word.
      await this.database
        .prepare("UPDATE refunds SET status = 'pending', provider_id = ? WHERE id = ? AND status = 'opening'")
        .run(answered.id, ask.id);
    }
  }

  /**
   * Opens a refund of `amount` cents of a booking's paid payment, given by `accountId` (a host or a manager of the listing) with
   * `reason`. It is refused (409) when the refunds of the booking would come to more than was paid, this one included; a booking
   * with nothing paid is refused the same way. The check and the insert are one transaction, so of two refunds made at
   * the same moment that together would exceed what was paid, the second is refused. Answers the refund's id. `send` asks the
   * provider for it. A server with no payment provider refuses it (409): the refund could never be asked, so none is kept.
   */
  async hostRefund(bookingId: string, amount: number, reason: string, accountId: string): Promise<string> {
    if (this.provider === undefined) {
      throw new Refusal(409, 'payments are not set up on this server');
    }
    return inTransaction(this.database, async () => {
      const payment = (await this.database
        .prepare("SELECT id, amount, currency FROM payments WHERE booking_id = ? AND status = 'succeeded'")
        .get(bookingId)) as unknown as PaymentAmount | undefined;
      // Every refund of the booking together stays within what was paid, less the card fee the provider keeps (request 90).
      if (
        payment === undefined ||
        (await this.committed(bookingId, payment)) + amount >
          payment.amount - (await cardFeeOf(this.database, bookingId))
      ) {
        throw new Refusal(409, 'the refunds of the booking would come to more than was paid');
      }
      const id = randomUUID();
      await this.database
        .prepare(
          `INSERT INTO refunds (id, payment_id, booking_id, provider_id, amount, reason, by_account, status, created_at, currency)
             VALUES (?, ?, ?, NULL, ?, ?, ?, 'opening', ?, ?)`,
        )
        .run(id, payment.id, bookingId, amount, reason, accountId, clockIso(), payment.currency);
      return id;
    });
  }

  /**
   * Opens the refund a decided claim makes (request 72): `amount` cents of the booking's paid payment, given by `administratorId` with
   * `reason` (the decision's note), for the claim `claimId`. What it moves is `amount`, or what is left of what was paid if less: what
   * was paid, less what the booking's refunds already take or are owed (see `committed`). Nothing is opened when nothing is left.
   * A booking with no payment that succeeded at the provider (declared paid by its host, or never paid through it) moves nothing and
   * needs no provider. Otherwise a server with no provider refuses (409) before anything is kept. Runs inside the decision's
   * transaction, so the decision and its refund are kept together or not at all. `send` asks the provider for it, as for any refund.
   */
  async claimRefund(
    claimId: string,
    bookingId: string,
    amount: number,
    reason: string,
    administratorId: string,
  ): Promise<void> {
    await inTransaction(this.database, async () => {
      const payment = (await this.database
        .prepare("SELECT id, amount, currency FROM payments WHERE booking_id = ? AND status = 'succeeded'")
        .get(bookingId)) as unknown as PaymentAmount | undefined;
      if (payment === undefined) {
        return;
      }
      if (this.provider === undefined) {
        throw new Refusal(409, 'payments are not set up on this server');
      }
      const kept = await cardFeeOf(this.database, bookingId);
      const moved = Math.min(amount, payment.amount - kept - (await this.committed(bookingId, payment)));
      if (moved <= 0) {
        return;
      }
      await this.database
        .prepare(
          `INSERT INTO refunds (id, payment_id, booking_id, provider_id, amount, reason, by_account, claim_id, status, created_at, currency)
             VALUES (?, ?, ?, NULL, ?, ?, ?, ?, 'opening', ?, ?)`,
        )
        .run(
          randomUUID(),
          payment.id,
          bookingId,
          moved,
          reason,
          administratorId,
          claimId,
          clockIso(),
          payment.currency,
        );
    });
  }

  /**
   * What the refunds of a paid payment already commit, in cents: the host's refunds not failed, and the automatic ones not
   * failed or what the cancellation or lapse still owes, whichever is more. The automatic ones still owed are not made yet,
   * but they are money the booking has promised back, so a host's refund may not take it.
   */
  private async committed(bookingId: string, payment: { id: string; amount: number }): Promise<number> {
    const booking = (await this.database
      .prepare('SELECT status, refundable FROM bookings WHERE id = ?')
      .get(bookingId)) as unknown as { status: string; refundable: number | null };
    const taken = (await this.database
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN by_account IS NULL THEN amount ELSE 0 END), 0) AS automatic,
                COALESCE(SUM(CASE WHEN by_account IS NULL THEN 0 ELSE amount END), 0) AS hosts
           FROM refunds WHERE payment_id = ? AND status <> 'failed'`,
      )
      .get(payment.id)) as unknown as { automatic: number; hosts: number };
    const due = dueOf(booking.status, payment.amount, booking.refundable);
    return taken.hosts + Math.max(taken.automatic, due);
  }

  /** The refunds of a booking, oldest first, as its readers see them (see `RefundRead`). */
  async listOf(bookingId: string): Promise<RefundRead[]> {
    const rows = (await this.database
      .prepare(
        `SELECT id, amount, currency, reason, by_account, status, created_at FROM refunds
          WHERE booking_id = ? ORDER BY created_at, seq`,
      )
      .all(bookingId)) as unknown as {
      id: string;
      amount: number;
      currency: string;
      reason: string | null;
      by_account: string | null;
      status: RefundStatus;
      created_at: string;
    }[];
    return rows.map(row => ({
      id: row.id,
      amount: row.amount,
      currency: currencyOf(row.currency),
      reason: row.reason,
      by: row.by_account,
      status: listedStatusOf(row.status),
      at: row.created_at,
    }));
  }

  /**
   * Applies the provider's report of a refund: `succeeded`, or `failed`. It reaches the refund it is about, a live one of the
   * payment the event names (by the provider's id, or still without one): a refund not held, or no longer live, changes nothing.
   * A host's or a claim's refund reported failed is asked again: a new refund of the same amount, reason, account and claim is opened in the same
   * transaction, so what the booking's refunds come to does not change while it waits to be asked.
   */
  async applyReport(report: ProviderRefundEvent, outcome: 'succeeded' | 'failed', settledAt: string): Promise<void> {
    await inTransaction(this.database, async () => {
      const held = (await this.database
        .prepare(
          `SELECT id, payment_id, booking_id, amount, currency, reason, by_account, claim_id FROM refunds
              WHERE status IN ('opening', 'pending') AND (provider_id IS NULL OR provider_id = ?)
                AND payment_id = (SELECT id FROM payments WHERE provider_id = ?)`,
        )
        .all(report.id, report.payment)) as unknown as {
        id: string;
        payment_id: string;
        booking_id: string;
        amount: number;
        currency: string;
        reason: string | null;
        by_account: string | null;
        claim_id: string | null;
      }[];
      const settle = this.database.prepare(
        'UPDATE refunds SET status = ?, provider_id = ?, settled_at = ? WHERE id = ?',
      );
      const reopen = this.database.prepare(
        `INSERT INTO refunds (id, payment_id, booking_id, provider_id, amount, reason, by_account, claim_id, status, created_at, currency)
           VALUES (?, ?, ?, NULL, ?, ?, ?, ?, 'opening', ?, ?)`,
      );
      const at = clockIso();
      for (const refund of held) {
        await settle.run(outcome, report.id, settledAt, refund.id);
        if (outcome === 'succeeded') {
          await issueReceipt(this.database, {
            kind: 'refund',
            source: refund.id,
            bookingId: refund.booking_id,
            amount: refund.amount,
            currency: currencyOf(refund.currency),
            at: settledAt,
          });
        }
        if (outcome === 'failed' && refund.by_account !== null) {
          await reopen.run(
            randomUUID(),
            refund.payment_id,
            refund.booking_id,
            refund.amount,
            refund.reason,
            refund.by_account,
            refund.claim_id,
            at,
            refund.currency,
          );
        }
      }
    });
  }
}
