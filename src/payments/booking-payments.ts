import type { DatabaseSync } from 'node:sqlite';
import type { Account } from '../accounts/accounts';
import type { BookingStatus, Bookings } from '../bookings/bookings';
import { inWriteTransaction } from '../database';
import { HttpError } from '../http';
import { lapseBooking } from '../bookings/lapse';
import type { PaymentProvider, ProviderPayment } from './provider';
import type { ProviderEvent } from './webhooks';

/**
 * A booking's payment as the booking shows it: `due` while the booking owes its total, `pending` while a payment of it is
 * under way, `requires_action` while the provider waits for the traveller to act, and `paid` once the provider has said so.
 * `fee` is what the provider charged for the paid payment, and 0 until then. `refunded` is the amount refunded so far, the
 * refunds the provider has said succeeded, and 0 until then. `actionUrl` is given only with `requires_action`:
 * the page the traveller acts on, as the provider gave it. `dueBy` is the time the booking owes its payment by, given while
 * the booking is confirmed or has lapsed.
 */
export interface BookingPayment {
  status: 'due' | 'pending' | 'requires_action' | 'paid';
  amount: number;
  fee: number;
  refunded: number;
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
}

/**
 * The payment of a booking that counts now: the newest one that is not failed. At most one such payment exists at a
 * time, so this is the payment under way or the one paid. `refunded` is what the provider has said was refunded of it.
 */
function currentPayment(database: DatabaseSync, bookingId: string): PaymentRow | undefined {
  return database
    .prepare(
      `SELECT p.id, p.status, p.amount, p.fee, p.pay_url, p.action_url,
              (SELECT COALESCE(SUM(r.amount), 0) FROM refunds AS r WHERE r.payment_id = p.id AND r.status = 'succeeded') AS refunded
         FROM payments AS p
        WHERE p.booking_id = ? AND p.status <> 'failed' ORDER BY p.attempt DESC LIMIT 1`,
    )
    .get(bookingId) as PaymentRow | undefined;
}

/** Whether a payment of the booking is under way or paid, which keeps its dates from changing. */
export function hasPaymentUnderWayOrPaid(database: DatabaseSync, bookingId: string): boolean {
  return currentPayment(database, bookingId) !== undefined;
}

/**
 * The payment a booking shows, given its status as it reads now, its total and, for a confirmed or lapsed booking, the time it
 * owes its payment by (`dueBy`). A confirmed booking owes its total until it is paid, and a booking that is not confirmed owes
 * nothing, unless a payment of it was made: a cancelled booking keeps the payment it had, a request waiting for its host or a
 * declined one has none (`null`), and a lapsed booking has none unless a payment of it was made.
 */
export function bookingPaymentOf(
  database: DatabaseSync,
  bookingId: string,
  bookingStatus: BookingStatus,
  total: number,
  dueBy?: string,
): BookingPayment | null {
  const row = currentPayment(database, bookingId);
  const due = dueBy === undefined ? {} : { dueBy };
  if (row?.status === 'paid') {
    return { status: 'paid', amount: row.amount, fee: row.fee!, refunded: row.refunded, ...due };
  }
  if (row?.status === 'pending' && row.action_url !== null) {
    return { status: 'requires_action', amount: row.amount, fee: 0, refunded: 0, actionUrl: row.action_url, ...due };
  }
  if (row?.status === 'pending') {
    return { status: 'pending', amount: row.amount, fee: 0, refunded: 0, ...due };
  }
  if (bookingStatus === 'confirmed') {
    return { status: 'due', amount: total, fee: 0, refunded: 0, ...due };
  }
  return null;
}

/** The provider's webhooks that change a payment: `payment.requires_action`, `payment.succeeded` and `payment.failed`. */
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
 * The booking's own status never changes with its payment.
 */
export class BookingPayments {
  /** `provider` is `undefined` on a server with no provider: paying is refused, and the webhooks still apply. */
  constructor(
    private readonly database: DatabaseSync,
    private readonly provider: PaymentProvider | undefined,
    private readonly bookings: Pick<Bookings, 'read'>,
  ) {}

  /**
   * Pays a booking: gives the payment under way, or opens one with the provider and gives it. `created` says whether this
   * call opened it, so asking again while a payment is under way gives the same payment and opens no second one.
   * Only the booking's traveller may pay: anyone else who can see the booking is `403`, and anyone who cannot is `404`.
   * A booking that is not confirmed is `409`, and so is a booking already paid. Opening a payment needs the provider, and
   * is `503` without one. A provider that does not answer, or answers with a payment other than the one asked for, is `502`,
   * and nothing is kept.
   */
  async pay(actor: Account, bookingId: string): Promise<{ payment: PaymentLink; created: boolean }> {
    const booking = this.bookings.read(actor, bookingId);
    if (booking.travellerId !== actor.id) {
      throw new HttpError(403, 'only its traveller can pay for a booking');
    }
    const existing = currentPayment(this.database, bookingId);
    if (existing?.status === 'paid') {
      throw new HttpError(409, 'the booking is already paid');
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
    const attempt = this.attemptsOf(bookingId) + 1;
    const opened = await this.provider.createPayment(booking.total, bookingId, `payment:${bookingId}:${attempt}`);
    return this.keep(bookingId, attempt, booking.total, opened);
  }

  /**
   * Applies a webhook event from the provider. `payment.requires_action` gives a payment under way the page the traveller
   * acts on, when its `actionUrl` is an http or https address, unless a page set by a later event is already kept: the page
   * keeps the creation time of the event that set it. `payment.succeeded` marks a payment under way as paid, with its fee,
   * and `payment.failed` marks it failed. Each acts only on a payment still under way, so a late event changes nothing, and
   * a settled payment has no action left to show. Any other event, one with no payment id, no fee or no valid action
   * address, and one for a payment not kept here, changes nothing.
   */
  apply(event: ProviderEvent): void {
    if (!PAYMENT_EVENTS.includes(event.type)) {
      return;
    }
    const { id, fee, actionUrl } = event.data;
    if (typeof id !== 'string') {
      return;
    }
    if (event.type === 'payment.requires_action') {
      if (isWebAddress(actionUrl)) {
        this.database
          .prepare(
            `UPDATE payments SET action_url = ?, action_at = ?
              WHERE id = ? AND status = 'pending' AND (action_at IS NULL OR action_at <= ?)`,
          )
          .run(actionUrl, event.created, id, event.created);
      }
      return;
    }
    if (event.type === 'payment.failed') {
      this.database
        .prepare(
          `UPDATE payments SET status = 'failed', action_url = NULL, action_at = NULL WHERE id = ? AND status = 'pending'`,
        )
        .run(id);
      return;
    }
    if (typeof fee !== 'number' || !Number.isSafeInteger(fee) || fee < 0) {
      return;
    }
    // A payment that succeeds after its booking's time to pay came too late: the booking lapses at that time, before the payment
    // is kept, so the payment is one for a lapsed booking and is refunded. A payment in time leaves the booking confirmed.
    const succeededAt = new Date(event.created * 1000);
    if (!Number.isNaN(succeededAt.getTime())) {
      const late = this.database
        .prepare(
          `SELECT b.id, b.payment_due_by FROM payments AS p JOIN bookings AS b ON b.id = p.booking_id
            WHERE p.id = ? AND p.status = 'pending' AND b.status = 'confirmed' AND b.payment_due_by <= ?`,
        )
        .get(id, succeededAt.toISOString()) as { id: string; payment_due_by: string } | undefined;
      if (late !== undefined) {
        lapseBooking(this.database, late.id, late.payment_due_by);
      }
    }
    this.database
      .prepare(
        `UPDATE payments SET status = 'paid', fee = ?, action_url = NULL, action_at = NULL
          WHERE id = ? AND status = 'pending'`,
      )
      .run(fee, id);
  }

  private attemptsOf(bookingId: string): number {
    const { attempts } = this.database
      .prepare('SELECT COUNT(*) AS attempts FROM payments WHERE booking_id = ?')
      .get(bookingId) as { attempts: number };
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
  ): { payment: PaymentLink; created: boolean } {
    return inWriteTransaction(this.database, () => {
      const current = this.database.prepare('SELECT status FROM bookings WHERE id = ?').get(bookingId) as
        { status: BookingStatus } | undefined;
      if (current?.status !== 'confirmed') {
        throw new HttpError(409, `the booking is ${current?.status ?? 'gone'}, not confirmed`);
      }
      const inserted = this.database
        .prepare(
          `INSERT INTO payments (id, booking_id, attempt, amount, pay_url, status, fee, created_at)
           VALUES (?, ?, ?, ?, ?, 'pending', NULL, ?)
           ON CONFLICT DO NOTHING`,
        )
        .run(opened.id, bookingId, attempt, amount, opened.payUrl, new Date().toISOString());
      const payment = currentPayment(this.database, bookingId);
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
