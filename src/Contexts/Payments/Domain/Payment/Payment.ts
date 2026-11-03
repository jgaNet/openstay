import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  DisputeClosedEvent,
  DisputeOpenedEvent,
  PaymentDeclaredEvent,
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
  InvalidProviderDispute,
  InvalidProviderPayment,
  InvalidProviderRefund,
  InvalidRefund,
  PaymentAlreadyPaid,
  PaymentAlreadyStarted,
  PaymentBookingCancelled,
  PaymentBookingLapsed,
  RefundExceedsPaid,
  RefundNotOwed,
  RefundNotPaid,
} from '@Contexts/Payments/Domain/Payment/PaymentExceptions';
import { Dispute, DisputeOutcome } from '@Contexts/Payments/Domain/Payment/Dispute';
import { isPaymentStatus, PaymentStatus } from '@Contexts/Payments/Domain/Payment/PaymentStatus';
import { Refund, RefundKind, RefundSnapshot, RefundStatus } from '@Contexts/Payments/Domain/Payment/Refund';

export type { RefundStatus } from '@Contexts/Payments/Domain/Payment/Refund';

/** The longest reason a refund may give, in characters (ADR 36). */
const REASON_MAX = 200;

/** A day as the bookings say it: YYYY-MM-DD (ADR 37). */
const isDay = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value);

const REFUND_STATUSES: readonly RefundStatus[] = ['owed', 'requested', 'refunded'];

const DISPUTE_OUTCOMES: readonly DisputeOutcome[] = ['won', 'lost'];

/** What the database holds of a payment, as it was last written. */
export interface PaymentSnapshot {
  id: string;
  bookingId: string;
  /** The listing the booking is at, as the booking said when it was confirmed; null for a payment stored before it was kept (ADR 36). */
  listingId: string | null;
  /** The host the booking is for, as the booking said when it was confirmed; null for a payment stored before it was kept (ADR 37). */
  hostId: string | null;
  /** The first night of the stay, YYYY-MM-DD, as the booking has it now; null for a payment stored before it was kept (ADR 37). */
  checkIn: string | null;
  /** The city the booking is in, as the booking said when it was confirmed; null for a payment stored before it was kept (feature 38). */
  city: string | null;
  /** The city's tourist tax the total includes, in cents, as the booking said when it was confirmed; null for a payment stored before it was kept (feature 38). */
  touristTax: number | null;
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
  /** Every refund of the payment, oldest first (ADR 36). */
  refunds: RefundSnapshot[];
  /** Every dispute the provider opened on the payment, oldest first; each is open until its outcome is kept (feature 39). */
  disputes: Dispute[];
  version: number;
}

/**
 * What a traveller owes for a booking's total (ADR 32), one per booking. It is due until the provider's payment is under way, is
 * paid once the provider says so, and is due again when the provider says the payment failed. While the provider holds it for the
 * traveller's action it waits at the action url, and stays so until the provider says it succeeded or failed (ADR 33). Paying again
 * while a payment is under way is the same payment: the aggregate answers with it. Only the provider's word moves it, and a word about
 * a payment it did not give is no change.
 *
 * The payment holds its refunds (ADR 34, ADR 35, ADR 36): the ones OpenStay owes for a lapse or a cancellation, and the ones a host
 * makes. Together they never exceed what was paid, and that is decided here, on the state the payment was read at, so that the
 * version check refuses the second of two that would together exceed it.
 */
export class Payment extends AggregateRoot {
  readonly bookingId: string;
  readonly listingId: string | null;
  readonly hostId: string | null;
  readonly payerId: string;
  readonly amount: number;
  #checkIn: string | null;
  #city: string | null;
  #touristTax: number | null;
  #status: PaymentStatus;
  #providerPaymentId: string | null;
  #payUrl: string | null;
  #actionUrl: string | null;
  #attempts: number;
  #fee: number;
  #bookingLapsed: boolean;
  #cancelledRefundable: number | null;
  #refunds: Refund[];
  #disputes: Dispute[];

  private constructor(id: Id, version: number, state: Omit<PaymentSnapshot, 'id' | 'version'>) {
    super(id, version);
    this.bookingId = state.bookingId;
    this.listingId = state.listingId;
    this.hostId = state.hostId;
    this.#checkIn = state.checkIn;
    this.#city = state.city;
    this.#touristTax = state.touristTax;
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
    this.#refunds = state.refunds.map(refund => new Refund(refund));
    this.#disputes = state.disputes.map(dispute => ({ ...dispute }));
  }

  /** The payment a booking's total owes its traveller. Refuses a total that is not a whole, not negative, amount of cents. */
  static due({
    bookingId,
    listingId,
    hostId,
    checkIn,
    payerId,
    amount,
    city = null,
    touristTax = null,
  }: {
    bookingId: string;
    listingId: string;
    hostId: string;
    checkIn: string;
    payerId: string;
    amount: number;
    /** The city the booking is in, or null when it is not known (feature 38). */
    city?: string | null;
    /** The city's tourist tax the total includes, in cents, or null when it is not known (feature 38). */
    touristTax?: number | null;
  }): IResult<Payment> {
    const valid =
      bookingId.trim() !== '' &&
      listingId.trim() !== '' &&
      hostId.trim() !== '' &&
      isDay(checkIn) &&
      payerId.trim() !== '' &&
      Number.isInteger(amount) &&
      amount >= 0 &&
      (touristTax === null || (Number.isInteger(touristTax) && touristTax >= 0));
    if (!valid) return Result.fail(new InvalidPayment());

    const payment = new Payment(Id.generate(), 0, {
      bookingId,
      listingId,
      hostId,
      checkIn,
      city,
      touristTax,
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
      refunds: [],
      disputes: [],
    });
    payment.record(PaymentDueEvent.set({ bookingId, payerId, amount }));
    return Result.ok(payment);
  }

  /** Rebuilds the payment from storage: records nothing, and throws on corrupted data. */
  static fromSnapshot(snapshot: PaymentSnapshot): Payment {
    if (!isPaymentStatus(snapshot.status)) throw new Error(`Corrupted payment ${snapshot.id}`);
    if (snapshot.refunds.some(refund => !REFUND_STATUSES.includes(refund.status))) {
      throw new Error(`Corrupted payment ${snapshot.id}`);
    }
    if (snapshot.disputes.some(dispute => dispute.outcome !== null && !DISPUTE_OUTCOMES.includes(dispute.outcome))) {
      throw new Error(`Corrupted payment ${snapshot.id}`);
    }
    return new Payment(new Id(snapshot.id), snapshot.version, {
      bookingId: snapshot.bookingId,
      listingId: snapshot.listingId,
      hostId: snapshot.hostId,
      checkIn: snapshot.checkIn,
      city: snapshot.city,
      touristTax: snapshot.touristTax,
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
      refunds: snapshot.refunds,
      disputes: snapshot.disputes,
    });
  }

  /** The city the booking is in, or null for a payment stored before it was kept (feature 38). */
  get city(): string | null {
    return this.#city;
  }

  /** The city's tourist tax the total includes, in cents, or null for a payment stored before it was kept (feature 38). */
  get touristTax(): number | null {
    return this.#touristTax;
  }

  /**
   * Whether the stay's tourist tax is collected by the host: a payment for a lapsed booking is refunded, and one for a cancelled
   * booking is refunded what is owed back, so neither collects it (feature 38, ADR 34, ADR 35). Read when the payment is paid.
   */
  get touristTaxCollected(): boolean {
    return !this.#bookingLapsed && this.#cancelledRefundable === null;
  }

  get status(): PaymentStatus {
    return this.#status;
  }

  get fee(): number {
    return this.#fee;
  }

  /** The first night of the stay, as YYYY-MM-DD, or null for a payment stored before it was kept (ADR 37). */
  get checkIn(): string | null {
    return this.#checkIn;
  }

  /**
   * What the host is paid for this payment, in cents (ADR 37): the total paid, less the provider's fee, less what was refunded of it.
   * OpenStay keeps nothing of its own, so this is never more than what was paid.
   */
  get payable(): number {
    return this.amount - this.#fee - this.refunded;
  }

  /** Whether no refund is owed or pending at the provider: the host is paid only once the refunds of the payment have settled (ADR 37). */
  get refundsSettled(): boolean {
    return !this.#refunds.some(refund => refund.status === 'owed' || refund.status === 'requested');
  }

  /** Whether the booking lapsed while this payment was not paid: a lapsed booking takes no payment (ADR 34). */
  get lapsed(): boolean {
    return this.#bookingLapsed;
  }

  /** The provider's id of the payment under way or last made, or null before the first one (ADR 32). */
  get providerPaymentId(): string | null {
    return this.#providerPaymentId;
  }

  /** The provider's action url while the payment waits for the traveller, or null (ADR 33). */
  get actionUrl(): string | null {
    return this.#status === PaymentStatus.REQUIRES_ACTION ? this.#actionUrl : null;
  }

  /** Whether the booking was cancelled: a cancelled booking takes no payment, and what it refunds is what its cancellation says (ADR 35). */
  get cancelled(): boolean {
    return this.#cancelledRefundable !== null;
  }

  /** Every refund of the payment, oldest first, as the payment holds them (ADR 36). */
  get refunds(): readonly Refund[] {
    return this.#refunds;
  }

  /** What the provider refunded so far, in cents: the refunds it says succeeded (ADR 35, ADR 36). */
  get refunded(): number {
    return this.#refunds.filter(refund => refund.status === 'refunded').reduce((sum, refund) => sum + refund.amount, 0);
  }

  /** The refund OpenStay owes on its own for the lapse or the cancellation of the booking, or null while none is owed (ADR 34, ADR 35). */
  get automaticRefund(): Refund | null {
    return this.#refunds.find(refund => refund.kind !== 'host') ?? null;
  }

  /** The refund with this id, or null: OpenStay's own id of it (ADR 36). */
  refundOf(refundId: string): Refund | null {
    return this.#refunds.find(refund => refund.id === refundId) ?? null;
  }

  /** The refunds OpenStay owes and has not yet had accepted by the provider, oldest first (ADR 34, ADR 36). */
  get owedRefunds(): Refund[] {
    return this.#refunds.filter(refund => refund.status === 'owed');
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
   * The booking's dates moved, so its first night is now `checkIn` (ADR 37). The dates are locked once a payment is under way or paid
   * (ADR 32), so only a payment still due takes the new night; any other is no change.
   */
  datesChanged({ checkIn }: { checkIn: string }): IResult<unknown> {
    if (!isDay(checkIn)) return Result.fail(new InvalidPayment());
    if (this.#status === PaymentStatus.DUE) this.#checkIn = checkIn;
    return Result.ok();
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
   * not the one OpenStay gave is no change, and is answered as handled. A payment that comes in for a lapsed or cancelled booking owes
   * its refund now (ADR 34, ADR 35).
   */
  providerSucceeded({
    providerPaymentId,
    fee,
    at = new Date().toISOString(),
  }: {
    providerPaymentId: string;
    fee: number;
    at?: string;
  }): IResult<unknown> {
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
    const owed = this.oweAutomaticRefund(at);
    if (owed) this.record(RefundOwedEvent.set(this.owedFact(owed)));
    return Result.ok();
  }

  /**
   * The booking lapsed, with nobody paying it by its deadline (ADR 34): the traveller may no longer pay it, and a payment that
   * succeeds for it is refunded in full. A payment already paid is refunded now. Once lapsed, it stays so: the same word again is no
   * change.
   */
  bookingLapsed({ at = new Date().toISOString() }: { at?: string } = {}): IResult<unknown> {
    if (this.#bookingLapsed) return Result.ok();
    this.#bookingLapsed = true;
    const owed = this.oweAutomaticRefund(at);
    if (owed) this.record(RefundOwedEvent.set(this.owedFact(owed)));
    return Result.ok();
  }

  /**
   * The booking was cancelled, and its cancellation says `refundable` is owed back, in cents (ADR 35). A payment already paid is refunded
   * that much now; one that is paid later is refunded then. The first cancellation is kept: the same word again is no change.
   */
  bookingCancelled({
    refundable,
    at = new Date().toISOString(),
  }: {
    refundable: number;
    at?: string;
  }): IResult<unknown> {
    if (this.#cancelledRefundable !== null) return Result.ok();
    if (!Number.isInteger(refundable) || refundable < 0) return Result.fail(new InvalidPayment());
    this.#cancelledRefundable = refundable;
    const owed = this.oweAutomaticRefund(at);
    if (owed) this.record(RefundOwedEvent.set(this.owedFact(owed)));
    return Result.ok();
  }

  /**
   * A host refunds part of a paid booking (ADR 36): the refund is owed, to be asked of the provider, and the payment decides whether
   * it may be. The booking must be paid, the amount a whole number of cents of at least one, the reason 1 to 200 characters, and the
   * refunds together no more than what was paid, counting every refund, owed or not. Answers the refund's id.
   */
  refundByHost({
    by,
    amount,
    reason,
    at = new Date().toISOString(),
  }: {
    by: string;
    amount: number;
    reason: string;
    at?: string;
  }): IResult<string> {
    if (this.#status !== PaymentStatus.PAID) return Result.fail(new RefundNotPaid());
    const text = reason.trim();
    const valid =
      by.trim() !== '' &&
      Number.isInteger(amount) &&
      amount >= 1 &&
      text !== '' &&
      Array.from(text).length <= REASON_MAX;
    if (!valid) return Result.fail(new InvalidRefund());
    if (amount > this.leftToRefund()) return Result.fail(new RefundExceedsPaid());

    const refund = Refund.owed({ kind: 'host', amount, reason: text, by, at });
    this.#refunds.push(refund);
    this.record(RefundOwedEvent.set(this.owedFact(refund)));
    return Result.ok(refund.id);
  }

  /**
   * The provider refused the refund asked for: nothing else changes, the refund is still owed, and the ask is counted so that the next
   * one is made under a new key (ADR 34).
   */
  refundRefused(refundId: string): IResult<unknown> {
    const refund = this.refundOf(refundId);
    if (!refund || refund.status !== 'owed') return Result.fail(new RefundNotOwed());
    refund.refused();
    return Result.ok();
  }

  /**
   * The provider accepted the refund asked for, for the amount owed, and holds it pending (ADR 34, ADR 35, ADR 36). The provider's id of
   * it is kept, so its later word is recognised.
   */
  refundRequested({
    refundId,
    providerRefundId,
    providerStatus,
    amount,
  }: {
    refundId: string;
    providerRefundId: string;
    providerStatus: string;
    amount: number;
  }): IResult<unknown> {
    const refund = this.refundOf(refundId);
    if (!refund || refund.status !== 'owed') return Result.fail(new RefundNotOwed());
    const valid = providerRefundId.trim() !== '' && providerStatus === 'pending' && amount === refund.amount;
    if (!valid) return Result.fail(new InvalidProviderRefund());

    refund.requested(providerRefundId);
    this.record(
      RefundRequestedEvent.set({
        bookingId: this.bookingId,
        paymentId: this.#providerPaymentId ?? '',
        refundId: refund.id,
        amount: refund.amount,
      }),
    );
    return Result.ok();
  }

  /**
   * The provider says the refund succeeded: the money went back to the traveller (ADR 34, ADR 35). A word about a refund OpenStay did not
   * ask for, or one that is not pending, is no change.
   */
  refundSucceeded({ providerRefundId }: { providerRefundId: string }): IResult<unknown> {
    const refund = this.requestedRefund(providerRefundId);
    if (!refund) return Result.ok();
    refund.succeeded();
    this.record(RefundSucceededEvent.set({ bookingId: this.bookingId, refundId: refund.id, amount: refund.amount }));
    return Result.ok();
  }

  /** The provider says the refund failed: it is owed again, and asked for again (ADR 34). A word about another refund is no change. */
  refundFailed({ providerRefundId }: { providerRefundId: string }): IResult<unknown> {
    const refund = this.requestedRefund(providerRefundId);
    if (!refund) return Result.ok();
    refund.failed();
    this.record(RefundFailedEvent.set({ bookingId: this.bookingId, refundId: refund.id }));
    return Result.ok();
  }

  /** The refund pending at the provider under this id, if one is. */
  private requestedRefund(providerRefundId: string): Refund | null {
    return (
      this.#refunds.find(refund => refund.status === 'requested' && refund.providerRefundId === providerRefundId) ??
      null
    );
  }

  /** What is left to refund: what was paid, less every refund the payment holds, whatever its state (ADR 36). */
  private leftToRefund(): number {
    return this.amount - this.#refunds.reduce((sum, refund) => sum + refund.amount, 0);
  }

  /**
   * Owes the refund OpenStay owes on its own, once: a paid payment whose booking was cancelled with something refundable, or lapsed,
   * owes it, and no other automatic refund is owed after it (ADR 34, ADR 35). What is refunded never exceeds what is left (ADR 36).
   * Answers the refund owed, so that the behaviour that owes it records the owing; nothing owed is no refund.
   */
  private oweAutomaticRefund(at: string): Refund | null {
    if (this.#status !== PaymentStatus.PAID || this.automaticRefund !== null) return null;
    const left = this.leftToRefund();
    const owed =
      this.#cancelledRefundable !== null
        ? {
            kind: 'cancellation' as const,
            amount: Math.min(this.#cancelledRefundable, left),
            reason: 'Booking cancelled',
          }
        : this.#bookingLapsed
          ? { kind: 'lapse' as const, amount: left, reason: 'Booking lapsed' }
          : null;
    if (owed === null || owed.amount <= 0) return null;

    const refund = Refund.owed({ kind: owed.kind, amount: owed.amount, reason: owed.reason, by: null, at });
    this.#refunds.push(refund);
    return refund;
  }

  /** The fact of a refund owed, as the behaviour that owes it records it (ADR 34, ADR 36). */
  private owedFact(refund: Refund): {
    bookingId: string;
    paymentId: string;
    refundId: string;
    amount: number;
    kind: RefundKind;
  } {
    return {
      bookingId: this.bookingId,
      paymentId: this.#providerPaymentId ?? '',
      refundId: refund.id,
      amount: refund.amount,
      kind: refund.kind,
    };
  }

  /**
   * The host declares the total paid directly, in cash or by a transfer they arranged (feature 36): the payment reads `declared`, and it
   * is never verified. Only a payment still due may be declared: a paid one is refused, one under way is refused, and so is one for a
   * booking that lapsed or was cancelled (ADR 34, ADR 35). Declared already is no change. Records PaymentDeclared.
   */
  declareDirectly({ by }: { by: string }): IResult<unknown> {
    if (this.#status === PaymentStatus.DECLARED) return Result.ok();
    if (this.#status === PaymentStatus.PAID) return Result.fail(new PaymentAlreadyPaid());
    if (this.#status !== PaymentStatus.DUE) return Result.fail(new PaymentAlreadyStarted());
    if (this.#bookingLapsed) return Result.fail(new PaymentBookingLapsed());
    if (this.cancelled) return Result.fail(new PaymentBookingCancelled());
    if (by.trim() === '') return Result.fail(new InvalidPayment());

    this.#status = PaymentStatus.DECLARED;
    this.record(PaymentDeclaredEvent.set({ bookingId: this.bookingId, amount: this.amount, by }));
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

  /** Whether a dispute the provider opened on this payment is still open: its payout waits for it (feature 39). */
  get disputed(): boolean {
    return this.#disputes.some(dispute => dispute.outcome === null);
  }

  /** The outcome of the latest dispute the provider closed on this payment, or null while none is closed (feature 39). */
  get dispute(): { outcome: DisputeOutcome } | null {
    const closed = this.#disputes.filter(dispute => dispute.outcome !== null).at(-1);
    return closed?.outcome ? { outcome: closed.outcome } : null;
  }

  /**
   * Whether a dispute holds this payment's payout: while one is open, and for good once one is lost, since the host is then paid nothing
   * more for the booking (feature 39). A dispute won holds nothing.
   */
  get payoutHeldByDispute(): boolean {
    return this.#disputes.some(dispute => dispute.outcome === null || dispute.outcome === 'lost');
  }

  /** The dispute the provider gave this id, or null (feature 39): its amount, and its outcome once closed, null while open. */
  disputeOf(providerDisputeId: string): Dispute | null {
    const found = this.#disputes.find(dispute => dispute.providerDisputeId === providerDisputeId);
    return found ? { ...found } : null;
  }

  /**
   * The provider says a dispute was opened on the paid payment (feature 39): the payment reads disputed, and its payout waits. Only a paid
   * payment is disputed; a word about a payment it did not give, one not paid, or a dispute already known is no change. The disputed
   * amount is a whole number of cents of at least one, and no more than what was paid. Records DisputeOpened.
   */
  disputeOpened({
    providerDisputeId,
    providerPaymentId,
    amount,
  }: {
    providerDisputeId: string;
    providerPaymentId: string;
    amount: number;
  }): IResult<unknown> {
    if (this.#status !== PaymentStatus.PAID || providerPaymentId !== this.#providerPaymentId) return Result.ok();
    if (this.#disputes.some(dispute => dispute.providerDisputeId === providerDisputeId)) return Result.ok();
    if (!this.validDispute(providerDisputeId, amount)) return Result.fail(new InvalidProviderDispute());

    this.#disputes.push({ providerDisputeId, amount, outcome: null });
    this.record(
      DisputeOpenedEvent.set({
        bookingId: this.bookingId,
        paymentId: providerPaymentId,
        disputeId: providerDisputeId,
        amount,
      }),
    );
    return Result.ok();
  }

  /**
   * The provider says the dispute closed, `won` or `lost` (feature 39). A dispute already closed is no change, and so is one about a payment
   * it did not give. A close whose opening word has not been heard yet opens the dispute first, so that no close is lost, and the same
   * amount must be given as it was opened with. Records DisputeOpened when it opens here, and DisputeClosed.
   */
  disputeClosed({
    providerDisputeId,
    providerPaymentId,
    amount,
    outcome,
  }: {
    providerDisputeId: string;
    providerPaymentId: string;
    amount: number;
    outcome: string;
  }): IResult<unknown> {
    if (this.#status !== PaymentStatus.PAID || providerPaymentId !== this.#providerPaymentId) return Result.ok();
    const known = this.#disputes.find(dispute => dispute.providerDisputeId === providerDisputeId);
    if (known && known.outcome !== null) return Result.ok();

    const won = outcome === 'won';
    if (!won && outcome !== 'lost') return Result.fail(new InvalidProviderDispute());
    if (!this.validDispute(providerDisputeId, amount)) return Result.fail(new InvalidProviderDispute());
    if (known && known.amount !== amount) return Result.fail(new InvalidProviderDispute());

    const dispute: Dispute = known ?? { providerDisputeId, amount, outcome: null };
    if (!known) {
      this.#disputes.push(dispute);
      this.record(
        DisputeOpenedEvent.set({
          bookingId: this.bookingId,
          paymentId: providerPaymentId,
          disputeId: providerDisputeId,
          amount,
        }),
      );
    }
    dispute.outcome = won ? 'won' : 'lost';
    this.record(
      DisputeClosedEvent.set({
        bookingId: this.bookingId,
        paymentId: providerPaymentId,
        disputeId: providerDisputeId,
        amount,
        outcome: dispute.outcome,
      }),
    );
    return Result.ok();
  }

  /** A dispute's id and amount are kept only when the id is named and the amount is a whole number of cents, at least one, and no more than paid. */
  private validDispute(providerDisputeId: string, amount: number): boolean {
    return providerDisputeId.trim() !== '' && Number.isInteger(amount) && amount >= 1 && amount <= this.amount;
  }

  toSnapshot(): PaymentSnapshot {
    return {
      id: this._id.value,
      bookingId: this.bookingId,
      listingId: this.listingId,
      hostId: this.hostId,
      checkIn: this.#checkIn,
      city: this.#city,
      touristTax: this.#touristTax,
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
      refunds: this.#refunds.map(refund => refund.toSnapshot()),
      disputes: this.#disputes.map(dispute => ({ ...dispute })),
      version: this.version,
    };
  }
}
