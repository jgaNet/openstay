import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { InvalidDonationAmount } from '@Contexts/Payments/Domain/DonationPayment/DonationPaymentExceptions';

import {
  DonationSubscriptionAmountChangedEvent,
  DonationSubscriptionCancelledEvent,
  DonationSubscriptionChargedEvent,
  DonationSubscriptionLapsedEvent,
  DonationSubscriptionStartedEvent,
} from './DonationSubscriptionEvents';
import { InvalidProviderDonationSubscription } from './DonationSubscriptionExceptions';
import { DonationSubscriptionStatus } from './DonationSubscriptionReadModels';

/** A monthly donation's subscription as it is stored. `monthlyDonationId` is the id Sustainability born the pledge with: one per pledge. */
export interface DonationSubscriptionSnapshot {
  id: string;
  monthlyDonationId: string;
  amount: number;
  status: DonationSubscriptionStatus;
  /** The provider's id of what it opened (Stripe's Checkout Session), until it names the subscription itself. */
  providerId: string | null;
  /** The provider's subscription, as its first month taken names it; null until then. */
  providerSubscriptionId: string | null;
  payUrl: string | null;
  /** The provider's charges already taken: a charge counts once. */
  charges: string[];
  version: number;
}

/**
 * The subscription of one monthly donation at the provider (ADR 139). The provider takes each month and retries one it could not take;
 * Payments opens it once, under the pledge's own idempotency key, changes its amount and ends it at its donor's word. Each charge the
 * provider says it took counts once, and is a donation; a charge taken after a stop is still money given. A subscription its donor
 * ended does not lapse; one the provider gave up does. Nothing here is a booking's money.
 */
export class DonationSubscription extends AggregateRoot {
  readonly #monthlyDonationId: string;
  #amount: number;
  #status: DonationSubscriptionStatus;
  #providerId: string | null;
  #providerSubscriptionId: string | null;
  #payUrl: string | null;
  #charges: string[];

  private constructor(id: Id, fields: Omit<DonationSubscriptionSnapshot, 'id' | 'version'>, version: number) {
    super(id, version);
    this.#monthlyDonationId = fields.monthlyDonationId;
    this.#amount = fields.amount;
    this.#status = fields.status;
    this.#providerId = fields.providerId;
    this.#providerSubscriptionId = fields.providerSubscriptionId;
    this.#payUrl = fields.payUrl;
    this.#charges = [...fields.charges];
  }

  /** A monthly donation's subscription, requested and not yet asked of the provider. It records nothing: the pledge is Sustainability's fact. */
  static request({
    monthlyDonationId,
    amount,
  }: {
    monthlyDonationId: string;
    amount: number;
  }): IResult<DonationSubscription> {
    if (!Number.isInteger(amount) || amount <= 0) return Result.fail(new InvalidDonationAmount(amount));
    return Result.ok(
      new DonationSubscription(
        Id.generate(),
        {
          monthlyDonationId,
          amount,
          status: 'requested',
          providerId: null,
          providerSubscriptionId: null,
          payUrl: null,
          charges: [],
        },
        0,
      ),
    );
  }

  /** Rebuilds a subscription from storage. It records nothing: a stored subscription is not a new fact. */
  static fromSnapshot(snapshot: DonationSubscriptionSnapshot): DonationSubscription {
    const { id, version, ...fields } = snapshot;
    if (!Array.isArray(fields.charges) || !Number.isInteger(fields.amount)) {
      throw new Error(`Corrupted donation subscription ${id}`);
    }
    return new DonationSubscription(new Id(id), fields, version);
  }

  /** The key the provider request carries: the pledge's own, so the provider is asked once per monthly donation. */
  get providerIdempotencyKey(): string {
    return `donation-subscription:${this.#monthlyDonationId}`;
  }

  /** The reference the provider keeps on the subscription, by which its webhooks name it. */
  get reference(): string {
    return `monthly-donation:${this.#monthlyDonationId}`;
  }

  /** Takes the provider's answer to the request. Asking again, once it is under way, changes nothing. */
  openAtProvider(provider: { id: string; payUrl: string }): IResult<undefined> {
    if (typeof provider.id !== 'string' || provider.id === '' || typeof provider.payUrl !== 'string') {
      return Result.fail(new InvalidProviderDonationSubscription('no id or no page'));
    }
    if (this.#status !== 'requested') return Result.ok();

    this.#status = 'started';
    this.#providerId = provider.id;
    this.#payUrl = provider.payUrl;
    this.record(
      DonationSubscriptionStartedEvent.set({
        donationSubscriptionId: this._id.value,
        monthlyDonationId: this.#monthlyDonationId,
        providerId: provider.id,
        amount: this.#amount,
      }),
    );
    return Result.ok();
  }

  /**
   * The provider says it took a month, under `chargeId`, with its fee: true when the charge is new and is said as a donation, false when
   * it was already taken, and nothing changes. The first month makes a started subscription active; a month taken after a stop or a
   * lapse is still money given, and counts.
   */
  providerCharged(input: {
    chargeId: string;
    subscriptionId: string | null;
    amount: number;
    fee: number;
  }): IResult<boolean> {
    if (typeof input.chargeId !== 'string' || input.chargeId === '') {
      return Result.fail(new InvalidProviderDonationSubscription('a charge with no id'));
    }
    if (!Number.isInteger(input.amount) || input.amount <= 0 || !Number.isInteger(input.fee) || input.fee < 0) {
      return Result.fail(new InvalidProviderDonationSubscription('a charge with no amount or no fee'));
    }
    if (this.#charges.includes(input.chargeId)) return Result.ok(false);

    this.#charges.push(input.chargeId);
    if (input.subscriptionId && this.#providerSubscriptionId === null) {
      this.#providerSubscriptionId = input.subscriptionId;
    }
    if (this.#status === 'requested' || this.#status === 'started') this.#status = 'active';
    this.record(
      DonationSubscriptionChargedEvent.set({
        donationSubscriptionId: this._id.value,
        monthlyDonationId: this.#monthlyDonationId,
        chargeId: input.chargeId,
        amount: input.amount,
        fee: input.fee,
      }),
    );
    return Result.ok(true);
  }

  /** The provider takes `amount` from the next month on. One that ended, or the same amount, changes nothing and records nothing. */
  amountChanged(amount: number): IResult<undefined> {
    if (!Number.isInteger(amount) || amount <= 0) return Result.fail(new InvalidDonationAmount(amount));
    if (this.isEnded || amount === this.#amount) return Result.ok();

    this.#amount = amount;
    this.record(
      DonationSubscriptionAmountChangedEvent.set({
        donationSubscriptionId: this._id.value,
        monthlyDonationId: this.#monthlyDonationId,
        amount,
      }),
    );
    return Result.ok();
  }

  /** The provider ended it at its donor's word. One that already ended changes nothing and records nothing. */
  endAtDonorsWord(): void {
    if (this.isEnded) return;
    this.#status = 'cancelled';
    this.record(
      DonationSubscriptionCancelledEvent.set({
        donationSubscriptionId: this._id.value,
        monthlyDonationId: this.#monthlyDonationId,
      }),
    );
  }

  /** The provider says the subscription ended. One its donor stopped, or that already lapsed, changes nothing: only a give-up lapses. */
  providerEnded(reason: string): void {
    if (this.isEnded) return;
    this.#status = 'lapsed';
    this.record(
      DonationSubscriptionLapsedEvent.set({
        donationSubscriptionId: this._id.value,
        monthlyDonationId: this.#monthlyDonationId,
        reason,
      }),
    );
  }

  /** Whether it ended, at its donor's word or the provider's. */
  get isEnded(): boolean {
    return this.#status === 'cancelled' || this.#status === 'lapsed';
  }

  /**
   * What the provider knows it by, to change or end it: its subscription once a month named it, else what it opened (a page not yet
   * paid); null while the provider has not answered.
   */
  get providerTarget(): string | null {
    return this.#providerSubscriptionId ?? this.#providerId;
  }

  get monthlyDonationId(): string {
    return this.#monthlyDonationId;
  }

  get amount(): number {
    return this.#amount;
  }

  get status(): DonationSubscriptionStatus {
    return this.#status;
  }

  toSnapshot(): DonationSubscriptionSnapshot {
    return {
      id: this._id.value,
      monthlyDonationId: this.#monthlyDonationId,
      amount: this.#amount,
      status: this.#status,
      providerId: this.#providerId,
      providerSubscriptionId: this.#providerSubscriptionId,
      payUrl: this.#payUrl,
      charges: [...this.#charges],
      version: this.version,
    };
  }
}
