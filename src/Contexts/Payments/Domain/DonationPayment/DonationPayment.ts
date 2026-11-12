import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { DonationPaymentStatus } from '@Contexts/Payments/Domain/DonationPayment/DonationPaymentReadModels';
import {
  DonationPaymentFailedEvent,
  DonationPaymentStartedEvent,
  DonationPaymentSucceededEvent,
} from '@Contexts/Payments/Domain/DonationPayment/DonationPaymentEvents';
import {
  InvalidDonationAmount,
  InvalidProviderDonationPayment,
} from '@Contexts/Payments/Domain/DonationPayment/DonationPaymentExceptions';

/** A donation's payment as it is stored. `donationId` is the id Sustainability born the donation with: one payment per donation. */
export interface DonationPaymentSnapshot {
  id: string;
  donationId: string;
  amount: number;
  status: DonationPaymentStatus;
  providerPaymentId: string | null;
  payUrl: string | null;
  fee: number;
  failureReason: string | null;
  version: number;
}

/**
 * The payment of one donation at the provider (feature 80). It is requested once: the provider is asked under the donation's own
 * idempotency key, so a retry after a crash finds the first payment and never a second one. The provider's word moves it: `paid` is
 * final, a `failed` donation is never paid again through this payment (the donor gives again, with a new donation), and a success or
 * a failure the donation has already had changes nothing (a webhook counts once). A donation is never a booking's payment: nothing
 * here is a booking's money.
 */
export class DonationPayment extends AggregateRoot {
  readonly #donationId: string;
  readonly #amount: number;
  #status: DonationPaymentStatus;
  #providerPaymentId: string | null;
  #payUrl: string | null;
  #fee: number;
  #failureReason: string | null;

  private constructor(id: Id, fields: Omit<DonationPaymentSnapshot, 'id' | 'version'>, version: number) {
    super(id, version);
    this.#donationId = fields.donationId;
    this.#amount = fields.amount;
    this.#status = fields.status;
    this.#providerPaymentId = fields.providerPaymentId;
    this.#payUrl = fields.payUrl;
    this.#fee = fields.fee;
    this.#failureReason = fields.failureReason;
  }

  /** A donation's payment, requested and not yet asked of the provider. Recorded nothing: the request is the donation's fact. */
  static request({ donationId, amount }: { donationId: string; amount: number }): IResult<DonationPayment> {
    if (!Number.isInteger(amount) || amount <= 0) return Result.fail(new InvalidDonationAmount(amount));
    return Result.ok(
      new DonationPayment(
        Id.generate(),
        {
          donationId,
          amount,
          status: 'requested',
          providerPaymentId: null,
          payUrl: null,
          fee: 0,
          failureReason: null,
        },
        0,
      ),
    );
  }

  /** Rebuilds a donation's payment from storage. It records nothing: a stored payment is not a new fact. */
  static fromSnapshot(snapshot: DonationPaymentSnapshot): DonationPayment {
    const { id, version, ...fields } = snapshot;
    return new DonationPayment(new Id(id), fields, version);
  }

  /** The key the provider request carries: the donation's own, so the provider is asked once per donation. */
  get providerIdempotencyKey(): string {
    return `donation-payment:${this.#donationId}`;
  }

  /** Takes the provider's answer to the request. Asking again, once it is under way, changes nothing. */
  beginAtProvider(providerPayment: { id: string; payUrl: string }): IResult<undefined> {
    if (
      typeof providerPayment.id !== 'string' ||
      providerPayment.id === '' ||
      typeof providerPayment.payUrl !== 'string'
    ) {
      return Result.fail(new InvalidProviderDonationPayment());
    }
    if (this.#status !== 'requested') return Result.ok();

    this.#status = 'started';
    this.#providerPaymentId = providerPayment.id;
    this.#payUrl = providerPayment.payUrl;
    this.record(
      DonationPaymentStartedEvent.set({
        donationPaymentId: this._id.value,
        donationId: this.#donationId,
        providerPaymentId: providerPayment.id,
        amount: this.#amount,
      }),
    );
    return Result.ok();
  }

  /** The provider says the payment succeeded, for the amount asked and with its fee. A repeated success changes nothing. */
  providerSucceeded({ amount, fee }: { amount: number; fee: number }): IResult<undefined> {
    if (amount !== this.#amount || !Number.isInteger(fee) || fee < 0)
      return Result.fail(new InvalidProviderDonationPayment());
    if (this.#status === 'paid') return Result.ok();

    this.#status = 'paid';
    this.#fee = fee;
    this.record(
      DonationPaymentSucceededEvent.set({
        donationPaymentId: this._id.value,
        donationId: this.#donationId,
        amount: this.#amount,
        fee,
      }),
    );
    return Result.ok();
  }

  /** The provider says the payment failed. A donation already paid stays paid; one already failed changes nothing. */
  providerFailed(reason: string): void {
    if (this.#status === 'paid' || this.#status === 'failed') return;

    this.#status = 'failed';
    this.#failureReason = reason;
    this.record(
      DonationPaymentFailedEvent.set({
        donationPaymentId: this._id.value,
        donationId: this.#donationId,
        reason,
      }),
    );
  }

  get donationId(): string {
    return this.#donationId;
  }

  get amount(): number {
    return this.#amount;
  }

  get status(): DonationPaymentStatus {
    return this.#status;
  }

  get providerPaymentId(): string | null {
    return this.#providerPaymentId;
  }

  get payUrl(): string | null {
    return this.#payUrl;
  }

  get fee(): number {
    return this.#fee;
  }

  toSnapshot(): DonationPaymentSnapshot {
    return {
      id: this._id.value,
      donationId: this.#donationId,
      amount: this.#amount,
      status: this.#status,
      providerPaymentId: this.#providerPaymentId,
      payUrl: this.#payUrl,
      fee: this.#fee,
      failureReason: this.#failureReason,
      version: this.version,
    };
  }
}
