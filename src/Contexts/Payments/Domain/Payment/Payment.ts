import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  PaymentDueEvent,
  PaymentFailedEvent,
  PaymentFacts,
  PaymentStartedEvent,
  PaymentSucceededEvent,
} from '@Contexts/Payments/Domain/Payment/Events/PaymentEvents';
import { PaymentNotDue } from '@Contexts/Payments/Domain/Payment/PaymentExceptions';

/** Where a payment stands: due until paid; under way with the provider; paid. Only the provider's word makes it paid. */
export const PaymentStatus = {
  DUE: 'due',
  PENDING: 'pending',
  PAID: 'paid',
} as const;
export type PaymentStatus = (typeof PaymentStatus)[keyof typeof PaymentStatus];

/** A payment as it is stored: plain values. `fee` is 0 until the provider says the payment succeeded. */
export interface PaymentSnapshot {
  id: string;
  bookingId: string;
  travellerId: string;
  amount: number;
  status: PaymentStatus;
  providerPaymentId: string | null;
  payUrl: string | null;
  fee: number;
  version: number;
}

/** A payment the provider is asked to take, as the traveller goes to it: the provider's id for it, and its url. */
export interface UnderWay {
  paymentId: string;
  payUrl: string;
}

/**
 * What one booking owes, through the provider. It is due for the booking's total from the moment the booking is confirmed,
 * until the provider says it is paid. Paying starts a payment with the provider; while that one is under way, asking again
 * gives the same one, and never a second. A payment the provider says failed is due again, so the traveller may pay with a
 * new one. Only the provider's word makes it paid, and the fee is the provider's, as it gave it (docs/adr/0029-paying-a-booking.md).
 */
export class Payment extends AggregateRoot {
  readonly #bookingId: string;
  readonly #travellerId: string;
  readonly #amount: number;
  #status: PaymentStatus;
  #providerPaymentId: string | null;
  #payUrl: string | null;
  #fee: number;

  private constructor(fields: {
    id: Id;
    version: number;
    bookingId: string;
    travellerId: string;
    amount: number;
    status: PaymentStatus;
    providerPaymentId: string | null;
    payUrl: string | null;
    fee: number;
  }) {
    super(fields.id, fields.version);
    this.#bookingId = fields.bookingId;
    this.#travellerId = fields.travellerId;
    this.#amount = fields.amount;
    this.#status = fields.status;
    this.#providerPaymentId = fields.providerPaymentId;
    this.#payUrl = fields.payUrl;
    this.#fee = fields.fee;
  }

  /** The payment a confirmed booking owes: due for its total, and the moment is recorded. */
  static due({ bookingId, travellerId, amount }: { bookingId: string; travellerId: string; amount: number }): Payment {
    const payment = new Payment({
      id: Id.generate(),
      version: 0,
      bookingId,
      travellerId,
      amount,
      status: PaymentStatus.DUE,
      providerPaymentId: null,
      payUrl: null,
      fee: 0,
    });
    payment.record(PaymentDueEvent.set(payment.facts()));
    return payment;
  }

  /** Rebuilds a payment from storage. Records nothing. */
  static fromSnapshot(snapshot: PaymentSnapshot): Payment {
    return new Payment({
      id: new Id(snapshot.id),
      version: snapshot.version,
      bookingId: snapshot.bookingId,
      travellerId: snapshot.travellerId,
      amount: snapshot.amount,
      status: snapshot.status,
      providerPaymentId: snapshot.providerPaymentId,
      payUrl: snapshot.payUrl,
      fee: snapshot.fee,
    });
  }

  toSnapshot(): PaymentSnapshot {
    return {
      id: this.id.value,
      bookingId: this.#bookingId,
      travellerId: this.#travellerId,
      amount: this.#amount,
      status: this.#status,
      providerPaymentId: this.#providerPaymentId,
      payUrl: this.#payUrl,
      fee: this.#fee,
      version: this.version,
    };
  }

  /** Whether this payment is the traveller's to make: only the booking's traveller pays. */
  isTravellerOf(accountId: string): boolean {
    return this.#travellerId === accountId;
  }

  /** Whether the provider already said this payment is paid. */
  isPaid(): boolean {
    return this.#status === PaymentStatus.PAID;
  }

  /** The payment under way, when one is: the provider's payment and its url, which asking again gives back. */
  underWay(): UnderWay | undefined {
    if (this.#status !== PaymentStatus.PENDING || this.#providerPaymentId === null || this.#payUrl === null) {
      return undefined;
    }
    return { paymentId: this.#providerPaymentId, payUrl: this.#payUrl };
  }

  /** The provider took the payment's start: it is under way, with the url the provider gave for it, and that is recorded. */
  start({ providerPaymentId, payUrl }: { providerPaymentId: string; payUrl: string }): IResult {
    if (this.#status !== PaymentStatus.DUE) {
      return Result.fail(new PaymentNotDue({ bookingId: this.#bookingId }));
    }

    this.#status = PaymentStatus.PENDING;
    this.#providerPaymentId = providerPaymentId;
    this.#payUrl = payUrl;
    this.record(PaymentStartedEvent.set({ ...this.facts(), providerPaymentId }));
    return Result.ok();
  }

  /**
   * The provider says a payment succeeded, with the fee it charged in cents. It makes this payment paid only when it is the
   * one under way; any other word about a payment is one this payment has moved past, and is ignored.
   */
  providerSucceeded({ providerPaymentId, fee }: { providerPaymentId: string; fee: number }): IResult {
    if (!this.isUnder(providerPaymentId)) return Result.ok();

    this.#status = PaymentStatus.PAID;
    this.#fee = fee;
    this.record(PaymentSucceededEvent.set({ ...this.facts(), providerPaymentId, fee }));
    return Result.ok();
  }

  /**
   * The provider says a payment failed: it is due again, with no provider payment and no url, so that the traveller may pay
   * with a new one. A word about a payment that is not the one under way is ignored, as in `providerSucceeded`.
   */
  providerFailed({ providerPaymentId, reason }: { providerPaymentId: string; reason: string }): IResult {
    if (!this.isUnder(providerPaymentId)) return Result.ok();

    this.#status = PaymentStatus.DUE;
    this.#providerPaymentId = null;
    this.#payUrl = null;
    this.record(PaymentFailedEvent.set({ ...this.facts(), providerPaymentId, reason }));
    return Result.ok();
  }

  get id(): Id {
    return this._id;
  }

  get bookingId(): string {
    return this.#bookingId;
  }

  get amount(): number {
    return this.#amount;
  }

  private isUnder(providerPaymentId: string): boolean {
    return this.#status === PaymentStatus.PENDING && this.#providerPaymentId === providerPaymentId;
  }

  private facts(): PaymentFacts {
    return {
      paymentId: this.id.value,
      bookingId: this.#bookingId,
      travellerId: this.#travellerId,
      amount: this.#amount,
    };
  }
}
