import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  PaymentDueEvent,
  PaymentFailedEvent,
  PaymentRequiresActionEvent,
  PaymentStartedEvent,
  PaymentSucceededEvent,
  RefundFailedEvent,
  RefundOwedEvent,
  RefundRequestedEvent,
  RefundSucceededEvent,
} from '@Contexts/Payments/Domain/Payment/Events/PaymentEvents';
import {
  InvalidPayment,
  InvalidProviderPayment,
  InvalidProviderRefund,
  PaymentAlreadyStarted,
  PaymentBookingCancelled,
  PaymentBookingLapsed,
  RefundNotOwed,
} from '@Contexts/Payments/Domain/Payment/PaymentExceptions';
import { isPaymentStatus, PaymentStatus } from '@Contexts/Payments/Domain/Payment/PaymentStatus';

/**
 * A refund of a payment (ADR 34, ADR 35): `none` while none is owed; `owed` once the payment is paid and its booking lapsed or was
 * cancelled with something refundable, or the provider refused or failed the refund asked for; `requested` while the provider's refund
 * is pending; `refunded` once the provider says so.
 */
export type RefundStatus = 'none' | 'owed' | 'requested' | 'refunded';

/** What the database holds of a payment, as it was last written. */
export interface PaymentSnapshot {
  id: string;
  bookingId: string;
  payerId: string;
  amount: number;
  status: PaymentStatus;
  /** The provider's id of the payment under way or last made; null before the first. */
  providerPaymentId: string | null;
  payUrl: string | null;
  /** The provider's action url, given while the payment waits for the traveller's action (ADR 33); null otherwise. */
  actionUrl: string | null;
  /** How many payments the provider opened for this booking: the key of the next one is the next number (ADR 32). */
  attempts: number;
  /** What the provider charged for the paid payment, in cents, as it gave it; 0 until it is paid. */
  fee: number;
  /** Whether the booking lapsed before this payment was paid: a lapsed booking takes no payment, and one that comes in is refunded (ADR 34). */
  bookingLapsed: boolean;
  /** What the booking's cancellation says is refundable, in cents; null while the booking was not cancelled (ADR 35). */
  cancelledRefundable: number | null;
  refundStatus: RefundStatus;
  /** The amount of the refund owed, requested or refunded, in cents; 0 while none is owed (ADR 35). */
  refundAmount: number;
  /** What the provider refunded so far, in cents (ADR 35). */
  refunded: number;
  /** The provider's id of the refund asked for, or null before one was asked (ADR 34). */
  refundId: string | null;
  /** How many times the provider was asked for the refund: the key of the next ask is the next number, so a refused ask is asked again (ADR 34). */
  refundAttempts: number;
  version: number;
}

/**
 * What a traveller owes for a booking's total (ADR 32), one per booking. It is due until the provider's payment is under way, is
 * paid once the provider says so, and is due again when the provider says the payment failed. While the provider holds it for the
 * traveller's action it waits at the action url, and stays so until the provider says it succeeded or failed (ADR 33). Paying again
 * while a payment is under way is the same payment: the aggregate answers with it. Only the provider's word moves it, and a word about
 * a payment it did not give is no change.
 */
const REFUND_STATUSES: readonly RefundStatus[] = ['none', 'owed', 'requested', 'refunded'];

export class Payment extends AggregateRoot {
  readonly bookingId: string;
  readonly payerId: string;
  readonly amount: number;
  #status: PaymentStatus;
  #providerPaymentId: string | null;
  #payUrl: string | null;
  #actionUrl: string | null;
  #attempts: number;
  #fee: number;
  #bookingLapsed: boolean;
  #cancelledRefundable: number | null;
  #refundStatus: RefundStatus;
  #refundAmount: number;
  #refunded: number;
  #refundId: string | null;
  #refundAttempts: number;

  private constructor(id: Id, version: number, state: Omit<PaymentSnapshot, 'id' | 'version'>) {
    super(id, version);
    this.bookingId = state.bookingId;
    this.payerId = state.payerId;
    this.amount = state.amount;
    this.#status = state.status;
    this.#providerPaymentId = state.providerPaymentId;
    this.#payUrl = state.payUrl;
    this.#actionUrl = state.actionUrl;
    this.#attempts = state.attempts;
    this.#fee = state.fee;
    this.#bookingLapsed = state.bookingLapsed;
    this.#cancelledRefundable = state.cancelledRefundable;
    this.#refundStatus = state.refundStatus;
    this.#refundAmount = state.refundAmount;
    this.#refunded = state.refunded;
    this.#refundId = state.refundId;
    this.#refundAttempts = state.refundAttempts;
  }

  /** The payment a booking's total owes its traveller. Refuses a total that is not a whole, not negative, amount of cents. */
  static due({ bookingId, payerId, amount }: { bookingId: string; payerId: string; amount: number }): IResult<Payment> {
    const valid = bookingId.trim() !== '' && payerId.trim() !== '' && Number.isInteger(amount) && amount >= 0;
    if (!valid) return Result.fail(new InvalidPayment());

    const payment = new Payment(Id.generate(), 0, {
      bookingId,
      payerId,
      amount,
      status: PaymentStatus.DUE,
      providerPaymentId: null,
      payUrl: null,
      actionUrl: null,
      attempts: 0,
      fee: 0,
      bookingLapsed: false,
      cancelledRefundable: null,
      refundStatus: 'none',
      refundAmount: 0,
      refunded: 0,
      refundId: null,
      refundAttempts: 0,
    });
    payment.record(PaymentDueEvent.set({ bookingId, payerId, amount }));
    return Result.ok(payment);
  }

  /** Rebuilds the payment from storage: records nothing, and throws on corrupted data. */
  static fromSnapshot(snapshot: PaymentSnapshot): Payment {
    if (!isPaymentStatus(snapshot.status)) throw new Error(`Corrupted payment ${snapshot.id}`);
    if (!REFUND_STATUSES.includes(snapshot.refundStatus)) throw new Error(`Corrupted payment ${snapshot.id}`);
    return new Payment(new Id(snapshot.id), snapshot.version, {
      bookingId: snapshot.bookingId,
      payerId: snapshot.payerId,
      amount: snapshot.amount,
      status: snapshot.status,
      providerPaymentId: snapshot.providerPaymentId,
      payUrl: snapshot.payUrl,
      actionUrl: snapshot.actionUrl,
      attempts: snapshot.attempts,
      fee: snapshot.fee,
      bookingLapsed: snapshot.bookingLapsed,
      cancelledRefundable: snapshot.cancelledRefundable,
      refundStatus: snapshot.refundStatus,
      refundAmount: snapshot.refundAmount,
      refunded: snapshot.refunded,
      refundId: snapshot.refundId,
      refundAttempts: snapshot.refundAttempts,
    });
  }

  get status(): PaymentStatus {
    return this.#status;
  }

  get fee(): number {
    return this.#fee;
  }

  /** Whether the booking lapsed while this payment was not paid: a lapsed booking takes no payment (ADR 34). */
  get lapsed(): boolean {
    return this.#bookingLapsed;
  }

  /** The provider's id of the payment under way or last made, or null before the first one (ADR 32). */
  get providerPaymentId(): string | null {
    return this.#providerPaymentId;
  }

  /** Whether the booking was cancelled: a cancelled booking takes no payment, and what it refunds is what its cancellation says (ADR 35). */
  get cancelled(): boolean {
    return this.#cancelledRefundable !== null;
  }

  get refundStatus(): RefundStatus {
    return this.#refundStatus;
  }

  /** The amount of the refund owed, requested or refunded, in cents; 0 while none is owed (ADR 35). */
  get refundAmount(): number {
    return this.#refundAmount;
  }

  /** What the provider refunded so far, in cents (ADR 35). */
  get refunded(): number {
    return this.#refunded;
  }

  /** Whether a refund is owed and not yet accepted by the provider (ADR 34, ADR 35). */
  get refundOwed(): boolean {
    return this.#refundStatus === 'owed';
  }

  /** The provider's id of the refund asked for, or null before one was asked (ADR 34). */
  get refundId(): string | null {
    return this.#refundId;
  }

  /**
   * The payment under way, if one is: the one a traveller who asks again is given, and no second one is opened (ADR 32). A payment
   * waiting for the traveller's action also answers its action url (ADR 33).
   */
  underWay(): { paymentId: string; payUrl: string; actionUrl?: string } | null {
    const under = this.#status === PaymentStatus.PENDING || this.#status === PaymentStatus.REQUIRES_ACTION;
    if (!under || this.#providerPaymentId === null || this.#payUrl === null) return null;
    const answer = { paymentId: this.#providerPaymentId, payUrl: this.#payUrl };
    if (this.#status === PaymentStatus.REQUIRES_ACTION && this.#actionUrl !== null) {
      return { ...answer, actionUrl: this.#actionUrl };
    }
    return answer;
  }

  /** The number the next payment the provider opens for this booking is asked under (its idempotency key). */
  nextAttempt(): number {
    return this.#attempts + 1;
  }

  /**
   * The provider opened the payment the traveller asked for: it is under way, for the total, at its payment url. The provider's word
   * is validated here, and a payment already under way or paid is not opened again.
   */
  start({
    providerPaymentId,
    payUrl,
    providerStatus,
    amount,
  }: {
    providerPaymentId: string;
    payUrl: string;
    providerStatus: string;
    amount: number;
  }): IResult<unknown> {
    // A lapsed or cancelled booking takes no payment: the provider is not asked for one (ADR 34, ADR 35).
    if (this.#bookingLapsed) return Result.fail(new PaymentBookingLapsed());
    if (this.cancelled) return Result.fail(new PaymentBookingCancelled());
    if (this.#status !== PaymentStatus.DUE) return Result.fail(new PaymentAlreadyStarted());
    const valid =
      providerPaymentId.trim() !== '' &&
      payUrl.trim() !== '' &&
      providerStatus === 'requires_payment' &&
      amount === this.amount;
    if (!valid) return Result.fail(new InvalidProviderPayment());

    this.#status = PaymentStatus.PENDING;
    this.#providerPaymentId = providerPaymentId;
    this.#payUrl = payUrl;
    this.#attempts += 1;
    this.record(
      PaymentStartedEvent.set({ bookingId: this.bookingId, paymentId: providerPaymentId, amount: this.amount }),
    );
    return Result.ok();
  }

  /**
   * The provider holds the payment under way for the traveller's action, at `actionUrl` (ADR 33). It is the payment under way that
   * waits, and a word about any other payment is no change. Once waiting, the same word again is no change either.
   */
  requiresAction({ providerPaymentId, actionUrl }: { providerPaymentId: string; actionUrl: string }): IResult<unknown> {
    if (this.#status === PaymentStatus.REQUIRES_ACTION && providerPaymentId === this.#providerPaymentId)
      return Result.ok();
    if (this.#status !== PaymentStatus.PENDING || providerPaymentId !== this.#providerPaymentId) return Result.ok();
    if (actionUrl.trim() === '') return Result.fail(new InvalidProviderPayment());

    this.#status = PaymentStatus.REQUIRES_ACTION;
    this.#actionUrl = actionUrl;
    this.record(PaymentRequiresActionEvent.set({ bookingId: this.bookingId, paymentId: providerPaymentId, actionUrl }));
    return Result.ok();
  }

  /**
   * The provider says the payment succeeded, with the fee it charged. Once paid, a payment stays paid; a word about a payment that is
   * not the one OpenStay gave is no change, and is answered as handled.
   */
  providerSucceeded({ providerPaymentId, fee }: { providerPaymentId: string; fee: number }): IResult<unknown> {
    if (this.#status === PaymentStatus.PAID) return Result.ok();
    if (providerPaymentId !== this.#providerPaymentId) return Result.ok();
    if (!Number.isInteger(fee) || fee < 0) return Result.fail(new InvalidProviderPayment());

    this.#status = PaymentStatus.PAID;
    this.#fee = fee;
    this.record(
      PaymentSucceededEvent.set({
        bookingId: this.bookingId,
        paymentId: providerPaymentId,
        amount: this.amount,
        fee,
      }),
    );
    // A payment that comes in for a booking that lapsed or was cancelled is refunded (ADR 34, ADR 35).
    if (this.oweRefund()) this.record(RefundOwedEvent.set(this.owedFact()));
    return Result.ok();
  }

  /**
   * The booking lapsed, with nobody paying it by its deadline (ADR 34): the traveller may no longer pay it, and a payment that
   * succeeds for it is refunded in full. A payment already paid is refunded now. Once lapsed, it stays so: the same word again is no
   * change.
   */
  bookingLapsed(): IResult<unknown> {
    if (this.#bookingLapsed) return Result.ok();
    this.#bookingLapsed = true;
    // A payment already paid is refunded now: the refund is owed, and the owing is recorded (ADR 34).
    if (this.#status === PaymentStatus.PAID && this.oweRefund()) this.record(RefundOwedEvent.set(this.owedFact()));
    return Result.ok();
  }

  /**
   * The booking was cancelled, and its cancellation says `refundable` is owed back, in cents (ADR 35). A payment already paid is refunded
   * that much now; one that is paid later is refunded then. The first cancellation is kept: the same word again is no change.
   */
  bookingCancelled({ refundable }: { refundable: number }): IResult<unknown> {
    if (this.#cancelledRefundable !== null) return Result.ok();
    if (!Number.isInteger(refundable) || refundable < 0) return Result.fail(new InvalidPayment());
    this.#cancelledRefundable = refundable;
    if (this.#status === PaymentStatus.PAID && this.oweRefund()) this.record(RefundOwedEvent.set(this.owedFact()));
    return Result.ok();
  }

  /** The number the next ask of the provider for the refund is made under (its idempotency key), counting every ask (ADR 34). */
  nextRefundAttempt(): number {
    return this.#refundAttempts + 1;
  }

  /**
   * The provider refused the refund asked for: nothing else changes, the refund is still owed, and the ask is counted so that the
   * next one is made under a new key (ADR 34).
   */
  refundRefused(): IResult<unknown> {
    if (this.#refundStatus !== 'owed') return Result.fail(new RefundNotOwed());
    this.#refundAttempts += 1;
    return Result.ok();
  }

  /**
   * The provider accepted the refund asked for, for the amount owed, and holds it pending (ADR 34, ADR 35). It is the owed refund that is
   * requested; the provider's id of it is kept, so its later word is recognised.
   */
  refundRequested({
    refundId,
    providerStatus,
    amount,
  }: {
    refundId: string;
    providerStatus: string;
    amount: number;
  }): IResult<unknown> {
    if (this.#refundStatus !== 'owed') return Result.fail(new RefundNotOwed());
    const valid = refundId.trim() !== '' && providerStatus === 'pending' && amount === this.#refundAmount;
    if (!valid) return Result.fail(new InvalidProviderRefund());

    this.#refundStatus = 'requested';
    this.#refundId = refundId;
    this.#refundAttempts += 1;
    this.record(
      RefundRequestedEvent.set({
        bookingId: this.bookingId,
        paymentId: this.#providerPaymentId ?? '',
        refundId,
        amount: this.#refundAmount,
      }),
    );
    return Result.ok();
  }

  /**
   * The provider says the refund succeeded: the money went back, and the payment is refunded by its amount (ADR 34, ADR 35). A word about
   * another refund is no change.
   */
  refundSucceeded({ refundId }: { refundId: string }): IResult<unknown> {
    if (this.#refundStatus !== 'requested' || refundId !== this.#refundId) return Result.ok();
    this.#refundStatus = 'refunded';
    this.#refunded += this.#refundAmount;
    this.record(RefundSucceededEvent.set({ bookingId: this.bookingId, refundId, amount: this.#refundAmount }));
    return Result.ok();
  }

  /** The provider says the refund failed: it is owed again, and asked for again (ADR 34). A word about another refund is no change. */
  refundFailed({ refundId }: { refundId: string }): IResult<unknown> {
    if (this.#refundStatus !== 'requested' || refundId !== this.#refundId) return Result.ok();
    this.#refundStatus = 'owed';
    this.#refundId = null;
    this.record(RefundFailedEvent.set({ bookingId: this.bookingId, refundId }));
    return Result.ok();
  }

  /**
   * What is refundable now, in cents, and never more than what was paid less what was refunded (ADR 35): what the cancellation says for a
   * cancelled booking, the whole payment for a lapsed one, and nothing otherwise.
   */
  private refundableNow(): number {
    const left = this.amount - this.#refunded;
    if (this.#cancelledRefundable !== null) return Math.min(this.#cancelledRefundable, left);
    if (this.#bookingLapsed) return left;
    return 0;
  }

  /**
   * Owes the refund now, once: a paid payment whose booking lapsed or was cancelled with something refundable owes it. Answers whether it
   * was newly owed, so the behaviour that owes it records the owing; nothing refundable is no refund (ADR 34, ADR 35).
   */
  private oweRefund(): boolean {
    if (this.#refundStatus !== 'none') return false;
    const amount = this.refundableNow();
    if (amount <= 0) return false;
    this.#refundStatus = 'owed';
    this.#refundAmount = amount;
    return true;
  }

  /** The fact of the refund owed, as the behaviour that owes it records it (ADR 34). */
  private owedFact(): { bookingId: string; paymentId: string; amount: number } {
    return { bookingId: this.bookingId, paymentId: this.#providerPaymentId ?? '', amount: this.#refundAmount };
  }

  /**
   * The provider says the payment under way failed, whether it waits for the traveller's action or not: the payment is due again, and
   * the traveller may pay with a new one.
   */
  providerFailed({
    providerPaymentId,
    reason,
  }: {
    providerPaymentId: string;
    reason: string | null;
  }): IResult<unknown> {
    const under = this.#status === PaymentStatus.PENDING || this.#status === PaymentStatus.REQUIRES_ACTION;
    if (!under || providerPaymentId !== this.#providerPaymentId) return Result.ok();

    this.#status = PaymentStatus.DUE;
    this.#actionUrl = null;
    this.record(PaymentFailedEvent.set({ bookingId: this.bookingId, paymentId: providerPaymentId, reason }));
    return Result.ok();
  }

  toSnapshot(): PaymentSnapshot {
    return {
      id: this._id.value,
      bookingId: this.bookingId,
      payerId: this.payerId,
      amount: this.amount,
      status: this.#status,
      providerPaymentId: this.#providerPaymentId,
      payUrl: this.#payUrl,
      actionUrl: this.#actionUrl,
      attempts: this.#attempts,
      fee: this.#fee,
      bookingLapsed: this.#bookingLapsed,
      cancelledRefundable: this.#cancelledRefundable,
      refundStatus: this.#refundStatus,
      refundAmount: this.#refundAmount,
      refunded: this.#refunded,
      refundId: this.#refundId,
      refundAttempts: this.#refundAttempts,
      version: this.version,
    };
  }
}
