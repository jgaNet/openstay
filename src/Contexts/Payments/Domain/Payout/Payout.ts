import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { PayoutFailedEvent, PayoutPaidEvent, PayoutRequestedEvent } from './PayoutEvents';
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

/**
 * A payout as it is stored: paid to the host's account once the stay has begun (ADR 37). A booking has at most one payout that is not
 * failed; a failed one gives way to a new payout for the booking (ADR 38).
 */
export interface PayoutSnapshot {
  id: string;
  bookingId: string;
  hostId: string;
  providerAccountId: string;
  amount: number;
  status: PayoutStatus;
  /**
   * Which payout of the booking this is, from 1: the provider request carries it in its key, so a payout given way to by a failed one
   * is asked under the next key. Refusals of a request do not count: the same payout is asked again under the same key.
   */
  attempt: number;
  providerPayoutId: string | null;
  /** When the provider accepted the payout, an ISO instant; null while it is owed. */
  requestedAt: string | null;
  /** When the provider said the payout was paid, an ISO instant; null until then. */
  paidAt: string | null;
  version: number;
}

/**
 * What a host is paid for a booking (ADR 37, ADR 38). It is opened `owed` by the sweep, and at most one payout of a booking is live at a
 * time: the sweep opens no second one while a payout is owed, pending or paid. The provider accepts it as `pending`, and only the
 * provider's word makes it `paid`. A payout the provider refused is asked again under the same key. A payout the provider says failed
 * is `failed`, which is final: a new payout for the booking, under the next key, is what is owed again. Each change that is a fact is
 * a domain event.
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
   * computed; it must be a whole number of cents above zero. `attempt` is which payout of the booking this is: one more than the
   * booking's failed payouts (ADR 38). Nothing is recorded: owing a payout is not yet a fact the provider made.
   */
  static owe({
    bookingId,
    hostId,
    providerAccountId,
    amount,
    attempt,
  }: {
    bookingId: string;
    hostId: string;
    providerAccountId: string;
    amount: unknown;
    attempt: number;
  }): IResult<Payout> {
    if (typeof amount !== 'number' || !Number.isInteger(amount) || amount <= 0) {
      return Result.fail(new InvalidPayoutAmount(amount));
    }
    if (!Number.isInteger(attempt) || attempt < 1) {
      return Result.fail(new InvalidPayoutAmount(attempt));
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
   * The provider says the payout failed, and no money moved. It reads `failed`, which is final: what it carried is owed again by a new
   * payout for the booking, opened by the next run under the next key (ADR 38). Only a pending payout fails; one that is not pending is
   * nothing new. Records `PayoutFailed`.
   */
  receiveFailed(): void {
    // A pending payout always carries the provider's id (requestPayout sets both): the guard only narrows the type.
    if (this.#status !== 'pending' || this.#providerPayoutId === null) return;

    this.#status = 'failed';
    this.record(
      PayoutFailedEvent.set({
        payoutId: this._id.value,
        bookingId: this.#bookingId,
        hostId: this.#hostId,
        providerPayoutId: this.#providerPayoutId,
        amount: this.#amount,
      }),
    );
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
