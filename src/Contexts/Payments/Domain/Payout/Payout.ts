import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  PayoutFailedEvent,
  PayoutPaidEvent,
  PayoutRequestedEvent,
} from '@Contexts/Payments/Domain/Payout/Events/PayoutEvents';

/**
 * Where a payout stands: owed until the provider takes the request; pending once the provider took it, until it says it was
 * paid or failed; paid, for good; failed, for good (a new payout replaces it). The host reads owed and pending alike as pending.
 */
export const PayoutStatus = { OWED: 'owed', PENDING: 'pending', PAID: 'paid', FAILED: 'failed' } as const;
export type PayoutStatus = (typeof PayoutStatus)[keyof typeof PayoutStatus];

/** A payout as it is stored: plain values. `attempts` counts the payouts of this booking the provider failed before this one. */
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
  hostId: string;
  bookingId: string;
  providerAccountId: string;
  amount: number;
  attempt: number;
}

/**
 * What one booking's host is paid through the provider: one live payout per booking, opened by the sweep, so that the booking is
 * paid once whatever the provider or a crash does (docs/adr/0035-payouts-once-per-booking.md).
 * It is asked of the provider while owed, and the provider's word moves it on: `requested` when the provider took it,
 * `paid` when the provider says it was paid, `failed` when it says it was not. Paid and failed are final: a failed payout
 * gives way to a new one for the booking, opened by the next sweep, so that a failed payout and its replacement never both
 * read paid (docs/adr/0036-failed-payouts-give-way.md).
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
    attempts = 0,
    at = new Date(),
  }: {
    bookingId: string;
    hostId: string;
    providerAccountId: string;
    amount: number;
    attempts?: number;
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
      attempts,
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
      hostId: this.#hostId,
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
  paid({
    providerPayoutId,
    amount,
    at = new Date(),
  }: {
    providerPayoutId: string;
    amount: number;
    at?: Date;
  }): IResult {
    if (this.#status === PayoutStatus.PAID || this.#status === PayoutStatus.FAILED || amount !== this.#amount)
      return Result.ok();
    if (this.#providerPayoutId !== null && this.#providerPayoutId !== providerPayoutId) return Result.ok();

    this.#status = PayoutStatus.PAID;
    this.#providerPayoutId = providerPayoutId;
    this.record(PayoutPaidEvent.set({ ...this.facts(providerPayoutId), at: at.toISOString() }));
    return Result.ok();
  }

  /** The provider says the payout failed: it is over, `PayoutFailed` is recorded, and a new payout replaces it. A word about any other payout is ignored. */
  failed({ providerPayoutId }: { providerPayoutId: string }): IResult {
    if (this.#status !== PayoutStatus.PENDING || this.#providerPayoutId !== providerPayoutId) return Result.ok();

    this.#status = PayoutStatus.FAILED;
    this.record(PayoutFailedEvent.set(this.facts(providerPayoutId)));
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
