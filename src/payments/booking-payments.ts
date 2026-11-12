import { clockNow, clockIso } from '../clock';
import { randomUUID } from 'node:crypto';
import type { Database } from '../database';
import type { Booking, Bookings } from '../bookings/bookings';
import { Refusal } from '../errors';
import { inTransaction } from '../transactions';
import { PaymentProvider } from './provider';
import type { Currency } from '../listings/currencies';
import { disputedOf, disputeOutcomeOf, DisputeOutcome } from './disputes';
import { refundedOf } from './refunds';
import { issueReceipt } from '../receipts/receipts';
import { DEFAULT_TRANSFER_CONFIRM_DAYS, Transfer, transferAwaited, transferOf } from './transfers';

/** The seconds a confirmed booking's payment is due after its confirmation, until the application says otherwise: an hour. */
export const DEFAULT_PAYMENT_TTL_SECONDS = 3600;

/** Checks how long a booking has to be paid: a whole number of seconds, at least 1. Returns it. */
export function checkPaymentTtl(seconds: number): number {
  if (!Number.isSafeInteger(seconds) || seconds < 1) {
    throw new Error('PAYMENT_TTL_SECONDS is a whole number of seconds, at least 1');
  }
  return seconds;
}

/**
 * The statuses a booking's payment reads as: `due` until it is paid, `pending` while a payment is under way, `requires_action`
 * while the provider waits for the traveller to act, `paid` once the provider says so, and `declared` once the host says it was
 * paid directly (in cash, or by a transfer it arranged), which OpenStay has no proof of.
 */
export const PAYMENT_STATUSES = ['due', 'pending', 'requires_action', 'paid', 'declared'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/**
 * A booking's payment as its readers see it: its status, the amount (the booking's total, cents), and the fee the provider
 * took for the payment, which is 0 until it is paid. `refunded` is the amount the provider has said it refunded so far (0 until
 * a refund succeeds). While it `requires_action`, it also carries the `actionUrl` the provider gave, where the traveller acts.
 * `dueBy` is the time the booking's payment is due: `PAYMENT_TTL_SECONDS` after the booking was confirmed. A booking unpaid past
 * it lapses (see `lapseUnpaid`), unless it is `declared`. `verified` is `true` only for a payment the provider said succeeded:
 * a `declared` payment is never verified, OpenStay having no proof of it. `disputed` is `true` while the traveller's bank has a
 * dispute of the payment open at the provider. `dispute` is set, with the outcome, once a dispute of it has closed (the most
 * recent one): `won` or `lost`. `transfer` is the traveller's proof of a direct transfer and where it stands (see `Transfers`), or
 * `null` while the traveller has sent none; once sent it stays, whatever the payment then becomes.
 */
export interface BookingPayment {
  status: PaymentStatus;
  amount: number;
  fee: number;
  refunded: number;
  dueBy: string;
  verified: boolean;
  actionUrl?: string;
  disputed: boolean;
  dispute?: { outcome: DisputeOutcome };
  transfer: Transfer | null;
}

/**
 * The payment a traveller asked for: its id at the provider, and where it is paid. `created` is false when one was under way.
 * `actionUrl` is set while the provider waits for the traveller to act on the payment.
 */
export interface PaymentAsked {
  paymentId: string;
  payUrl: string;
  created: boolean;
  actionUrl?: string;
}

/**
 * A payment row's status: opening (asked of the provider, not yet answered), pending, requires_action, succeeded, failed, or
 * declared (paid directly, as the host says, with no provider payment behind it).
 */
type RowStatus = 'opening' | 'pending' | 'requires_action' | 'succeeded' | 'failed' | 'declared';

interface Row {
  id: string;
  provider_id: string | null;
  amount: number;
  currency: Currency;
  status: RowStatus;
  pay_url: string | null;
  fee: number;
  action_url: string | null;
}

/**
 * Whether a booking's payment is under way at the provider, paid, or declared paid by its host. Such a booking can no longer
 * change its dates, since the amount it is paid for is fixed. A failed payment does not count, and neither does one still
 * `opening`: the traveller was never given its address (see `abandonAsked`).
 */
export async function paymentStarted(database: Database, bookingId: string): Promise<boolean> {
  return (
    (await database
      .prepare(
        "SELECT 1 FROM payments WHERE booking_id = ? AND status IN ('pending', 'requires_action', 'succeeded', 'declared')",
      )
      .get(bookingId)) !== undefined
  );
}

/**
 * Gives up the payments of a booking that were asked of the provider but never answered with an address. The traveller was
 * never given their `payUrl`, so nobody can pay them; a later ask makes a new payment for the booking's new total.
 */
export async function abandonAsked(database: Database, bookingId: string): Promise<void> {
  await database
    .prepare("UPDATE payments SET status = 'failed' WHERE booking_id = ? AND status = 'opening'")
    .run(bookingId);
}

/**
 * The payments of the bookings. A confirmed booking is due its total until it is paid. The traveller pays by asking the
 * provider for a payment of the total, with the booking's id as the reference; the provider's payment is kept as it gave it,
 * and paid when the provider's `payment.succeeded` says so. A `payment.failed` leaves the booking due again. A host may instead
 * declare a due booking paid directly (see `declare`): that payment reads `declared`, is never verified, and never goes through
 * the provider.
 */
export class BookingPayments {
  constructor(
    private readonly database: Database,
    private readonly bookings: Bookings,
    private readonly provider: PaymentProvider | undefined,
    private readonly transferConfirmDays: number = DEFAULT_TRANSFER_CONFIRM_DAYS,
  ) {}

  /**
   * The payment of a booking as its reader sees it: `null` for a booking that owes nothing (a request waiting for its host,
   * or one declined or expired, or one cancelled before it was paid, or one lapsed unpaid). Otherwise `due` for the booking's
   * total, `pending` while a payment is under way, or `paid` with the fee the provider took. Each carries its `dueBy`.
   */
  async of(booking: Booking): Promise<BookingPayment | null> {
    const payment = await this.stateOf(booking);
    if (payment === null) {
      return null;
    }
    const transfer = await transferOf(this.database, booking.id, this.transferConfirmDays, clockNow());
    const row = await this.latest(booking.id);
    if (row === undefined) {
      return { ...payment, disputed: false, transfer };
    }
    const outcome = await disputeOutcomeOf(this.database, row.id);
    return {
      ...payment,
      disputed: await disputedOf(this.database, row.id),
      ...(outcome === undefined ? {} : { dispute: { outcome } }),
      transfer,
    };
  }

  /** The payment of a booking as `of` reads it, before any dispute is read. */
  private async stateOf(booking: Booking): Promise<Omit<BookingPayment, 'disputed' | 'dispute' | 'transfer'> | null> {
    const dueBy = await this.dueBy(booking.id);
    if (dueBy === undefined) {
      return null;
    }
    const refunded = await refundedOf(this.database, booking.id);
    const row = await this.latest(booking.id);
    if (row?.status === 'succeeded') {
      return { status: 'paid', amount: row.amount, fee: row.fee, refunded, dueBy, verified: true };
    }
    if (row?.status === 'declared') {
      return { status: 'declared', amount: row.amount, fee: 0, refunded, dueBy, verified: false };
    }
    if (row?.status === 'pending') {
      return { status: 'pending', amount: row.amount, fee: 0, refunded, dueBy, verified: false };
    }
    if (row?.status === 'requires_action') {
      return {
        status: 'requires_action',
        amount: row.amount,
        fee: 0,
        refunded,
        dueBy,
        verified: false,
        actionUrl: row.action_url!,
      };
    }
    if (booking.status !== 'confirmed') {
      return null;
    }
    return { status: 'due', amount: booking.total, fee: 0, refunded, dueBy, verified: false };
  }

  /** When the booking's payment is due, or `undefined` when the booking was never confirmed. */
  private async dueBy(bookingId: string): Promise<string | undefined> {
    const row = (await this.database
      .prepare('SELECT payment_due_at FROM bookings WHERE id = ?')
      .get(bookingId)) as unknown as { payment_due_at: string | null } | undefined;
    return row?.payment_due_at ?? undefined;
  }

  /**
   * The traveller pays a confirmed booking: the payment is asked of the provider for the booking's total, with the booking's
   * id as the reference, and its id and `payUrl` are answered as the provider gave them. Asking again while a payment is under
   * way gives that same payment, and asks the provider nothing. A paid booking is refused (409), and so is one that is not
   * confirmed, and one whose traveller's transfer waits for its host (`proof-sent` or `unconfirmed`, see `Transfers`); anyone but its traveller is refused (403), or sees no such booking (404).
   *
   * The payment is first kept as `opening`, in its own transaction, and then asked of the provider with its own id as the
   * `Idempotency-Key`. So when the provider cannot answer, the payment stays `opening`, and the next ask asks again with the
   * same key: whatever the provider opened the first time is what the traveller gets, never a second payment.
   */
  async pay(bookingId: string, travellerId: string): Promise<PaymentAsked> {
    if (this.provider === undefined) {
      throw new Refusal(409, 'payments are not set up on this server');
    }
    const row = await inTransaction(this.database, async () => {
      const booking = await this.bookings.get(bookingId, travellerId);
      if (booking.travellerId !== travellerId) {
        throw new Refusal(403, 'only the traveller of a booking pays it');
      }
      if (booking.status !== 'confirmed') {
        throw new Refusal(409, 'only a confirmed booking can be paid');
      }
      const latest = await this.latest(bookingId);
      if (latest?.status === 'succeeded') {
        throw new Refusal(409, 'the booking is already paid');
      }
      if (latest?.status === 'declared') {
        throw new Refusal(409, 'the booking is declared paid by its host, and cannot be paid through the provider');
      }
      if (await transferAwaited(this.database, bookingId)) {
        throw new Refusal(
          409,
          'the booking waits for its host to check a transfer, and cannot be paid through the provider',
        );
      }
      if (
        latest !== undefined &&
        (latest.status === 'pending' || latest.status === 'requires_action' || latest.status === 'opening')
      ) {
        return latest;
      }
      const id = randomUUID();
      await this.database
        .prepare(
          `INSERT INTO payments (id, booking_id, provider_id, amount, status, pay_url, fee, created_at, currency)
             VALUES (?, ?, NULL, ?, 'opening', NULL, 0, ?, ?)`,
        )
        .run(id, bookingId, booking.total, clockIso(), booking.currency);
      return {
        id,
        provider_id: null,
        amount: booking.total,
        currency: booking.currency,
        status: 'opening',
        pay_url: null,
        fee: 0,
        action_url: null,
      } as Row;
    });
    if (row.status === 'pending') {
      return { paymentId: row.provider_id!, payUrl: row.pay_url!, created: false };
    }
    if (row.status === 'requires_action') {
      return {
        paymentId: row.provider_id!,
        payUrl: row.pay_url!,
        created: false,
        actionUrl: row.action_url!,
      };
    }
    const asked = await this.provider.createPayment(row.amount, row.currency, bookingId, row.id);
    const kept = await this.database
      .prepare(
        "UPDATE payments SET status = 'pending', provider_id = ?, pay_url = ? WHERE id = ? AND status = 'opening'",
      )
      .run(asked.id, asked.payUrl, row.id);
    if (kept.changes === 0) {
      // Another ask of the same payment kept it first: the same payment, which this ask did not make. Anything else means
      // the dates changed while the provider was asked, which gave this payment up: its address is not handed out.
      const current = (await this.database
        .prepare('SELECT status, provider_id FROM payments WHERE id = ?')
        .get(row.id)) as unknown as { status: RowStatus; provider_id: string | null } | undefined;
      if (current?.status !== 'pending' || current.provider_id !== asked.id) {
        throw new Refusal(409, 'the booking changed while its payment was asked for, ask again');
      }
    }
    return { paymentId: asked.id, payUrl: asked.payUrl, created: kept.changes === 1 };
  }

  /**
   * The host declares a due booking paid directly: in cash, or by a bank transfer it arranged itself. The payment is kept as
   * `declared` for the booking's total, with no provider payment behind it, so it is never verified, never paid through the
   * provider, never lapses, and gives no payout. Only the host of the listing, or a manager of its organisation, declares it:
   * anyone else who may see the booking is refused (403), and anyone else gets a 404. A payment that is not `due` (the booking is
   * not confirmed, or its payment is under way, paid, or already declared) is refused (409). Answers nothing; the caller reads the
   * booking as it now stands.
   */
  async declare(bookingId: string, hostId: string): Promise<void> {
    await inTransaction(this.database, async () => {
      const booking = await this.bookings.get(bookingId, hostId);
      const row = await this.bookings.visible(bookingId, hostId);
      if (!(await this.bookings.decides(row, hostId))) {
        throw new Refusal(403, 'only the host of a listing declares its payments paid');
      }
      if ((await this.of(booking))?.status !== 'due') {
        throw new Refusal(409, 'only a payment that is due can be declared paid');
      }
      await this.recordDeclared(bookingId, booking.total, booking.currency);
    });
  }

  /** Keeps the booking's payment as `declared` for `amount`, with no provider payment behind it. Call it inside a transaction. */
  async recordDeclared(bookingId: string, amount: number, currency: Currency): Promise<void> {
    await this.database
      .prepare(
        `INSERT INTO payments (id, booking_id, provider_id, amount, status, pay_url, fee, created_at, currency)
           VALUES (?, ?, NULL, ?, 'declared', NULL, 0, ?, ?)`,
      )
      .run(randomUUID(), bookingId, amount, clockIso(), currency);
  }

  /**
   * Marks the provider's payment as waiting for the traveller to act at `actionUrl`, which is kept as the provider gave it.
   * Only a payment under way at the provider (pending) becomes so, so a repeated event changes nothing and a payment already
   * succeeded or failed is left as it is. A payment OpenStay does not hold is left alone.
   */
  async applyRequiresAction(providerPaymentId: string, actionUrl: string): Promise<void> {
    await this.database
      .prepare(
        "UPDATE payments SET status = 'requires_action', action_url = ? WHERE provider_id = ? AND status = 'pending'",
      )
      .run(actionUrl, providerPaymentId);
  }

  /**
   * Marks the provider's payment paid, with the fee the provider took for it. Only a payment under way at the provider
   * (pending, or waiting for the traveller to act) becomes paid, so a repeated event changes nothing. A payment OpenStay does
   * not hold is left alone.
   */
  async applySucceeded(providerPaymentId: string, fee: number, settledAt: string): Promise<void> {
    // A booking lapses only at the sweep (see `lapseUnpaid`): a payment that succeeds before the sweep has lapsed its booking pays
    // it, even past its deadline; one that succeeds for a booking already lapsed is one to refund (see `Refunds`). Called inside
    // the webhook's transaction. `settledAt` is the time the provider's webhook gives for the success; `learned_at` is OpenStay's
    // own time at which it learned of the success (request 82), which is what the month of the transparency indicators reads.
    const paid = (await this.database
      .prepare(
        "UPDATE payments SET status = 'succeeded', fee = ?, settled_at = ?, learned_at = ? WHERE provider_id = ? AND status IN ('pending', 'requires_action') RETURNING id, booking_id, amount, currency",
      )
      .get(fee, settledAt, clockIso(), providerPaymentId)) as unknown as
      { id: string; booking_id: string; amount: number; currency: Currency } | undefined;
    // Only the success that changed the payment is receipted: a repeated one changes nothing, and so makes no receipt.
    if (paid !== undefined) {
      await issueReceipt(this.database, {
        kind: 'payment',
        source: paid.id,
        bookingId: paid.booking_id,
        amount: paid.amount,
        currency: paid.currency,
        at: settledAt,
      });
    }
  }

  /**
   * Marks the provider's payment failed, which leaves its booking due again: the traveller may pay with a new payment. Only a
   * payment under way (pending, or waiting for the traveller to act) fails; a paid one stays paid. A payment OpenStay does not
   * hold is left alone.
   */
  async applyFailed(providerPaymentId: string): Promise<void> {
    await this.database
      .prepare(
        "UPDATE payments SET status = 'failed', failed_at = ? WHERE provider_id = ? AND status IN ('pending', 'requires_action')",
      )
      .run(clockIso(), providerPaymentId);
  }

  /** The booking's most recent payment, whatever its status; `undefined` when it has none. */
  private async latest(bookingId: string): Promise<Row | undefined> {
    return (await this.database
      .prepare(
        'SELECT id, provider_id, amount, currency, status, pay_url, fee, action_url FROM payments WHERE booking_id = ? ORDER BY seq DESC LIMIT 1',
      )
      .get(bookingId)) as unknown as Row | undefined;
  }
}
