import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  PaymentDueEvent,
  PaymentFailedEvent,
  PaymentFacts,
  PaymentRequiresActionEvent,
  RefundFailedEvent,
  RefundOwedEvent,
  RefundRequestedEvent,
  RefundSucceededEvent,
  PaymentStartedEvent,
  PaymentSucceededEvent,
} from '@Contexts/Payments/Domain/Payment/Events/PaymentEvents';
import { PaymentNotDue } from '@Contexts/Payments/Domain/Payment/PaymentExceptions';

/**
 * Where a payment stands: due until paid; under way with the provider; waiting for the traveller's action at the provider
 * (strong authentication); paid; or lapsed, because its booking lapsed before it was paid. Only the provider's word makes it paid.
 */
export const PaymentStatus = {
  DUE: 'due',
  PENDING: 'pending',
  REQUIRES_ACTION: 'requires_action',
  PAID: 'paid',
  LAPSED: 'lapsed',
} as const;
export type PaymentStatus = (typeof PaymentStatus)[keyof typeof PaymentStatus];

/**
 * Where the refund of a payment stands: owed until the provider is asked; pending once the provider took the request and works
 * on it; refunded only when the provider says it succeeded. A refund the provider says failed is owed again.
 */
export const RefundState = { OWED: 'owed', PENDING: 'pending', REFUNDED: 'refunded' } as const;
export type RefundState = (typeof RefundState)[keyof typeof RefundState];

/** What the provider is asked to give back of one payment, for its booking; `attempt` counts the refunds the provider failed before. */
export interface RefundOwed {
  providerPaymentId: string;
  amount: number;
  bookingId: string;
  attempt: number;
}

/** A payment as it is stored: plain values. `fee` is 0 until the provider says the payment succeeded. */
export interface PaymentSnapshot {
  id: string;
  bookingId: string;
  travellerId: string;
  amount: number;
  status: PaymentStatus;
  providerPaymentId: string | null;
  payUrl: string | null;
  actionUrl: string | null;
  fee: number;
  /** Where the refund of this payment stands; null while none is owed. */
  refund: RefundState | null;
  /** What the refund in hand is for, in cents: 0 while none is owed. */
  refundAmount: number;
  /** What the provider refunded so far, in cents, never more than `amount`. */
  refunded: number;
  /** The provider's id of the refund pending with it; null while none is. */
  providerRefundId: string | null;
  /** How many refunds of this payment the provider failed: each new ask is a new one. */
  refundAttempts: number;
  version: number;
}

/**
 * A payment the provider is asked to take, as the traveller goes to it: the provider's id for it, and its url. While the
 * provider waits for the traveller's action, `actionUrl` is the url where that action is taken; otherwise it is null.
 */
export interface UnderWay {
  paymentId: string;
  payUrl: string;
  actionUrl: string | null;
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
  #actionUrl: string | null;
  #fee: number;
  #refund: RefundState | null;
  #refundAmount: number;
  #refunded: number;
  #providerRefundId: string | null;
  #refundAttempts: number;

  private constructor(fields: {
    id: Id;
    version: number;
    bookingId: string;
    travellerId: string;
    amount: number;
    status: PaymentStatus;
    providerPaymentId: string | null;
    payUrl: string | null;
    actionUrl: string | null;
    fee: number;
    refund: RefundState | null;
    refundAmount: number;
    refunded: number;
    providerRefundId: string | null;
    refundAttempts: number;
  }) {
    super(fields.id, fields.version);
    this.#bookingId = fields.bookingId;
    this.#travellerId = fields.travellerId;
    this.#amount = fields.amount;
    this.#status = fields.status;
    this.#providerPaymentId = fields.providerPaymentId;
    this.#payUrl = fields.payUrl;
    this.#actionUrl = fields.actionUrl;
    this.#fee = fields.fee;
    this.#refund = fields.refund;
    this.#refundAmount = fields.refundAmount;
    this.#refunded = fields.refunded;
    this.#providerRefundId = fields.providerRefundId;
    this.#refundAttempts = fields.refundAttempts;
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
      actionUrl: null,
      fee: 0,
      refund: null,
      refundAmount: 0,
      refunded: 0,
      providerRefundId: null,
      refundAttempts: 0,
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
      actionUrl: snapshot.actionUrl,
      fee: snapshot.fee,
      refund: snapshot.refund,
      refundAmount: snapshot.refundAmount,
      refunded: snapshot.refunded,
      providerRefundId: snapshot.providerRefundId,
      refundAttempts: snapshot.refundAttempts,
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
      actionUrl: this.#actionUrl,
      fee: this.#fee,
      refund: this.#refund,
      refundAmount: this.#refundAmount,
      refunded: this.#refunded,
      providerRefundId: this.#providerRefundId,
      refundAttempts: this.#refundAttempts,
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

  /**
   * The payment under way, when one is: the provider's payment and its url, which asking again gives back, with the url of
   * the traveller's action while the provider waits for it.
   */
  underWay(): UnderWay | undefined {
    if (!this.isOpenWithProvider() || this.#providerPaymentId === null || this.#payUrl === null) {
      return undefined;
    }
    return { paymentId: this.#providerPaymentId, payUrl: this.#payUrl, actionUrl: this.#actionUrl };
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
   * The provider says the traveller must act before it takes the payment (strong authentication), and gives the url where
   * they act. Only a payment still under way, not yet waiting for an action, moves to this state; the provider may send it
   * again, and a word about any other payment is ignored, as in `providerSucceeded`.
   */
  requiresAction({ providerPaymentId, actionUrl }: { providerPaymentId: string; actionUrl: string }): IResult {
    if (this.#status !== PaymentStatus.PENDING || this.#providerPaymentId !== providerPaymentId) return Result.ok();

    this.#status = PaymentStatus.REQUIRES_ACTION;
    this.#actionUrl = actionUrl;
    this.record(PaymentRequiresActionEvent.set({ ...this.facts(), providerPaymentId, actionUrl }));
    return Result.ok();
  }

  /**
   * The provider says a payment succeeded, with the fee it charged in cents. It makes this payment paid only when it is the
   * one under way, waiting for the traveller's action or not; any other word about a payment is one this payment has moved
   * past, and is ignored. On a payment that lapsed it makes nothing paid: the whole of it is owed back (`RefundOwed`).
   */
  providerSucceeded({ providerPaymentId, fee }: { providerPaymentId: string; fee: number }): IResult {
    if (this.#status === PaymentStatus.LAPSED && this.#providerPaymentId === providerPaymentId) {
      // Too late: the booking lapsed. The payment is not paid, it is taken, and all of it is owed back.
      this.#fee = fee;
      if (this.takeRefund(this.#amount)) {
        this.record(RefundOwedEvent.set({ ...this.facts(), providerPaymentId, refundAmount: this.#amount }));
      }
      return Result.ok();
    }
    if (!this.isUnder(providerPaymentId)) return Result.ok();

    this.#status = PaymentStatus.PAID;
    this.#actionUrl = null;
    this.#fee = fee;
    this.record(PaymentSucceededEvent.set({ ...this.facts(), providerPaymentId, fee }));
    return Result.ok();
  }

  /**
   * The provider says a payment failed: it is due again, with no provider payment, no url and no action, so that the
   * traveller may pay with a new one. A word about a payment that is not the one under way is ignored, as in `providerSucceeded`.
   */
  providerFailed({ providerPaymentId, reason }: { providerPaymentId: string; reason: string }): IResult {
    if (!this.isUnder(providerPaymentId)) return Result.ok();

    this.#status = PaymentStatus.DUE;
    this.#providerPaymentId = null;
    this.#payUrl = null;
    this.#actionUrl = null;
    this.record(PaymentFailedEvent.set({ ...this.facts(), providerPaymentId, reason }));
    return Result.ok();
  }

  /** Whether the booking this payment is for lapsed: it is not to be paid any more. */
  isLapsed(): boolean {
    return this.#status === PaymentStatus.LAPSED;
  }

  /**
   * The booking lapsed unpaid. A payment not paid lapses with it: the provider may still take the one under way, and what it
   * takes is then owed back. A payment already paid, whose word reached Payments before the lapse did, is owed back at once.
   * A payment that lapsed already is left as it is.
   */
  lapse(): IResult {
    if (this.#status === PaymentStatus.LAPSED) return Result.ok();
    if (this.#status === PaymentStatus.PAID) {
      if (this.#providerPaymentId !== null && this.takeRefund(this.#amount)) {
        this.record(
          RefundOwedEvent.set({
            ...this.facts(),
            providerPaymentId: this.#providerPaymentId,
            refundAmount: this.#amount,
          }),
        );
      }
      return Result.ok();
    }

    this.#status = PaymentStatus.LAPSED;
    this.#payUrl = null;
    this.#actionUrl = null;
    return Result.ok();
  }

  /**
   * The booking was cancelled, and `refundable` is what its cancellation owes back, in cents. A payment that was paid owes the
   * traveller that, or what is left of what was paid when less (`RefundOwed`); an amount of zero owes nothing. A payment not
   * paid is not to be paid any more: it lapses, so that what the provider takes of it afterwards is owed back whole, and nothing
   * is owed meanwhile. A payment already owing, or refunded, is left as it is.
   */
  cancel({ refundable }: { refundable: number }): IResult {
    if (this.#status === PaymentStatus.PAID) {
      const owed = Math.min(refundable, this.#amount - this.#refunded);
      if (this.#providerPaymentId !== null && this.takeRefund(owed)) {
        this.record(
          RefundOwedEvent.set({ ...this.facts(), providerPaymentId: this.#providerPaymentId, refundAmount: owed }),
        );
      }
      return Result.ok();
    }
    return this.lapse();
  }

  /** What the provider is asked to give back, while a refund is owed. */
  refundOwed(): RefundOwed | undefined {
    if (this.#refund !== RefundState.OWED || this.#providerPaymentId === null) return undefined;
    return {
      providerPaymentId: this.#providerPaymentId,
      amount: this.#refundAmount,
      bookingId: this.#bookingId,
      attempt: this.#refundAttempts,
    };
  }

  /** The provider took the request for the refund and gave it an id: it is pending, and `RefundRequested` is recorded. */
  refundRequested({ providerRefundId }: { providerRefundId: string }): IResult {
    if (this.#refund !== RefundState.OWED || this.#providerPaymentId === null) return Result.ok();

    this.#refund = RefundState.PENDING;
    this.#providerRefundId = providerRefundId;
    this.record(
      RefundRequestedEvent.set({
        ...this.facts(),
        providerPaymentId: this.#providerPaymentId,
        refundAmount: this.#refundAmount,
      }),
    );
    return Result.ok();
  }

  /**
   * The provider says a refund succeeded: only now is the payment refunded, by what was asked. It must be the refund in hand
   * (the one pending, or one the provider ran before this payment heard its id), for the amount asked; any other word is
   * ignored, so that what is refunded never exceeds what was paid.
   */
  refundSucceeded({
    providerPaymentId,
    providerRefundId,
    amount,
  }: {
    providerPaymentId: string;
    providerRefundId: string;
    amount: number;
  }): IResult {
    if (!this.isRefundInHand(providerPaymentId, providerRefundId) || amount !== this.#refundAmount) return Result.ok();
    if (this.#refunded + amount > this.#amount) return Result.ok();

    this.#refund = RefundState.REFUNDED;
    this.#providerRefundId = providerRefundId;
    this.#refunded += amount;
    this.record(RefundSucceededEvent.set({ ...this.facts(), providerPaymentId, refundAmount: amount }));
    return Result.ok();
  }

  /** The provider says a refund failed: it is owed again, to be asked as a new one, until the provider says it succeeded. */
  refundFailed({
    providerPaymentId,
    providerRefundId,
  }: {
    providerPaymentId: string;
    providerRefundId: string;
  }): IResult {
    if (this.#refund !== RefundState.PENDING || !this.isRefundInHand(providerPaymentId, providerRefundId)) {
      return Result.ok();
    }

    this.#refund = RefundState.OWED;
    this.#providerRefundId = null;
    this.#refundAttempts += 1;
    this.record(RefundFailedEvent.set({ ...this.facts(), providerPaymentId, refundAmount: this.#refundAmount }));
    return Result.ok();
  }

  /** Whether `amount` can be owed back now, and if so owes it: nothing when it is nothing, or a refund is in hand already. */
  private takeRefund(amount: number): boolean {
    if (this.#refund !== null || amount <= 0) return false;

    this.#refund = RefundState.OWED;
    this.#refundAmount = amount;
    return true;
  }

  private isRefundInHand(providerPaymentId: string, providerRefundId: string): boolean {
    if (this.#providerPaymentId !== providerPaymentId) return false;
    if (this.#refund === RefundState.PENDING) return this.#providerRefundId === providerRefundId;
    return this.#refund === RefundState.OWED;
  }

  get refunded(): number {
    return this.#refunded;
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

  /** Whether the provider holds this payment open: under way, or waiting for the traveller's action at the provider. */
  private isOpenWithProvider(): boolean {
    return this.#status === PaymentStatus.PENDING || this.#status === PaymentStatus.REQUIRES_ACTION;
  }

  private isUnder(providerPaymentId: string): boolean {
    return this.isOpenWithProvider() && this.#providerPaymentId === providerPaymentId;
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
