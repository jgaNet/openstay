import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  PaymentDueEvent,
  PaymentFailedEvent,
  PaymentRequiresActionEvent,
  PaymentStartedEvent,
  PaymentSucceededEvent,
} from '@Contexts/Payments/Domain/Payment/Events/PaymentEvents';
import {
  InvalidPayment,
  InvalidProviderPayment,
  PaymentAlreadyStarted,
} from '@Contexts/Payments/Domain/Payment/PaymentExceptions';
import { isPaymentStatus, PaymentStatus } from '@Contexts/Payments/Domain/Payment/PaymentStatus';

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
  version: number;
}

/**
 * What a traveller owes for a booking's total (ADR 32), one per booking. It is due until the provider's payment is under way, is
 * paid once the provider says so, and is due again when the provider says the payment failed. While the provider holds it for the
 * traveller's action it waits at the action url, and stays so until the provider says it succeeded or failed (ADR 33). Paying again
 * while a payment is under way is the same payment: the aggregate answers with it. Only the provider's word moves it, and a word about
 * a payment it did not give is no change.
 */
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
    });
    payment.record(PaymentDueEvent.set({ bookingId, payerId, amount }));
    return Result.ok(payment);
  }

  /** Rebuilds the payment from storage: records nothing, and throws on corrupted data. */
  static fromSnapshot(snapshot: PaymentSnapshot): Payment {
    if (!isPaymentStatus(snapshot.status)) throw new Error(`Corrupted payment ${snapshot.id}`);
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
    });
  }

  get status(): PaymentStatus {
    return this.#status;
  }

  get fee(): number {
    return this.#fee;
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
    return Result.ok();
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
      version: this.version,
    };
  }
}
