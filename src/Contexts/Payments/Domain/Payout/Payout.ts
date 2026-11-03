import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  PayoutFailedEvent,
  PayoutPaidEvent,
  PayoutRequestedEvent,
} from '@Contexts/Payments/Domain/Payout/Events/PayoutEvents';
import { InvalidPayout, InvalidProviderPayout } from '@Contexts/Payments/Domain/Payout/PayoutExceptions';

/**
 * Where a payout stands: `pending` until the provider says it is paid to the host's account (ADR 37); `failed` when the provider says it
 * could not be paid, which gives way to a new payout for the same booking (ADR 38).
 */
export type PayoutStatus = 'pending' | 'paid' | 'failed';

/** What the database holds of a payout, as it was last written. */
export interface PayoutSnapshot {
  id: string;
  bookingId: string;
  hostId: string;
  /** The provider's id of the host's account the payout was made to. */
  accountId: string;
  /** What the host is paid, in cents, as the provider was asked for it. */
  amount: number;
  status: PayoutStatus;
  /** The provider's id of the payout, as it gave it: the key its later words are recognised by. */
  providerPayoutId: string;
  /** When the payout was requested, as an ISO time. */
  at: string;
  version: number;
}

/**
 * What a booking's host is paid for it (ADR 37, ADR 38). A booking has one live payout at a time: it is requested once the host's account
 * is enabled, and is pending until the provider says it was paid. A payout the provider says failed is `failed` and is never paid; the
 * sweep then requests a new payout for the booking, so the two never both read paid. Only the provider's word moves a payout, and a word
 * about a payout OpenStay did not make is no change.
 */
export class Payout extends AggregateRoot {
  readonly bookingId: string;
  readonly hostId: string;
  readonly accountId: string;
  readonly amount: number;
  readonly providerPayoutId: string;
  readonly at: string;
  #status: PayoutStatus;

  private constructor(id: Id, version: number, state: Omit<PayoutSnapshot, 'id' | 'version'>) {
    super(id, version);
    this.bookingId = state.bookingId;
    this.hostId = state.hostId;
    this.accountId = state.accountId;
    this.amount = state.amount;
    this.providerPayoutId = state.providerPayoutId;
    this.at = state.at;
    this.#status = state.status;
  }

  /**
   * The payout the provider accepted for a booking's host: pending, for the amount asked, at the provider's id. Refuses what is not a
   * whole amount of cents of at least one, a payout without ids, and a provider word that is not pending. Records PayoutRequested.
   */
  static request({
    bookingId,
    hostId,
    accountId,
    amount,
    providerPayoutId,
    providerStatus,
    at = new Date().toISOString(),
  }: {
    bookingId: string;
    hostId: string;
    accountId: string;
    amount: number;
    providerPayoutId: string;
    providerStatus: string;
    at?: string;
  }): IResult<Payout> {
    const valid =
      bookingId.trim() !== '' &&
      hostId.trim() !== '' &&
      accountId.trim() !== '' &&
      Number.isInteger(amount) &&
      amount >= 1;
    if (!valid) return Result.fail(new InvalidPayout());
    if (providerPayoutId.trim() === '' || providerStatus !== 'pending') return Result.fail(new InvalidProviderPayout());

    const payout = new Payout(Id.generate(), 0, {
      bookingId,
      hostId,
      accountId,
      amount,
      status: 'pending',
      providerPayoutId,
      at,
    });
    payout.record(PayoutRequestedEvent.set({ payoutId: payout.toSnapshot().id, bookingId, hostId, amount }));
    return Result.ok(payout);
  }

  /** Rebuilds the payout from storage: records nothing, and throws on corrupted data. */
  static fromSnapshot(snapshot: PayoutSnapshot): Payout {
    if (!['pending', 'paid', 'failed'].includes(snapshot.status)) {
      throw new Error(`Corrupted payout ${snapshot.id}`);
    }
    return new Payout(new Id(snapshot.id), snapshot.version, {
      bookingId: snapshot.bookingId,
      hostId: snapshot.hostId,
      accountId: snapshot.accountId,
      amount: snapshot.amount,
      status: snapshot.status,
      providerPayoutId: snapshot.providerPayoutId,
      at: snapshot.at,
    });
  }

  get status(): PayoutStatus {
    return this.#status;
  }

  /**
   * The provider says the payout was paid to the host's account. Paid stays paid, and a failed payout never becomes paid (its replacement
   * is the one paid); a word about another payout is no change. Records PayoutPaid.
   */
  paid({ providerPayoutId }: { providerPayoutId: string }): IResult<unknown> {
    if (this.#status !== 'pending') return Result.ok();
    if (providerPayoutId !== this.providerPayoutId) return Result.ok();

    this.#status = 'paid';
    this.record(
      PayoutPaidEvent.set({
        payoutId: this._id.value,
        bookingId: this.bookingId,
        hostId: this.hostId,
        amount: this.amount,
      }),
    );
    return Result.ok();
  }

  /** The provider says the payout failed: it is not paid, and a new payout may be requested for the booking. Records PayoutFailed. */
  failed({ providerPayoutId }: { providerPayoutId: string }): IResult<unknown> {
    if (this.#status !== 'pending') return Result.ok();
    if (providerPayoutId !== this.providerPayoutId) return Result.ok();

    this.#status = 'failed';
    this.record(
      PayoutFailedEvent.set({
        payoutId: this._id.value,
        bookingId: this.bookingId,
        hostId: this.hostId,
        amount: this.amount,
      }),
    );
    return Result.ok();
  }

  toSnapshot(): PayoutSnapshot {
    return {
      id: this._id.value,
      bookingId: this.bookingId,
      hostId: this.hostId,
      accountId: this.accountId,
      amount: this.amount,
      status: this.#status,
      providerPayoutId: this.providerPayoutId,
      at: this.at,
      version: this.version,
    };
  }
}
