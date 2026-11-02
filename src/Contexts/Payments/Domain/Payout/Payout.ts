import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { PayoutPaidEvent, PayoutRequestedEvent } from '@Contexts/Payments/Domain/Payout/Events/PayoutEvents';

/**
 * Where a payout stands: owed until the provider takes the request (it is asked, again after a failure); pending once the
 * provider took it, until it says it was paid; paid, for good. The host reads owed and pending alike as pending.
 */
export const PayoutStatus = { OWED: 'owed', PENDING: 'pending', PAID: 'paid' } as const;
export type PayoutStatus = (typeof PayoutStatus)[keyof typeof PayoutStatus];

/** A payout as it is stored: plain values. `attempts` counts the requests the provider failed before the one in hand. */
export interface PayoutSnapshot {
  id: string;
  bookingId: string;
  hostId: string;
  providerAccountId: string;
  amount: number;
  status: PayoutStatus;
  providerPayoutId: string | null;
  attempts: number;
  /** When the payout was opened, as an ISO time. */
  at: string;
  version: number;
}

/** A payout the provider is to be asked for: its account there, its amount in cents, the booking it pays and its attempt. */
export interface PayoutAsk {
  bookingId: string;
  providerAccountId: string;
  amount: number;
  attempt: number;
}

/**
 * What one booking's host is paid through the provider: one payout per booking, opened once by the sweep and never opened
 * again, so that the booking is paid once whatever the provider or a crash does (docs/adr/0035-payouts-once-per-booking.md).
 * It is asked of the provider while owed, and the provider's word moves it on: `requested` when the provider took it,
 * `paid` when the provider says it was paid, `failed` when it says it was not, which makes it owed again to be asked as a new
 * attempt. Paid is final.
 */
export class Payout extends AggregateRoot {
  readonly #bookingId: string;
  readonly #hostId: string;
  readonly #providerAccountId: string;
  readonly #amount: number;
  readonly #at: string;
  #status: PayoutStatus;
  #providerPayoutId: string | null;
  #attempts: number;

  private constructor(fields: {
    id: Id;
    version: number;
    bookingId: string;
    hostId: string;
    providerAccountId: string;
    amount: number;
    status: PayoutStatus;
    providerPayoutId: string | null;
    attempts: number;
    at: string;
  }) {
    super(fields.id, fields.version);
    this.#bookingId = fields.bookingId;
    this.#hostId = fields.hostId;
    this.#providerAccountId = fields.providerAccountId;
    this.#amount = fields.amount;
    this.#status = fields.status;
    this.#providerPayoutId = fields.providerPayoutId;
    this.#attempts = fields.attempts;
    this.#at = fields.at;
  }

  /** Opens the payout of a booking's host, owed, for the amount the payment decided at `at`. Records nothing: it is asked next. */
  static open({
    bookingId,
    hostId,
    providerAccountId,
    amount,
    at = new Date(),
  }: {
    bookingId: string;
    hostId: string;
    providerAccountId: string;
    amount: number;
    at?: Date;
  }): Payout {
    return new Payout({
      id: Id.generate(),
      version: 0,
      bookingId,
      hostId,
      providerAccountId,
      amount,
      status: PayoutStatus.OWED,
      providerPayoutId: null,
      attempts: 0,
      at: at.toISOString(),
    });
  }

  /** Rebuilds a payout from storage. Records nothing. */
  static fromSnapshot(snapshot: PayoutSnapshot): Payout {
    return new Payout({
      id: new Id(snapshot.id),
      version: snapshot.version,
      bookingId: snapshot.bookingId,
      hostId: snapshot.hostId,
      providerAccountId: snapshot.providerAccountId,
      amount: snapshot.amount,
      status: snapshot.status,
      providerPayoutId: snapshot.providerPayoutId,
      attempts: snapshot.attempts,
      at: snapshot.at,
    });
  }

  toSnapshot(): PayoutSnapshot {
    return {
      id: this.id.value,
      bookingId: this.#bookingId,
      hostId: this.#hostId,
      providerAccountId: this.#providerAccountId,
      amount: this.#amount,
      status: this.#status,
      providerPayoutId: this.#providerPayoutId,
      attempts: this.#attempts,
      at: this.#at,
      version: this.version,
    };
  }

  /** The request to make of the provider, while the payout is owed; undefined once it was taken. */
  ask(): PayoutAsk | undefined {
    if (this.#status !== PayoutStatus.OWED) return undefined;
    return {
      bookingId: this.#bookingId,
      providerAccountId: this.#providerAccountId,
      amount: this.#amount,
      attempt: this.#attempts,
    };
  }

  /** The provider took the request and gave it an id: the payout is pending, and `PayoutRequested` is recorded. */
  requested({ providerPayoutId }: { providerPayoutId: string }): IResult {
    if (this.#status !== PayoutStatus.OWED) return Result.ok();

    this.#status = PayoutStatus.PENDING;
    this.#providerPayoutId = providerPayoutId;
    this.record(PayoutRequestedEvent.set(this.facts(providerPayoutId)));
    return Result.ok();
  }

  /**
   * The provider says the payout was paid, for `amount` cents. Only the provider's word makes it paid, and only for the amount
   * this payout carries: a word about another payout, or for another amount, changes nothing. A payout the provider paid before
   * this one heard its id (still owed) is paid all the same, for the booking it names.
   */
  paid({ providerPayoutId, amount }: { providerPayoutId: string; amount: number }): IResult {
    if (this.#status === PayoutStatus.PAID || amount !== this.#amount) return Result.ok();
    if (this.#providerPayoutId !== null && this.#providerPayoutId !== providerPayoutId) return Result.ok();

    this.#status = PayoutStatus.PAID;
    this.#providerPayoutId = providerPayoutId;
    this.record(PayoutPaidEvent.set(this.facts(providerPayoutId)));
    return Result.ok();
  }

  /** The provider says the payout failed: it is owed again, to be asked as a new attempt. A word about any other payout is ignored. */
  failed({ providerPayoutId }: { providerPayoutId: string }): IResult {
    if (this.#status !== PayoutStatus.PENDING || this.#providerPayoutId !== providerPayoutId) return Result.ok();

    this.#status = PayoutStatus.OWED;
    this.#providerPayoutId = null;
    this.#attempts += 1;
    return Result.ok();
  }

  get id(): Id {
    return this._id;
  }

  get bookingId(): string {
    return this.#bookingId;
  }

  get hostId(): string {
    return this.#hostId;
  }

  get amount(): number {
    return this.#amount;
  }

  get status(): PayoutStatus {
    return this.#status;
  }

  get at(): string {
    return this.#at;
  }

  private facts(providerPayoutId: string) {
    return {
      payoutId: this.id.value,
      bookingId: this.#bookingId,
      hostId: this.#hostId,
      amount: this.#amount,
      providerPayoutId,
    };
  }
}
