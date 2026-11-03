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

/** What one booking adds to a payout: the booking and its amount in cents. */
export interface PayoutLine {
  bookingId: string;
  amount: number;
}

/**
 * A payout as it is stored: plain values. `reference` is what the provider is told it pays (derived, never read back);
 * `attempts` counts the payouts of this booking the provider failed before this one (a single-booking payout only).
 */
export interface PayoutSnapshot {
  id: string;
  reference: string;
  bookings: PayoutLine[];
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

/** A payout the provider is to be asked for: its account there, its amount in cents, the bookings it pays, its reference and its attempt. */
export interface PayoutAsk {
  hostId: string;
  reference: string;
  bookingIds: string[];
  providerAccountId: string;
  amount: number;
  attempt: number;
}

/**
 * What a host is paid through the provider, for one booking (a daily schedule) or for everything due on their weekday (a weekly one,
 * docs/adr/0048-weekly-payouts.md): a booking is in one live payout at most, opened by the sweep, so that it is
 * paid once whatever the provider or a crash does (docs/adr/0035-payouts-once-per-booking.md). The provider is told the booking's id
 * as the reference of a payout of one booking, and the payout's own id as the reference of a payout of several.
 * It is asked of the provider while owed, and the provider's word moves it on: `requested` when the provider took it,
 * `paid` when the provider says it was paid, `failed` when it says it was not. Paid and failed are final: a failed payout
 * gives way to a new one for the booking, opened by the next sweep, so that a failed payout and its replacement never both
 * read paid (docs/adr/0036-failed-payouts-give-way.md).
 */
export class Payout extends AggregateRoot {
  readonly #bookings: PayoutLine[];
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
    bookings: PayoutLine[];
    hostId: string;
    providerAccountId: string;
    amount: number;
    status: PayoutStatus;
    providerPayoutId: string | null;
    attempts: number;
    at: string;
  }) {
    super(fields.id, fields.version);
    this.#bookings = fields.bookings;
    this.#hostId = fields.hostId;
    this.#providerAccountId = fields.providerAccountId;
    this.#amount = fields.amount;
    this.#status = fields.status;
    this.#providerPayoutId = fields.providerPayoutId;
    this.#attempts = fields.attempts;
    this.#at = fields.at;
  }

  /** Opens the payout of a host, owed, for the bookings and the amounts the payments decided at `at`. Records nothing: it is asked next. */
  static open({
    bookings,
    hostId,
    providerAccountId,
    attempts = 0,
    at = new Date(),
  }: {
    bookings: PayoutLine[];
    hostId: string;
    providerAccountId: string;
    attempts?: number;
    at?: Date;
  }): Payout {
    if (bookings.length === 0) throw new Error('A payout pays at least one booking');
    return new Payout({
      id: Id.generate(),
      version: 0,
      bookings: bookings.map(line => ({ ...line })),
      hostId,
      providerAccountId,
      amount: bookings.reduce((sum, line) => sum + line.amount, 0),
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
      bookings: snapshot.bookings.map(line => ({ ...line })),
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
      reference: this.reference,
      bookings: this.#bookings.map(line => ({ ...line })),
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
      reference: this.reference,
      bookingIds: this.#bookings.map(line => line.bookingId),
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

  /** What the provider is told this payout pays: the booking's id for one booking, the payout's own id for several. */
  get reference(): string {
    return this.#bookings.length === 1 ? this.#bookings[0].bookingId : this.id.value;
  }

  get bookings(): PayoutLine[] {
    return this.#bookings.map(line => ({ ...line }));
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
      reference: this.reference,
      bookings: this.#bookings.map(line => ({ ...line })),
      hostId: this.#hostId,
      amount: this.#amount,
      providerPayoutId,
    };
  }
}
