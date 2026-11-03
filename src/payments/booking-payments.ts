import type { Account } from '../accounts/accounts';
import type { Booking, BookingStatus, Bookings } from '../bookings/bookings';
import { Database, inWriteTransaction } from '../database';
import { HttpError } from '../http';
import { accessToListing } from '../organisations/access';
import { lapseBooking } from '../bookings/lapse';
import type { PaymentProvider, ProviderPayment } from './provider';
import { issueReceipt } from './receipts';
import { eventTime, type ProviderEvent } from './webhooks';

/**
 * A booking's payment as the booking shows it: `due` while the booking owes its total, `pending` while a payment of it is
 * under way, `requires_action` while the provider waits for the traveller to act, and `paid` once the provider has said so.
 * `declared` is a booking its host declared paid outside OpenStay: the amount is the one declared, and no provider has said
 * anything of it. `fee` is what the provider charged for the paid payment, and 0 until then. `refunded` is the amount refunded
 * so far, the refunds the provider has said succeeded, and 0 until then. `verified` is `true` only for `paid`: the provider
 * said that payment succeeded. `actionUrl` is given only with `requires_action`: the page the traveller acts on, as the
 * provider gave it. `dueBy` is the time the booking owes its payment by, given while the booking is confirmed or has lapsed.
 * `disputed` is `true` while a dispute of the payment is open, the bank having taken it back. `dispute` is given once a dispute of
 * it is closed, with its `outcome`: `won`, or `lost`.
 */
export interface BookingPayment {
  status: 'due' | 'declared' | 'pending' | 'requires_action' | 'paid';
  amount: number;
  fee: number;
  refunded: number;
  verified: boolean;
  disputed: boolean;
  dispute?: { outcome: 'won' | 'lost' };
  actionUrl?: string;
  dueBy?: string;
}

/**
 * The payment a traveller pays on: the provider's id for it, the page it is paid on, and the page the traveller acts on
 * while the provider waits for them (`null` otherwise).
 */
export interface PaymentLink {
  id: string;
  payUrl: string;
  actionUrl: string | null;
}

interface PaymentRow {
  id: string;
  status: 'pending' | 'paid';
  amount: number;
  fee: number | null;
  pay_url: string;
  action_url: string | null;
  refunded: number;
  disputed: number;
  dispute_outcome: 'won' | 'lost' | null;
}

/**
 * The payment of a booking that counts now: the newest one that is not failed. At most one such payment exists at a
 * time, so this is the payment under way or the one paid. `refunded` is what the provider has said was refunded of it.
 * `disputed` is whether one of its disputes is open, and `dispute_outcome` the outcome of the latest one closed.
 */
function currentPayment(database: Database, bookingId: string): Promise<PaymentRow | undefined> {
  return database.get<PaymentRow>(
    `SELECT p.id, p.status, p.amount, p.fee, p.pay_url, p.action_url,
            (SELECT COALESCE(SUM(r.amount), 0) FROM refunds AS r WHERE r.payment_id = p.id AND r.status = 'succeeded') AS refunded,
            CASE WHEN EXISTS (SELECT 1 FROM disputes AS d WHERE d.payment_id = p.id AND d.outcome IS NULL) THEN 1 ELSE 0 END AS disputed,
            (SELECT d.outcome FROM disputes AS d WHERE d.payment_id = p.id AND d.outcome IS NOT NULL
              ORDER BY d.closed_at DESC, d.seq DESC LIMIT 1) AS dispute_outcome
       FROM payments AS p
      WHERE p.booking_id = ? AND p.status <> 'failed' ORDER BY p.attempt DESC LIMIT 1`,
    [bookingId],
  );
}

/** What a payment says of its disputes, as the payment shows it: `disputed`, and `dispute` once one is closed. */
function disputeStateOf(row: PaymentRow | undefined): Pick<BookingPayment, 'disputed' | 'dispute'> {
  if (row === undefined) {
    return { disputed: false };
  }
  const disputed = row.disputed === 1;
  return row.dispute_outcome === null ? { disputed } : { disputed, dispute: { outcome: row.dispute_outcome } };
}

/** The amount a host declared a booking paid for, if it did (see `declarePaid`). */
async function declaredAmountOf(database: Database, bookingId: string): Promise<number | undefined> {
  const row = await database.get<{ amount: number }>('SELECT amount FROM declared_payments WHERE booking_id = ?', [
    bookingId,
  ]);
  return row?.amount;
}

/**
 * Whether a payment of the booking is under way, paid, or declared paid by its host, which keeps its dates from changing.
 * A booking that is declared paid is settled outside OpenStay, so its dates are fixed like a paid booking's.
 */
export async function hasPaymentUnderWayOrPaid(database: Database, bookingId: string): Promise<boolean> {
  return (
    (await currentPayment(database, bookingId)) !== undefined ||
    (await declaredAmountOf(database, bookingId)) !== undefined
  );
}

/**
 * The payment a booking shows, given its status as it reads now, its total and, for a confirmed or lapsed booking, the time it
 * owes its payment by (`dueBy`). A confirmed booking owes its total until it is paid or declared paid, and a booking that is
 * not confirmed owes nothing, unless a payment of it was made: a cancelled booking keeps the payment it had, a request waiting
 * for its host or a declined one has none (`null`), and a lapsed booking has none unless a payment of it was made.
 */
export async function bookingPaymentOf(
  database: Database,
  bookingId: string,
  bookingStatus: BookingStatus,
  total: number,
  dueBy?: string,
): Promise<BookingPayment | null> {
  const row = await currentPayment(database, bookingId);
  const due = dueBy === undefined ? {} : { dueBy };
  const disputes = disputeStateOf(row);
  if (row?.status === 'paid') {
    return {
      status: 'paid',
      amount: row.amount,
      fee: row.fee!,
      refunded: row.refunded,
      verified: true,
      ...disputes,
      ...due,
    };
  }
  if (row?.status === 'pending' && row.action_url !== null) {
    return {
      status: 'requires_action',
      amount: row.amount,
      fee: 0,
      refunded: 0,
      verified: false,
      ...disputes,
      actionUrl: row.action_url,
      ...due,
    };
  }
  if (row?.status === 'pending') {
    return { status: 'pending', amount: row.amount, fee: 0, refunded: 0, verified: false, ...disputes, ...due };
  }
  const declared = await declaredAmountOf(database, bookingId);
  if (declared !== undefined) {
    return { status: 'declared', amount: declared, fee: 0, refunded: 0, verified: false, ...disputes, ...due };
  }
  if (bookingStatus === 'confirmed') {
    return { status: 'due', amount: total, fee: 0, refunded: 0, verified: false, ...disputes, ...due };
  }
  return null;
}

/** The provider's webhooks that change a payment: `payment.requires_action`, `payment.succeeded` and `payment.failed`. Disputes are `Disputes`. */
const PAYMENT_EVENTS = ['payment.requires_action', 'payment.succeeded', 'payment.failed'];

/** Whether a value is an http or https address: the only kind of page a traveller is sent to. */
function isWebAddress(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  try {
    const { protocol } = new URL(value);
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * The payments of bookings, made through the payment provider. A confirmed booking is paid by its traveller: OpenStay asks
 * the provider for a payment of the booking's total, with the booking's id as its reference, and gives the traveller the
 * provider's id and page. Where the provider first asks the traveller to act (strong authentication), its
 * `payment.requires_action` webhook gives the page to act on, and the payment reads `requires_action` until the provider
 * says otherwise. A payment is `paid` only when the provider's `payment.succeeded` webhook says so, with the fee it
 * charged; a `payment.failed` makes the payment failed, and the booking due again, so the traveller may pay with a new one.
 * The booking's own status never changes with its payment. A booking its host declares paid (`declarePaid`) is never paid through
 * the provider: it has no payment of its own.
 */
export class BookingPayments {
  /** `provider` is `undefined` on a server with no provider: paying is refused, and the webhooks still apply. */
  constructor(
    private readonly database: Database,
    private readonly provider: PaymentProvider | undefined,
    private readonly bookings: Pick<Bookings, 'read'>,
  ) {}

  /**
   * Pays a booking: gives the payment under way, or opens one with the provider and gives it. `created` says whether this
   * call opened it, so asking again while a payment is under way gives the same payment and opens no second one.
   * Only the booking's traveller may pay: anyone else who can see the booking is `403`, and anyone who cannot is `404`.
   * A booking that is not confirmed is `409`, and so is a booking already paid, or declared paid by its host. Opening a payment
   * needs the provider, and is `503` without one. A provider that does not answer, or answers with a payment other than the one
   * asked for, is `502`, and nothing is kept.
   */
  async pay(actor: Account, bookingId: string): Promise<{ payment: PaymentLink; created: boolean }> {
    const booking = await this.bookings.read(actor, bookingId);
    if (booking.travellerId !== actor.id) {
      throw new HttpError(403, 'only its traveller can pay for a booking');
    }
    const existing = await currentPayment(this.database, bookingId);
    if (existing?.status === 'paid') {
      throw new HttpError(409, 'the booking is already paid');
    }
    if ((await declaredAmountOf(this.database, bookingId)) !== undefined) {
      throw new HttpError(409, 'the booking is declared paid by its host, so it is not paid through the provider');
    }
    // A lapsed booking is not paid any more, even by a payment still under way: a payment that succeeds for it is refunded.
    if (booking.status === 'lapsed') {
      throw new HttpError(409, 'the booking is lapsed, not confirmed');
    }
    if (existing !== undefined) {
      return {
        payment: { id: existing.id, payUrl: existing.pay_url, actionUrl: existing.action_url },
        created: false,
      };
    }
    if (booking.status !== 'confirmed') {
      throw new HttpError(409, `the booking is ${booking.status}, not confirmed`);
    }
    if (this.provider === undefined) {
      throw new HttpError(503, 'payments are not set up: the server has no payment provider');
    }

    // The key names the attempt, so a request repeated after a failure gets the payment the provider already opened, while
    // a new attempt after a failed payment is a new payment.
    const attempt = (await this.attemptsOf(bookingId)) + 1;
    const opened = await this.provider.createPayment(booking.total, bookingId, `payment:${bookingId}:${attempt}`);
    return this.keep(bookingId, attempt, booking.total, opened);
  }

  /**
   * Declares a booking paid by its host, for a payment made outside OpenStay (in cash, or by a transfer the host arranged). The
   * payment reads `declared`, for the booking's total, with `verified` false: OpenStay has no proof of it, so it is never shown as
   * paid. A declared booking is not paid through the provider, does not lapse, and gives no payout or provider refund.
   * Only the listing's host, or a manager of its organisation, may declare it: anyone else who can see the booking is `403`,
   * and anyone who cannot is `404`. A booking that is not confirmed, or whose payment is not `due` (it is under way, paid, or
   * declared already), is `409`. Answers the booking.
   */
  declarePaid(actor: Account, bookingId: string): Promise<Booking> {
    return inWriteTransaction(this.database, async () => {
      const booking = await this.bookings.read(actor, bookingId);
      const access = await accessToListing(this.database, booking.listingId, actor.id);
      if (access !== 'host' && access !== 'manager') {
        throw new HttpError(403, 'only its host or a manager of its organisation can declare a booking paid');
      }
      if (booking.status !== 'confirmed') {
        throw new HttpError(409, `the booking is ${booking.status}, not confirmed`);
      }
      if (booking.payment?.status !== 'due') {
        throw new HttpError(409, `the booking's payment is ${booking.payment?.status}, not due`);
      }
      await this.database.run(
        'INSERT INTO declared_payments (booking_id, amount, by_account_id, declared_at) VALUES (?, ?, ?, ?)',
        [bookingId, booking.total, actor.id, new Date().toISOString()],
      );
      return this.bookings.read(actor, bookingId);
    });
  }

  /**
   * Applies a webhook event from the provider. `payment.requires_action` gives a payment under way the page the traveller
   * acts on, when its `actionUrl` is an http or https address, unless a page set by a later event is already kept: the page
   * keeps the creation time of the event that set it. `payment.succeeded` marks a payment under way as paid, with its fee,
   * and `payment.failed` marks it failed. Each acts only on a payment still under way, so a late event changes nothing, and
   * a settled payment has no action left to show. Any other event, one with no payment id, no fee or no valid action
   * address, and one for a payment not kept here, changes nothing.
   */
  async apply(event: ProviderEvent): Promise<void> {
    if (!PAYMENT_EVENTS.includes(event.type)) {
      return;
    }
    const { id, fee, actionUrl } = event.data;
    if (typeof id !== 'string') {
      return;
    }
    if (event.type === 'payment.requires_action') {
      if (isWebAddress(actionUrl)) {
        await this.database.run(
          `UPDATE payments SET action_url = ?, action_at = ?
            WHERE id = ? AND status = 'pending' AND (action_at IS NULL OR action_at <= ?)`,
          [actionUrl, event.created, id, event.created],
        );
      }
      return;
    }
    if (event.type === 'payment.failed') {
      await this.database.run(
        `UPDATE payments SET status = 'failed', action_url = NULL, action_at = NULL WHERE id = ? AND status = 'pending'`,
        [id],
      );
      return;
    }
    if (typeof fee !== 'number' || !Number.isSafeInteger(fee) || fee < 0) {
      return;
    }
    // A payment that succeeds after its booking's time to pay came too late: the booking lapses at that time, before the payment
    // is kept, so the payment is one for a lapsed booking and is refunded. A payment in time leaves the booking confirmed.
    const paidAt = eventTime(event);
    const late = await this.database.get<{ id: string; payment_due_by: string }>(
      `SELECT b.id, b.payment_due_by FROM payments AS p JOIN bookings AS b ON b.id = p.booking_id
        WHERE p.id = ? AND p.status = 'pending' AND b.status = 'confirmed' AND b.payment_due_by <= ?`,
      [id, paidAt],
    );
    if (late !== undefined) {
      await lapseBooking(this.database, late.id, late.payment_due_by);
    }
    const settled = await this.database.run(
      `UPDATE payments SET status = 'paid', fee = ?, paid_at = ?, action_url = NULL, action_at = NULL
        WHERE id = ? AND status = 'pending'`,
      [fee, paidAt, id],
    );
    if (settled.changes === 1) {
      const paid = (await this.database.get<{ booking_id: string; amount: number }>(
        'SELECT booking_id, amount FROM payments WHERE id = ?',
        [id],
      ))!;
      await issueReceipt(this.database, 'payment', id, paid.booking_id, paid.amount, paidAt);
    }
  }

  private async attemptsOf(bookingId: string): Promise<number> {
    const { attempts } = (await this.database.get<{ attempts: number }>(
      'SELECT COUNT(*) AS attempts FROM payments WHERE booking_id = ?',
      [bookingId],
    ))!;
    return attempts;
  }

  /**
   * Keeps the payment the provider opened, as the booking's payment under way, and answers it. The booking is checked
   * again under the write lock, so a booking cancelled while the provider was asked is not paid. A payment already kept for
   * the same attempt, by a request that raced this one, is the one answered.
   */
  private keep(
    bookingId: string,
    attempt: number,
    amount: number,
    opened: ProviderPayment,
  ): Promise<{ payment: PaymentLink; created: boolean }> {
    return inWriteTransaction(this.database, async () => {
      const current = await this.database.get<{ status: BookingStatus }>('SELECT status FROM bookings WHERE id = ?', [
        bookingId,
      ]);
      if (current?.status !== 'confirmed') {
        throw new HttpError(409, `the booking is ${current?.status ?? 'gone'}, not confirmed`);
      }
      // Declared paid while the provider was asked: the payment the provider opened is not kept, so it is never paid here.
      if ((await declaredAmountOf(this.database, bookingId)) !== undefined) {
        throw new HttpError(409, 'the booking is declared paid by its host, so it is not paid through the provider');
      }
      const inserted = await this.database.run(
        `INSERT INTO payments (id, booking_id, attempt, amount, pay_url, status, fee, created_at)
         VALUES (?, ?, ?, ?, ?, 'pending', NULL, ?)
         ON CONFLICT DO NOTHING`,
        [opened.id, bookingId, attempt, amount, opened.payUrl, new Date().toISOString()],
      );
      const payment = await currentPayment(this.database, bookingId);
      if (payment === undefined) {
        // The payment was kept and failed before this request could read it: the traveller asks again, with a new attempt.
        throw new HttpError(409, 'the payment was not kept, try again');
      }
      return {
        payment: { id: payment.id, payUrl: payment.pay_url, actionUrl: payment.action_url },
        created: inserted.changes === 1,
      };
    });
  }
}
