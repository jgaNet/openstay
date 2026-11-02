import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { PayoutPaidEvent, PayoutRequestedEvent } from './PayoutEvents';
import { InvalidPayoutAmount, InvalidProviderPayout } from './PayoutExceptions';
import { PayoutStatus } from './PayoutReadModels';

/** The provider's answer to a payout, as it is: the aggregate checks it, and nothing here decides a rule. */
export interface ProviderPayoutAnswer {
  id: unknown;
  account: unknown;
  amount: unknown;
  reference: unknown;
  status: unknown;
}

/** A payout as it is stored: one per booking, paid to the host's account once the stay has begun (ADR 37). */
export interface PayoutSnapshot {
  id: string;
  bookingId: string;
  hostId: string;
  providerAccountId: string;
  amount: number;
  status: PayoutStatus;
  /** Counts the provider requests the payout has been refused: a refused payout is asked again under a new key. */
  attempt: number;
  providerPayoutId: string | null;
  /** When the provider accepted the payout, an ISO instant; null while it is owed. */
  requestedAt: string | null;
  /** When the provider said the payout was paid, an ISO instant; null until then. */
  paidAt: string | null;
  version: number;
}

/**
 * What a host is paid for a booking (ADR 37). It is opened `owed` by the sweep, once per booking: the booking is its key, so a second
 * one is never opened, whatever the sweep finds. The provider accepts it as `pending`, and only the provider's word makes it `paid`. A
 * payout the provider refused, or that failed, is owed again and asked again under its next key. Each change that is a fact is a
 * domain event.
 */
export class Payout extends AggregateRoot {
  readonly #bookingId: string;
  readonly #hostId: string;
  readonly #providerAccountId: string;
  readonly #amount: number;
  #status: PayoutStatus;
  #attempt: number;
  #providerPayoutId: string | null;
  #requestedAt: string | null;
  #paidAt: string | null;

  private constructor(id: Id, fields: Omit<PayoutSnapshot, 'id' | 'version'>, version: number) {
    super(id, version);
    this.#bookingId = fields.bookingId;
    this.#hostId = fields.hostId;
    this.#providerAccountId = fields.providerAccountId;
    this.#amount = fields.amount;
    this.#status = fields.status;
    this.#attempt = fields.attempt;
    this.#providerPayoutId = fields.providerPayoutId;
    this.#requestedAt = fields.requestedAt;
    this.#paidAt = fields.paidAt;
  }

  /**
   * Opens the payout a booking's stay earned the host, `owed`, to be asked of the provider. The amount is what `Payment.hostPayoutOn`
   * computed; it must be a whole number of cents above zero. Nothing is recorded: owing a payout is not yet a fact the provider made.
   */
  static owe({
    bookingId,
    hostId,
    providerAccountId,
    amount,
  }: {
    bookingId: string;
    hostId: string;
    providerAccountId: string;
    amount: unknown;
  }): IResult<Payout> {
    if (typeof amount !== 'number' || !Number.isInteger(amount) || amount <= 0) {
      return Result.fail(new InvalidPayoutAmount(amount));
    }

    return Result.ok(
      new Payout(
        Id.generate(),
        {
          bookingId,
          hostId,
          providerAccountId,
          amount,
          status: 'owed',
          attempt: 1,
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
   * The key the provider request for this payout carries. It is per booking and per asking, not per row: a payout owed in a transaction
   * that a crash rolled back is owed again under the same key, so the provider answers with the payout it already made.
   */
  get idempotencyKey(): string {
    return `payout:${this.#bookingId}:${this.#attempt}`;
  }

  /**
   * The provider accepted the payout for the booking, to the account and amount asked, pending. Its answer is checked here: the
   * account, the amount and the booking must be the ones owed, and it must be pending. A payout that is not owed is nothing new.
   * Records `PayoutRequested`.
   */
  requestPayout(answer: ProviderPayoutAnswer, at: Date = new Date()): IResult<undefined> {
    if (this.#status !== 'owed') return Result.ok();
    if (typeof answer.id !== 'string' || answer.id.trim() === '') {
      return Result.fail(new InvalidProviderPayout('no payout id'));
    }
    if (answer.account !== this.#providerAccountId) {
      return Result.fail(new InvalidProviderPayout('a payout to another account'));
    }
    if (answer.amount !== this.#amount) {
      return Result.fail(new InvalidProviderPayout('an amount other than the one owed'));
    }
    if (answer.reference !== this.#bookingId) {
      return Result.fail(new InvalidProviderPayout('a reference other than the booking'));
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
        bookingId: this.#bookingId,
        hostId: this.#hostId,
        providerPayoutId: answer.id,
        amount: this.#amount,
      }),
    );
    return Result.ok();
  }

  /**
   * The provider says the payout was paid: the host has the money. Only a pending payout moves; one paid already is nothing new, and
   * an amount other than the one owed is refused. Records `PayoutPaid`.
   */
  receivePaid(answer: { amount?: unknown }, at: Date = new Date()): IResult<undefined> {
    if (this.#status !== 'pending') return Result.ok();
    if (answer.amount !== undefined && answer.amount !== this.#amount) {
      return Result.fail(new InvalidProviderPayout('an amount other than the one owed'));
    }

    this.#status = 'paid';
    this.#paidAt = at.toISOString();
    this.record(
      PayoutPaidEvent.set({
        payoutId: this._id.value,
        bookingId: this.#bookingId,
        hostId: this.#hostId,
        amount: this.#amount,
      }),
    );
    return Result.ok();
  }

  /**
   * The provider says the payout failed, and no money moved: it is owed again, and asked again by the next run under its next key
   * (ADR 37). A payout that is not pending is nothing new.
   */
  receiveFailed(): void {
    if (this.#status !== 'pending') return;

    this.#status = 'owed';
    this.#providerPayoutId = null;
    this.#requestedAt = null;
    this.#attempt += 1;
  }

  get bookingId(): string {
    return this.#bookingId;
  }

  get hostId(): string {
    return this.#hostId;
  }

  get providerAccountId(): string {
    return this.#providerAccountId;
  }

  get amount(): number {
    return this.#amount;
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
      bookingId: this.#bookingId,
      hostId: this.#hostId,
      providerAccountId: this.#providerAccountId,
      amount: this.#amount,
      status: this.#status,
      attempt: this.#attempt,
      providerPayoutId: this.#providerPayoutId,
      requestedAt: this.#requestedAt,
      paidAt: this.#paidAt,
      version: this.version,
    };
  }
}
