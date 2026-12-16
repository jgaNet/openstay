import { v5 as uuidv5 } from 'uuid';

import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { PayoutFailedEvent, PayoutPaidEvent, PayoutRequestedEvent } from './PayoutEvents';
import { InvalidPayoutAmount, InvalidPayoutBookings, InvalidProviderPayout } from './PayoutExceptions';
import { PayoutStatus } from './PayoutReadModels';

/** The provider's answer to a payout, as it is: the aggregate checks it, and nothing here decides a rule. */
export interface ProviderPayoutAnswer {
  id: unknown;
  account: unknown;
  amount: unknown;
  /** The currency the provider paid in: the payout's own, or the answer is refused (ADR 88). */
  currency: unknown;
  reference: unknown;
  status: unknown;
}

/** A booking a payout pays, and what of it is paid: a whole number of cents above zero (ADR 37). */
export interface PayoutBooking {
  bookingId: string;
  amount: number;
}

/**
 * A payout as it is stored: paid to the host's account once the stay has begun (ADR 37). It pays one booking, or, weekly, several
 * (ADR 49). A booking has at most one payout that is not failed; a failed one gives way to a new payout (ADR 38).
 */
export interface PayoutSnapshot {
  id: string;
  /**
   * The reference the provider is asked for: the booking's id when the payout pays one booking, or an id of Akoste's own for a
   * payout of several (ADR 49). It is the provider's key for the payout, and what a reconciliation matches it by.
   */
  reference: string;
  hostId: string;
  providerAccountId: string;
  /** The day the sweep owed the payout, YYYY-MM-DD in UTC. */
  owedOn: string;
  bookings: PayoutBooking[];
  /** What the provider is asked to pay: the sum of the bookings less `deducted`, in the minor unit of `currency`. */
  amount: number;
  /**
   * What the host owed Akoste and this payout deducted, in the minor unit of `currency` (ADR 161): 0 when nothing was owed. The bookings
   * keep what each earned; the provider is asked for their sum less this.
   */
  deducted: number;
  /** The one currency of the payout, ISO 4217: its bookings' (ADR 86). A payout never mixes two. */
  currency: string;
  status: PayoutStatus;
  /**
   * Which payout of its reference this is, from 1: the provider request carries it in its key, so a payout given way to by a failed
   * one is asked under the next key. Refusals of a request do not count: the same payout is asked again under the same key.
   */
  attempt: number;
  providerPayoutId: string | null;
  /** When the provider accepted the payout, an ISO instant; null while it is owed. */
  requestedAt: string | null;
  /** When the provider said the payout was paid, an ISO instant; null until then. */
  paidAt: string | null;
  version: number;
}

/** The namespace of the references of weekly payouts: a fixed UUID, so the same host and day always give the same reference (ADR 49). */
const BATCH_NAMESPACE = '3f0c7a52-9d1e-4b8a-8c2f-6e5d4a3b2c10';

/**
 * What a host is paid (ADR 37, ADR 38, ADR 49). It is opened `owed` by the sweep, for one booking (a daily host's payout) or for several
 * (a weekly host's payout, on the host's weekday). At most one payout of a booking is live at a time: the sweep opens no second one while
 * a payout is owed, pending or paid. The provider accepts it as `pending`, and only the provider's word makes it `paid`. A payout the
 * provider refused is asked again under the same key. A payout the provider says failed is `failed`, which is final: a new payout is what
 * is owed again. Each change that is a fact is a domain event.
 */
export class Payout extends AggregateRoot {
  readonly #reference: string;
  readonly #hostId: string;
  readonly #providerAccountId: string;
  readonly #owedOn: string;
  readonly #bookings: PayoutBooking[];
  readonly #currency: string;
  #deducted: number;
  #status: PayoutStatus;
  readonly #attempt: number;
  #providerPayoutId: string | null;
  #requestedAt: string | null;
  #paidAt: string | null;

  private constructor(id: Id, fields: Omit<PayoutSnapshot, 'id' | 'version'>, version: number) {
    super(id, version);
    this.#reference = fields.reference;
    this.#hostId = fields.hostId;
    this.#providerAccountId = fields.providerAccountId;
    this.#owedOn = fields.owedOn;
    this.#bookings = fields.bookings.map(booking => ({ ...booking }));
    this.#currency = fields.currency;
    this.#deducted = fields.deducted;
    this.#status = fields.status;
    this.#attempt = fields.attempt;
    this.#providerPayoutId = fields.providerPayoutId;
    this.#requestedAt = fields.requestedAt;
    this.#paidAt = fields.paidAt;
  }

  /**
   * The reference a payout of these bookings is asked under: the booking's id when it pays one booking (request 33), or else an id of
   * Akoste's own, the same for a host and a day (ADR 49). The sweep reads the payouts that carry it before it opens one.
   */
  static referenceFor(hostId: string, owedOn: string, bookingIds: string[], currency: string = 'EUR'): string {
    if (bookingIds.length === 1) return bookingIds[0] as string;
    // A weekly payout in euros keeps the reference it had before currencies; one in another currency is its own (ADR 86).
    const key = currency === 'EUR' ? `payout:${hostId}:${owedOn}` : `payout:${hostId}:${owedOn}:${currency}`;
    return uuidv5(key, BATCH_NAMESPACE);
  }

  /**
   * Opens the payout the bookings' stays earned the host, `owed`, to be asked of the provider. Each booking's amount is what
   * `Payment.hostPayoutOn` computed; each must be a whole number of cents above zero, and the bookings must be given once each. `attempt`
   * is which payout of the reference this is: one more than the payouts of it that failed (ADR 38). Nothing is recorded: owing a payout
   * is not yet a fact the provider made.
   */
  static owe({
    hostId,
    providerAccountId,
    owedOn,
    bookings,
    attempt,
    currency = 'EUR',
  }: {
    hostId: string;
    providerAccountId: string;
    owedOn: string;
    bookings: PayoutBooking[];
    attempt: number;
    /** The currency of every booking the payout pays (ADR 86). */
    currency?: string;
  }): IResult<Payout> {
    const ids = bookings.map(booking => booking.bookingId);
    if (
      bookings.length === 0 ||
      new Set(ids).size !== ids.length ||
      ids.some(id => typeof id !== 'string' || id === '')
    ) {
      return Result.fail(new InvalidPayoutBookings(ids));
    }
    for (const booking of bookings) {
      if (!isWholeCents(booking.amount)) return Result.fail(new InvalidPayoutAmount(booking.amount));
    }
    if (!Number.isInteger(attempt) || attempt < 1) {
      return Result.fail(new InvalidPayoutAmount(attempt));
    }

    return Result.ok(
      new Payout(
        Id.generate(),
        {
          reference: Payout.referenceFor(hostId, owedOn, ids, currency),
          hostId,
          providerAccountId,
          owedOn,
          bookings: bookings.map(booking => ({ bookingId: booking.bookingId, amount: booking.amount })),
          amount: bookings.reduce((sum, booking) => sum + booking.amount, 0),
          deducted: 0,
          currency,
          status: 'owed',
          attempt,
          providerPayoutId: null,
          requestedAt: null,
          paidAt: null,
        },
        0,
      ),
    );
  }

  /** Rebuilds a payout from storage. It records nothing: a stored payout is not a new fact. */
  static fromSnapshot(snapshot: PayoutSnapshot): Payout {
    const { id, version, ...fields } = snapshot;
    return new Payout(new Id(id), fields, version);
  }

  /**
   * What the host owed Akoste is deducted from the payout as it is opened, once (ADR 161): `amount` cents, a whole number from 0 to what
   * the bookings earned. The provider is then asked for the rest. A payout whose debt takes all it earned moves no money, and is not asked
   * of the provider: it reads paid at once, and records `PayoutPaid` for no amount. Only a payout owed, with nothing deducted yet, takes
   * a deduction; the payout is the same otherwise.
   */
  deductDebt(amount: unknown, at: Date): IResult<undefined> {
    if (this.#status !== 'owed' || this.#deducted !== 0) return Result.ok();
    const gross = this.grossAmount;
    if (typeof amount !== 'number' || !Number.isInteger(amount) || amount < 0 || amount > gross) {
      return Result.fail(new InvalidPayoutAmount(amount));
    }
    if (amount === 0) return Result.ok();

    this.#deducted = amount;
    if (amount === gross) {
      this.#status = 'paid';
      this.#requestedAt = at.toISOString();
      this.#paidAt = at.toISOString();
      this.record(
        PayoutPaidEvent.set({
          payoutId: this._id.value,
          reference: this.#reference,
          bookingIds: this.bookingIds,
          hostId: this.#hostId,
          amount: 0,
        }),
      );
    }
    return Result.ok();
  }

  /**
   * The key the provider request for this payout carries. It is per reference and per asking, not per row: a payout owed in a
   * transaction that a crash rolled back is owed again under the same key, so the provider answers with the payout it already made.
   */
  get idempotencyKey(): string {
    return `payout:${this.#reference}:${this.#attempt}`;
  }

  /**
   * The provider accepted the payout, to the account and amount asked, pending. Its answer is checked here: the account, the amount,
   * the reference must be the ones owed, and it must be pending. A payout that is not owed is nothing new. Records `PayoutRequested`.
   */
  requestPayout(answer: ProviderPayoutAnswer, at: Date): IResult<undefined> {
    if (this.#status !== 'owed') return Result.ok();
    if (typeof answer.id !== 'string' || answer.id.trim() === '') {
      return Result.fail(new InvalidProviderPayout('no payout id'));
    }
    if (answer.account !== this.#providerAccountId) {
      return Result.fail(new InvalidProviderPayout('a payout to another account'));
    }
    if (answer.amount !== this.amount) {
      return Result.fail(new InvalidProviderPayout('an amount other than the one owed'));
    }
    if (answer.currency !== this.#currency) {
      return Result.fail(new InvalidProviderPayout('a currency other than the one owed'));
    }
    if (answer.reference !== this.#reference) {
      return Result.fail(new InvalidProviderPayout('a reference other than the one owed'));
    }
    if (answer.status !== 'pending') {
      return Result.fail(new InvalidProviderPayout('a payout that is not pending'));
    }

    this.#status = 'pending';
    this.#providerPayoutId = answer.id;
    this.#requestedAt = at.toISOString();
    this.record(
      PayoutRequestedEvent.set({
        payoutId: this._id.value,
        reference: this.#reference,
        bookingIds: this.bookingIds,
        hostId: this.#hostId,
        providerPayoutId: answer.id,
        amount: this.amount,
      }),
    );
    return Result.ok();
  }

  /**
   * The provider says the payout was paid: the host has the money. Only a pending payout moves; one paid already is nothing new, and
   * an amount other than the one owed is refused. Records `PayoutPaid`.
   */
  receivePaid(answer: { amount?: unknown; currency?: unknown }, at: Date): IResult<undefined> {
    if (this.#status !== 'pending') return Result.ok();
    if (answer.amount !== undefined && answer.amount !== this.amount) {
      return Result.fail(new InvalidProviderPayout('an amount other than the one owed'));
    }
    if (answer.currency !== undefined && answer.currency !== this.#currency) {
      return Result.fail(new InvalidProviderPayout('a currency other than the one owed'));
    }

    this.#status = 'paid';
    this.#paidAt = at.toISOString();
    this.record(
      PayoutPaidEvent.set({
        payoutId: this._id.value,
        reference: this.#reference,
        bookingIds: this.bookingIds,
        hostId: this.#hostId,
        amount: this.amount,
      }),
    );
    return Result.ok();
  }

  /**
   * The provider says the payout failed, and no money moved. It reads `failed`, which is final: what it carried is owed again by a new
   * payout, opened by the next run under the next key (ADR 38). Only a pending payout fails; one that is not pending is nothing new.
   * Records `PayoutFailed`.
   */
  receiveFailed(): void {
    // A pending payout always carries the provider's id (requestPayout sets both): the guard only narrows the type.
    if (this.#status !== 'pending' || this.#providerPayoutId === null) return;

    this.#status = 'failed';
    this.record(
      PayoutFailedEvent.set({
        payoutId: this._id.value,
        reference: this.#reference,
        bookingIds: this.bookingIds,
        hostId: this.#hostId,
        providerPayoutId: this.#providerPayoutId,
        amount: this.amount,
      }),
    );
  }

  get reference(): string {
    return this.#reference;
  }

  get hostId(): string {
    return this.#hostId;
  }

  get providerAccountId(): string {
    return this.#providerAccountId;
  }

  get owedOn(): string {
    return this.#owedOn;
  }

  /** The bookings the payout pays, with what of each is paid. */
  get bookings(): PayoutBooking[] {
    return this.#bookings.map(booking => ({ ...booking }));
  }

  get bookingIds(): string[] {
    return this.#bookings.map(booking => booking.bookingId);
  }

  /** The one currency the payout is in (ADR 86). */
  get currency(): string {
    return this.#currency;
  }

  get id(): string {
    return this._id.value;
  }

  /** What the provider is asked to pay: the sum of the bookings less what the host owed (ADR 161), in the payout's currency's minor unit. */
  get amount(): number {
    return this.grossAmount - this.#deducted;
  }

  /** What the bookings earned the host, before what they owed is deducted: the sum of the bookings. */
  get grossAmount(): number {
    return this.#bookings.reduce((sum, booking) => sum + booking.amount, 0);
  }

  /** What the host owed Akoste and this payout deducted (ADR 161): 0 when nothing was owed. */
  get deducted(): number {
    return this.#deducted;
  }

  get status(): PayoutStatus {
    return this.#status;
  }

  get providerPayoutId(): string | null {
    return this.#providerPayoutId;
  }

  toSnapshot(): PayoutSnapshot {
    return {
      id: this._id.value,
      reference: this.#reference,
      hostId: this.#hostId,
      providerAccountId: this.#providerAccountId,
      owedOn: this.#owedOn,
      bookings: this.bookings,
      amount: this.amount,
      deducted: this.#deducted,
      currency: this.#currency,
      status: this.#status,
      attempt: this.#attempt,
      providerPayoutId: this.#providerPayoutId,
      requestedAt: this.#requestedAt,
      paidAt: this.#paidAt,
      version: this.version,
    };
  }
}

function isWholeCents(amount: unknown): amount is number {
  return typeof amount === 'number' && Number.isInteger(amount) && amount > 0;
}
