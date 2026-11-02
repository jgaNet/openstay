import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  PaymentDueEvent,
  PaymentFailedEvent,
  PaymentRequiresActionEvent,
  PaymentStartedEvent,
  PaymentSucceededEvent,
} from './PaymentEvents';
import {
  InvalidPaymentAmount,
  InvalidProviderPayment,
  NotTheTraveller,
  PaymentAlreadyPaid,
  PaymentNotDue,
} from './PaymentExceptions';
import { PaymentStatus } from './PaymentReadModels';

/** A payment as it is stored: one per booking, with the provider payment that is under way, if any. */
export interface PaymentSnapshot {
  id: string;
  bookingId: string;
  travellerId: string;
  amount: number;
  status: PaymentStatus;
  /** Counts the payments the booking has asked for: a payment that failed is followed by a new one. */
  attempt: number;
  providerPaymentId: string | null;
  payUrl: string | null;
  /** The page the traveller acts on while the payment requires their action (strong authentication); null otherwise. */
  actionUrl: string | null;
  fee: number;
  version: number;
}

/**
 * What a booking owes, and whether it is paid (ADR 32). It is due from the moment the booking owes its total, until the provider
 * says it is paid. Paying asks the provider for a payment of the amount, once: while that payment is under way, asking again gives
 * the same one. The provider's word moves it, and only its word: a payment that fails is due again. A payment under way may wait
 * for the traveller's action at the bank (ADR 33); it stays so until the provider says it succeeded or failed. Each change is a
 * domain event.
 */
export class Payment extends AggregateRoot {
  readonly #bookingId: string;
  readonly #travellerId: string;
  #amount: number;
  #status: PaymentStatus;
  #attempt: number;
  #providerPaymentId: string | null;
  #payUrl: string | null;
  #actionUrl: string | null;
  #fee: number;

  private constructor(id: Id, fields: Omit<PaymentSnapshot, 'id' | 'version'>, version: number) {
    super(id, version);
    this.#bookingId = fields.bookingId;
    this.#travellerId = fields.travellerId;
    this.#amount = fields.amount;
    this.#status = fields.status;
    this.#attempt = fields.attempt;
    this.#providerPaymentId = fields.providerPaymentId;
    this.#payUrl = fields.payUrl;
    this.#actionUrl = fields.actionUrl;
    this.#fee = fields.fee;
  }

  /** The payment a booking owes its total for: due, with nothing paid and nothing under way. Records `PaymentDue`. */
  static due({
    bookingId,
    travellerId,
    amount,
  }: {
    bookingId: string;
    travellerId: string;
    amount: unknown;
  }): IResult<Payment> {
    if (!isWholeAmount(amount) || amount <= 0) return Result.fail(new InvalidPaymentAmount(amount));

    const payment = new Payment(
      Id.generate(),
      {
        bookingId,
        travellerId,
        amount,
        status: 'due',
        attempt: 1,
        providerPaymentId: null,
        payUrl: null,
        actionUrl: null,
        fee: 0,
      },
      0,
    );
    payment.record(
      PaymentDueEvent.set({
        paymentId: payment._id.value,
        bookingId,
        travellerId,
        amount,
      }),
    );
    return Result.ok(payment);
  }

  /** Rebuilds a payment from storage. It records nothing: a stored payment is not a new fact. */
  static fromSnapshot(snapshot: PaymentSnapshot): Payment {
    const { id, version, ...fields } = snapshot;
    return new Payment(new Id(id), fields, version);
  }

  /** Only the booking's traveller pays it. */
  checkPayBy(traveller: string): IResult<undefined> {
    return this.#travellerId === traveller ? Result.ok() : Result.fail(new NotTheTraveller());
  }

  /**
   * The key the provider request for this payment carries. It is per attempt, so a retry after a crash finds the provider's first
   * payment, and a new attempt after a failure is a payment of its own.
   */
  get providerIdempotencyKey(): string {
    return `payment:${this._id.value}:${this.#attempt}`;
  }

  /**
   * The provider made the payment this one asks for. Its answer is checked here: it must be this booking's amount, under its
   * reference, waiting for the traveller with a page to pay on. Only a due payment starts; one under way or paid is not started
   * again. Records `PaymentStarted`.
   */
  start(answer: {
    id: unknown;
    amount: unknown;
    reference: unknown;
    status: unknown;
    payUrl: unknown;
  }): IResult<undefined> {
    if (this.#status === 'paid') return Result.fail(new PaymentAlreadyPaid());
    if (this.#status !== 'due') return Result.fail(new PaymentNotDue());
    if (typeof answer.id !== 'string' || answer.id.trim() === '') {
      return Result.fail(new InvalidProviderPayment('no payment id'));
    }
    if (answer.amount !== this.#amount) {
      return Result.fail(new InvalidProviderPayment('an amount other than the one the booking owes'));
    }
    if (answer.reference !== this.#bookingId) {
      return Result.fail(new InvalidProviderPayment('a reference other than the booking'));
    }
    if (answer.status !== 'requires_payment') {
      return Result.fail(new InvalidProviderPayment('a payment that does not wait for the traveller'));
    }
    if (typeof answer.payUrl !== 'string' || answer.payUrl.trim() === '') {
      return Result.fail(new InvalidProviderPayment('no page to pay on'));
    }

    this.#status = 'pending';
    this.#providerPaymentId = answer.id;
    this.#payUrl = answer.payUrl;
    this.record(
      PaymentStartedEvent.set({
        paymentId: this._id.value,
        bookingId: this.#bookingId,
        providerPaymentId: answer.id,
        amount: this.#amount,
      }),
    );
    return Result.ok();
  }

  /**
   * The provider says the payment waits for the traveller's action at the bank: the page it names is the one they act on. It
   * moves only a payment under way and still pending, which is the state before it; one already waiting, or past that, is
   * nothing new. A payment whose amount is given and is not the one it asked for is refused. Records `PaymentRequiresAction`.
   */
  receiveRequiresAction(answer: { amount?: unknown; actionUrl: unknown }): IResult<undefined> {
    if (this.#status !== 'pending') return Result.ok();
    if (answer.amount !== undefined && answer.amount !== this.#amount) {
      return Result.fail(new InvalidProviderPayment('an amount other than the one the booking owes'));
    }
    if (typeof answer.actionUrl !== 'string' || answer.actionUrl.trim() === '') {
      return Result.fail(new InvalidProviderPayment('no page for the traveller to act on'));
    }

    this.#status = 'requires_action';
    this.#actionUrl = answer.actionUrl;
    this.record(
      PaymentRequiresActionEvent.set({
        paymentId: this._id.value,
        bookingId: this.#bookingId,
        providerPaymentId: this.#providerPaymentId ?? '',
        actionUrl: answer.actionUrl,
      }),
    );
    return Result.ok();
  }

  /**
   * The provider says the payment under way succeeded: the booking is paid, and the fee is the provider's, as it gave it. A
   * payment that is not under way is nothing new, and a payment whose amount is not the one it asked for is refused.
   */
  receiveSucceeded(answer: { amount: unknown; fee: unknown }): IResult<undefined> {
    if (!this.#isUnderWay()) return Result.ok();
    if (answer.amount !== this.#amount) {
      return Result.fail(new InvalidProviderPayment('an amount other than the one the booking owes'));
    }
    if (typeof answer.fee !== 'number' || !Number.isInteger(answer.fee) || answer.fee < 0) {
      return Result.fail(new InvalidProviderPayment('a fee that is not a whole number of cents'));
    }

    this.#status = 'paid';
    this.#actionUrl = null;
    this.#fee = answer.fee;
    this.record(
      PaymentSucceededEvent.set({
        paymentId: this._id.value,
        bookingId: this.#bookingId,
        amount: this.#amount,
        fee: answer.fee,
      }),
    );
    return Result.ok();
  }

  /**
   * The provider says the payment under way failed: it is due again, and the next payment is an attempt of its own. A payment
   * that is not under way is nothing new. Records `PaymentFailed`.
   */
  receiveFailed(reason: string): void {
    if (!this.#isUnderWay()) return;

    this.#status = 'due';
    this.#providerPaymentId = null;
    this.#payUrl = null;
    this.#actionUrl = null;
    this.#attempt += 1;
    this.record(PaymentFailedEvent.set({ paymentId: this._id.value, bookingId: this.#bookingId, reason }));
  }

  /**
   * The booking's total changed while its payment is still due: the payment asks for the new total. A payment under way keeps the
   * amount the provider was asked for, and a paid one is paid; the dates of a booking with one of those do not change (ADR 32).
   */
  reprice(amount: unknown): IResult<undefined> {
    if (this.#status !== 'due') return Result.ok();
    if (!isWholeAmount(amount) || amount <= 0) return Result.fail(new InvalidPaymentAmount(amount));

    this.#amount = amount;
    return Result.ok();
  }

  get bookingId(): string {
    return this.#bookingId;
  }

  get travellerId(): string {
    return this.#travellerId;
  }

  get amount(): number {
    return this.#amount;
  }

  get status(): PaymentStatus {
    return this.#status;
  }

  get providerPaymentId(): string | null {
    return this.#providerPaymentId;
  }

  get payUrl(): string | null {
    return this.#payUrl;
  }

  get actionUrl(): string | null {
    return this.#actionUrl;
  }

  get fee(): number {
    return this.#fee;
  }

  /** A payment under way: asked of the provider and not yet decided, whether it waits for the traveller or not. */
  #isUnderWay(): boolean {
    return this.#status === 'pending' || this.#status === 'requires_action';
  }

  toSnapshot(): PaymentSnapshot {
    return {
      id: this._id.value,
      bookingId: this.#bookingId,
      travellerId: this.#travellerId,
      amount: this.#amount,
      status: this.#status,
      attempt: this.#attempt,
      providerPaymentId: this.#providerPaymentId,
      payUrl: this.#payUrl,
      actionUrl: this.#actionUrl,
      fee: this.#fee,
      version: this.version,
    };
  }
}

function isWholeAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}
