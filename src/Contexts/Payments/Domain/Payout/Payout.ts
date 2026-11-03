import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  PayoutFailedEvent,
  PayoutPaidEvent,
  PayoutRequestedEvent,
} from '@Contexts/Payments/Domain/Payout/Events/PayoutEvents';
import { InvalidPayout, InvalidProviderPayout } from '@Contexts/Payments/Domain/Payout/PayoutExceptions';

/**
 * Where a payout stands: `pending` until the provider says it is paid to the host's account (ADR 37); `failed` when the provider says it
 * could not be paid, which gives way to a new payout for the same bookings (ADR 38).
 */
export type PayoutStatus = 'pending' | 'paid' | 'failed';

/** One booking a payout pays: what the booking is owed, in cents. */
export interface PayoutLine {
  bookingId: string;
  amount: number;
}

/** What the database holds of a payout, as it was last written. */
export interface PayoutSnapshot {
  id: string;
  /** What the provider was told the payout is for: a booking's id when it pays one booking, OpenStay's own id when it pays several. */
  reference: string;
  hostId: string;
  /** The provider's id of the host's account the payout was made to. */
  accountId: string;
  /** The bookings the payout pays, each with its share of the amount. */
  lines: PayoutLine[];
  status: PayoutStatus;
  /** The provider's id of the payout, as it gave it: the key its later words are recognised by. */
  providerPayoutId: string;
  /** When the payout was requested, as an ISO time. */
  at: string;
  version: number;
}

/**
 * What a host is paid for a set of their bookings (ADR 37, ADR 38, feature 47). A booking has one live payout at a time: a payout is
 * requested once the host's account is enabled, and is pending until the provider says it was paid. A payout the provider says failed
 * is `failed` and is never paid; the sweep then requests a new payout for the same bookings, so the two never both read paid. Only the
 * provider's word moves a payout, and a word about a payout OpenStay did not make is no change.
 */
export class Payout extends AggregateRoot {
  readonly reference: string;
  readonly hostId: string;
  readonly accountId: string;
  readonly providerPayoutId: string;
  readonly at: string;
  readonly #lines: PayoutLine[];
  #status: PayoutStatus;

  private constructor(id: Id, version: number, state: Omit<PayoutSnapshot, 'id' | 'version'>) {
    super(id, version);
    this.reference = state.reference;
    this.hostId = state.hostId;
    this.accountId = state.accountId;
    this.providerPayoutId = state.providerPayoutId;
    this.at = state.at;
    this.#lines = state.lines.map(line => ({ ...line }));
    this.#status = state.status;
  }

  /**
   * The payout the provider accepted for a host's bookings: pending, for the sum of their lines, at the provider's id. Refuses a payout
   * with no lines, a booking named twice, a share that is not a whole amount of cents of at least one, a payout without ids, and a
   * provider word that is not pending. Records PayoutRequested.
   */
  static request({
    reference,
    hostId,
    accountId,
    lines,
    providerPayoutId,
    providerStatus,
    at = new Date().toISOString(),
  }: {
    reference: string;
    hostId: string;
    accountId: string;
    lines: PayoutLine[];
    providerPayoutId: string;
    providerStatus: string;
    at?: string;
  }): IResult<Payout> {
    const bookingIds = lines.map(line => line.bookingId);
    const valid =
      reference.trim() !== '' &&
      hostId.trim() !== '' &&
      accountId.trim() !== '' &&
      lines.length >= 1 &&
      lines.every(line => line.bookingId.trim() !== '' && Number.isInteger(line.amount) && line.amount >= 1) &&
      new Set(bookingIds).size === bookingIds.length;
    if (!valid) return Result.fail(new InvalidPayout());
    if (providerPayoutId.trim() === '' || providerStatus !== 'pending') return Result.fail(new InvalidProviderPayout());

    const payout = new Payout(Id.generate(), 0, {
      reference,
      hostId,
      accountId,
      lines,
      status: 'pending',
      providerPayoutId,
      at,
    });
    payout.record(
      PayoutRequestedEvent.set({
        payoutId: payout.toSnapshot().id,
        bookingIds,
        hostId,
        amount: payout.amount,
      }),
    );
    return Result.ok(payout);
  }

  /** Rebuilds the payout from storage: records nothing, and throws on corrupted data. */
  static fromSnapshot(snapshot: PayoutSnapshot): Payout {
    if (!['pending', 'paid', 'failed'].includes(snapshot.status) || snapshot.lines.length === 0) {
      throw new Error(`Corrupted payout ${snapshot.id}`);
    }
    return new Payout(new Id(snapshot.id), snapshot.version, {
      reference: snapshot.reference,
      hostId: snapshot.hostId,
      accountId: snapshot.accountId,
      lines: snapshot.lines,
      status: snapshot.status,
      providerPayoutId: snapshot.providerPayoutId,
      at: snapshot.at,
    });
  }

  get status(): PayoutStatus {
    return this.#status;
  }

  /** What the provider was asked to pay, in cents: the sum of the lines. */
  get amount(): number {
    return this.#lines.reduce((sum, line) => sum + line.amount, 0);
  }

  /** The bookings the payout pays, each with its share, in the order they were requested. */
  get lines(): PayoutLine[] {
    return this.#lines.map(line => ({ ...line }));
  }

  get bookingIds(): string[] {
    return this.#lines.map(line => line.bookingId);
  }

  /**
   * The provider says the payout was paid to the host's account. Paid stays paid, and a failed payout never becomes paid (its replacement
   * is the one paid); a word about another payout is no change. Records PayoutPaid.
   */
  paid({ providerPayoutId }: { providerPayoutId: string }): IResult<unknown> {
    if (this.#status !== 'pending') return Result.ok();
    if (providerPayoutId !== this.providerPayoutId) return Result.ok();

    this.#status = 'paid';
    this.record(PayoutPaidEvent.set(this.fact()));
    return Result.ok();
  }

  /** The provider says the payout failed: it is not paid, and its bookings may be requested again. Records PayoutFailed. */
  failed({ providerPayoutId }: { providerPayoutId: string }): IResult<unknown> {
    if (this.#status !== 'pending') return Result.ok();
    if (providerPayoutId !== this.providerPayoutId) return Result.ok();

    this.#status = 'failed';
    this.record(PayoutFailedEvent.set(this.fact()));
    return Result.ok();
  }

  private fact() {
    return {
      payoutId: this._id.value,
      bookingIds: this.bookingIds,
      hostId: this.hostId,
      amount: this.amount,
    };
  }

  toSnapshot(): PayoutSnapshot {
    return {
      id: this._id.value,
      reference: this.reference,
      hostId: this.hostId,
      accountId: this.accountId,
      lines: this.lines,
      status: this.#status,
      providerPayoutId: this.providerPayoutId,
      at: this.at,
      version: this.version,
    };
  }
}
