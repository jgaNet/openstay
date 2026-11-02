import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  DisputeClosedEvent,
  DisputeOpenedEvent,
  PaymentDeclaredEvent,
  PaymentDueEvent,
  PaymentFailedEvent,
  PaymentFacts,
  RefundFacts,
  PaymentRequiresActionEvent,
  RefundFailedEvent,
  RefundOwedEvent,
  RefundRequestedEvent,
  RefundSucceededEvent,
  PaymentStartedEvent,
  PaymentSucceededEvent,
} from '@Contexts/Payments/Domain/Payment/Events/PaymentEvents';
import {
  BookingNotPaid,
  PaymentNotDue,
  RefundAmountTooSmall,
  RefundExceedsPaid,
  RefundReasonInvalid,
} from '@Contexts/Payments/Domain/Payment/PaymentExceptions';

/**
 * Where a payment stands: due until paid; under way with the provider; waiting for the traveller's action at the provider
 * (strong authentication); paid; or lapsed, because its booking lapsed before it was paid. Only the provider's word makes it paid.
 * Declared is the host's word that it was paid directly (cash, or a transfer they arranged): never verified, never through the
 * provider, and no payout (docs/adr/0038-direct-payment-declared-by-the-host.md).
 */
export const PaymentStatus = {
  DUE: 'due',
  PENDING: 'pending',
  REQUIRES_ACTION: 'requires_action',
  PAID: 'paid',
  LAPSED: 'lapsed',
  DECLARED: 'declared',
} as const;
export type PaymentStatus = (typeof PaymentStatus)[keyof typeof PaymentStatus];

/**
 * Where one refund stands: owed until the provider is asked; pending once the provider took the request and works on it;
 * refunded only when the provider says it succeeded. A refund the provider says failed is owed again.
 */
export const RefundState = { OWED: 'owed', PENDING: 'pending', REFUNDED: 'refunded' } as const;
export type RefundState = (typeof RefundState)[keyof typeof RefundState];

/** How a dispute closed: the traveller's bank gave the money back (`won`) or kept it (`lost`). */
export type DisputeOutcome = 'won' | 'lost';

/**
 * The dispute the traveller's bank opened on a payment, as it is stored: the provider's id for it, the disputed amount in cents, and
 * how it closed, null while it is open. One dispute is made of a payment, and only the provider's words about it move it.
 */
export interface DisputeSnapshot {
  id: string;
  amount: number;
  outcome: DisputeOutcome | null;
}

/** The reasons of the refunds a payment makes by itself: its booking's cancellation, or a payment taken after its booking lapsed. */
export const CANCELLED_REASON = 'Booking cancelled';
export const LAPSED_REASON = 'Booking lapsed unpaid';

/**
 * One money-back of a payment, as it is stored: plain values. `by` is the account that refunded (a host, or a manager of
 * the listing's organisation), and null for a refund the booking's cancellation or lapse made. `attempts` counts the refunds
 * the provider failed before this one, and `providerRefundId` is the provider's id for the request in hand, null while none is.
 */
export interface RefundSnapshot {
  id: string;
  amount: number;
  reason: string;
  by: string | null;
  state: RefundState;
  providerRefundId: string | null;
  attempts: number;
  /** The part of `amount` that is the tourist tax, in cents: what a cancellation or a lapse refunds of it (docs/adr/0040). 0 for a host's. */
  tax: number;
  /** When the refund was made, as an ISO time. */
  at: string;
}

/** A refund the provider is to be asked for, with the provider's payment it is for, its amount in cents, and its attempt. */
export interface RefundOwed {
  refundId: string;
  providerPaymentId: string;
  amount: number;
  bookingId: string;
  attempt: number;
}

/** What a payment owes its booking's host once it is settled: the booking, the host and the amount in cents. */
export interface PayoutDue {
  bookingId: string;
  hostId: string;
  amount: number;
}

/** A payment as it is stored: plain values. `fee` is 0 until the provider says the payment succeeded. */
export interface PaymentSnapshot {
  id: string;
  bookingId: string;
  /** The listing the booking is for: who acts for it (its host, its organisation's managers) is Listings' fact. */
  listingId: string;
  /** The host the booking is for: who is paid for it (docs/adr/0035-payouts-once-per-booking.md). */
  hostId: string;
  /** The booking's check-in, as its date (YYYY-MM-DD): its host is paid once that day has begun, in UTC. */
  checkIn: string;
  /** The city the listing is in, as it was when the booking was confirmed: the tourist tax is collected for it (docs/adr/0040). */
  city: string;
  travellerId: string;
  amount: number;
  /** The tourist tax in `amount`, in cents: collected once the provider says the payment succeeded (docs/adr/0040). */
  touristTax: number;
  status: PaymentStatus;
  providerPaymentId: string | null;
  payUrl: string | null;
  actionUrl: string | null;
  fee: number;
  /** The dispute the traveller's bank opened on this payment, if one was: open, or closed won or lost (docs/adr/0041-disputes.md). */
  dispute: DisputeSnapshot | null;
  /** Every refund of this payment, oldest first. */
  refunds: RefundSnapshot[];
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
 *
 * The payment also holds every refund of the booking, the cancellation's and the host's (docs/adr/0034-host-refunds.md): all
 * of them together never exceed what was paid, so a refund that would is refused, and the version the save checks refuses
 * the second of two made at once.
 */
export class Payment extends AggregateRoot {
  readonly #bookingId: string;
  readonly #listingId: string;
  readonly #hostId: string;
  readonly #checkIn: string;
  readonly #city: string;
  readonly #travellerId: string;
  readonly #amount: number;
  readonly #touristTax: number;
  #status: PaymentStatus;
  #providerPaymentId: string | null;
  #payUrl: string | null;
  #actionUrl: string | null;
  #fee: number;
  #dispute: DisputeSnapshot | null;
  #refunds: RefundSnapshot[];

  private constructor(fields: {
    id: Id;
    version: number;
    bookingId: string;
    listingId: string;
    hostId: string;
    checkIn: string;
    city: string;
    travellerId: string;
    amount: number;
    touristTax: number;
    status: PaymentStatus;
    providerPaymentId: string | null;
    payUrl: string | null;
    actionUrl: string | null;
    fee: number;
    dispute: DisputeSnapshot | null;
    refunds: RefundSnapshot[];
  }) {
    super(fields.id, fields.version);
    this.#bookingId = fields.bookingId;
    this.#listingId = fields.listingId;
    this.#hostId = fields.hostId;
    this.#checkIn = fields.checkIn;
    this.#city = fields.city;
    this.#travellerId = fields.travellerId;
    this.#amount = fields.amount;
    this.#touristTax = fields.touristTax;
    this.#status = fields.status;
    this.#providerPaymentId = fields.providerPaymentId;
    this.#payUrl = fields.payUrl;
    this.#actionUrl = fields.actionUrl;
    this.#fee = fields.fee;
    this.#dispute = fields.dispute;
    this.#refunds = fields.refunds;
  }

  /** The payment a confirmed booking owes: due for its total, and the moment is recorded. */
  static due({
    bookingId,
    listingId,
    hostId,
    checkIn,
    city,
    travellerId,
    amount,
    touristTax,
  }: {
    bookingId: string;
    listingId: string;
    hostId: string;
    checkIn: string;
    city: string;
    travellerId: string;
    amount: number;
    touristTax: number;
  }): Payment {
    const payment = new Payment({
      id: Id.generate(),
      version: 0,
      bookingId,
      listingId,
      hostId,
      checkIn,
      city,
      travellerId,
      amount,
      touristTax,
      status: PaymentStatus.DUE,
      providerPaymentId: null,
      payUrl: null,
      actionUrl: null,
      fee: 0,
      dispute: null,
      refunds: [],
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
      listingId: snapshot.listingId,
      hostId: snapshot.hostId,
      checkIn: snapshot.checkIn,
      city: snapshot.city,
      travellerId: snapshot.travellerId,
      amount: snapshot.amount,
      touristTax: snapshot.touristTax,
      status: snapshot.status,
      providerPaymentId: snapshot.providerPaymentId,
      payUrl: snapshot.payUrl,
      actionUrl: snapshot.actionUrl,
      fee: snapshot.fee,
      dispute: snapshot.dispute ? { ...snapshot.dispute } : null,
      refunds: snapshot.refunds.map(refund => ({ ...refund })),
    });
  }

  toSnapshot(): PaymentSnapshot {
    return {
      id: this.id.value,
      bookingId: this.#bookingId,
      listingId: this.#listingId,
      hostId: this.#hostId,
      checkIn: this.#checkIn,
      city: this.#city,
      travellerId: this.#travellerId,
      amount: this.#amount,
      touristTax: this.#touristTax,
      status: this.#status,
      providerPaymentId: this.#providerPaymentId,
      payUrl: this.#payUrl,
      actionUrl: this.#actionUrl,
      fee: this.#fee,
      dispute: this.#dispute ? { ...this.#dispute } : null,
      refunds: this.#refunds.map(refund => ({ ...refund })),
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

  /** Whether the host declared this payment paid directly: it is not paid through the provider, and OpenStay cannot verify it. */
  isDeclared(): boolean {
    return this.#status === PaymentStatus.DECLARED;
  }

  /**
   * The host (or a manager of the listing's organisation) declares the booking's payment paid directly, in cash or by a transfer
   * they arranged. Only a payment still due can be declared; once it is, it is declared, never verified: OpenStay has no proof
   * of it. A declared payment is not paid through the provider, gives no payout, and owes no refund through the provider
   * (docs/adr/0038-direct-payment-declared-by-the-host.md).
   */
  declareDirectly(): IResult {
    if (this.#status !== PaymentStatus.DUE) return Result.fail(new PaymentNotDue({ bookingId: this.#bookingId }));

    this.#status = PaymentStatus.DECLARED;
    this.record(PaymentDeclaredEvent.set(this.facts()));
    return Result.ok();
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
  providerSucceeded({
    providerPaymentId,
    fee,
    at = new Date(),
  }: {
    providerPaymentId: string;
    fee: number;
    at?: Date;
  }): IResult {
    if (this.#status === PaymentStatus.LAPSED && this.#providerPaymentId === providerPaymentId) {
      // Too late: the booking lapsed. The payment is not paid, it is taken, and all of it is owed back.
      this.#fee = fee;
      const owed = this.owe({ amount: this.#amount, tax: this.#touristTax, reason: LAPSED_REASON, at });
      if (owed) this.record(RefundOwedEvent.set(owed));
      return Result.ok();
    }
    if (!this.isUnder(providerPaymentId)) return Result.ok();

    this.#status = PaymentStatus.PAID;
    this.#actionUrl = null;
    this.#fee = fee;
    this.record(
      PaymentSucceededEvent.set({
        ...this.facts(),
        providerPaymentId,
        fee,
        hostId: this.#hostId,
        at: at.toISOString(),
        touristTax: this.#touristTax,
        city: this.#city,
        checkIn: this.#checkIn,
      }),
    );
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
   * A payment that lapsed already is left as it is. A declared payment does not lapse: its booking is paid, as far as OpenStay
   * knows, and the lapse is Booking's rule (docs/adr/0038-direct-payment-declared-by-the-host.md).
   */
  lapse({ at = new Date() }: { at?: Date } = {}): IResult {
    if (this.#status === PaymentStatus.LAPSED || this.#status === PaymentStatus.DECLARED) return Result.ok();
    if (this.#status === PaymentStatus.PAID) {
      const owed = this.owe({ amount: this.#amount, tax: this.#touristTax, reason: LAPSED_REASON, at });
      if (owed) this.record(RefundOwedEvent.set(owed));
      return Result.ok();
    }

    this.#status = PaymentStatus.LAPSED;
    this.#payUrl = null;
    this.#actionUrl = null;
    return Result.ok();
  }

  /**
   * The booking was cancelled, and `refundable` is what its cancellation owes back, in cents, of which `refundableTax` is the tourist
   * tax (docs/adr/0040). A payment that was paid owes the
   * traveller that, or what is left of what was paid when less (`RefundOwed`); an amount of zero owes nothing. A payment not
   * paid is not to be paid any more: it lapses, so that what the provider takes of it afterwards is owed back whole, and nothing
   * is owed meanwhile. A payment already owing its cancellation is left as it is. A declared payment owes nothing through the
   * provider: it is not paid through it, and stays declared.
   */
  cancel({
    refundable,
    refundableTax,
    at = new Date(),
  }: {
    refundable: number;
    refundableTax: number;
    at?: Date;
  }): IResult {
    if (this.#status === PaymentStatus.PAID) {
      const owed = this.owe({ amount: refundable, tax: refundableTax, reason: CANCELLED_REASON, at });
      if (owed) this.record(RefundOwedEvent.set(owed));
      return Result.ok();
    }
    return this.lapse({ at });
  }

  /**
   * A host (or a manager of the listing's organisation) refunds a paid booking: `amount` in cents, at least one, and a `reason`
   * of 1 to 200 characters, whatever the booking's status. Together with every refund already made or owed, it never exceeds
   * what was paid. The refund is owed, to be asked of the provider (`RefundOwed`); its id is answered.
   */
  refundBooking({
    amount,
    reason,
    by,
    at = new Date(),
  }: {
    amount: number;
    reason: string;
    by: string;
    at?: Date;
  }): IResult<string> {
    if (!Number.isInteger(amount) || amount < 1)
      return Result.fail(new RefundAmountTooSmall({ bookingId: this.#bookingId }));
    const characters = [...reason].length;
    if (characters < 1 || characters > 200) return Result.fail(new RefundReasonInvalid({ bookingId: this.#bookingId }));
    if (this.#status !== PaymentStatus.PAID || this.#providerPaymentId === null) {
      return Result.fail(new BookingNotPaid({ bookingId: this.#bookingId }));
    }

    const available = this.#amount - this.committed();
    if (amount > available) {
      return Result.fail(new RefundExceedsPaid({ bookingId: this.#bookingId, amount, available }));
    }

    const refund = this.addRefund({ amount, tax: 0, reason, by, at });
    this.record(
      RefundOwedEvent.set({
        ...this.facts(),
        providerPaymentId: this.#providerPaymentId,
        refundId: refund.id,
        refundAmount: amount,
      }),
    );
    return Result.ok(refund.id);
  }

  /**
   * The traveller's bank took the payment back: the provider says a dispute was opened on the payment it names, for `amount` cents.
   * Only a paid payment is disputed, and only once: a word about any other payment, or a second dispute on this one, is ignored, as
   * in `providerSucceeded`. The payment reads disputed, and its payout is held (`payoutHeld`) until the dispute closes.
   */
  disputeOpened({
    providerPaymentId,
    disputeId,
    amount,
  }: {
    providerPaymentId: string;
    disputeId: string;
    amount: number;
  }): IResult {
    if (this.#status !== PaymentStatus.PAID || this.#providerPaymentId !== providerPaymentId) return Result.ok();
    if (this.#dispute !== null || !Number.isInteger(amount) || amount < 1 || amount > this.#amount) return Result.ok();

    this.#dispute = { id: disputeId, amount, outcome: null };
    this.record(
      DisputeOpenedEvent.set({
        ...this.facts(),
        providerPaymentId,
        disputeId,
        disputeAmount: amount,
      }),
    );
    return Result.ok();
  }

  /**
   * The provider says the dispute closed, won or lost. Only the dispute open on this payment, by its id, closes; any other word is
   * ignored. A won dispute leaves the payout as it was. A lost one takes the disputed amount for good: the host is paid nothing more
   * for the booking, and the statement shows the amount as a line of its own (`DisputeClosed` carries the host and the moment).
   * Either way the payment is no longer disputed.
   */
  disputeClosed({
    providerPaymentId,
    disputeId,
    outcome,
    at = new Date(),
  }: {
    providerPaymentId: string;
    disputeId: string;
    outcome: DisputeOutcome;
    at?: Date;
  }): IResult {
    if (
      this.#dispute === null ||
      this.#dispute.outcome !== null ||
      this.#dispute.id !== disputeId ||
      this.#providerPaymentId !== providerPaymentId
    ) {
      return Result.ok();
    }

    this.#dispute = { ...this.#dispute, outcome };
    this.record(
      DisputeClosedEvent.set({
        ...this.facts(),
        providerPaymentId,
        disputeId,
        disputeAmount: this.#dispute.amount,
        outcome,
        hostId: this.#hostId,
        at: at.toISOString(),
      }),
    );
    return Result.ok();
  }

  /**
   * Whether the payout of this payment is held: its dispute is open, or it was lost, so that the host is paid nothing more for the
   * booking. A payout already made is not undone by a dispute, and a won dispute holds nothing (docs/adr/0041-disputes.md).
   */
  payoutHeld(): boolean {
    return this.#dispute !== null && (this.#dispute.outcome === null || this.#dispute.outcome === 'lost');
  }

  /**
   * What the host is owed for this payment at `at` (docs/adr/0035-payouts-once-per-booking.md), or undefined while it is not:
   * the booking is paid, its check-in has begun in UTC, and no refund of it is still owed or pending, so that what is paid out
   * is what remains once every refund is settled. The amount is what was paid, less the provider's fee, less what was refunded;
   * nothing is owed for an amount of zero or less.
   */
  payoutFor(at: Date): PayoutDue | undefined {
    if (this.#status !== PaymentStatus.PAID) return undefined;
    if (this.payoutHeld()) return undefined;
    if (this.#checkIn > at.toISOString().slice(0, 10)) return undefined;
    if (this.#refunds.some(refund => refund.state === RefundState.OWED || refund.state === RefundState.PENDING)) {
      return undefined;
    }

    const amount = this.#amount - this.#fee - this.refunded;
    return amount > 0 ? { bookingId: this.#bookingId, hostId: this.#hostId, amount } : undefined;
  }

  /** What the provider is asked to give back, one refund at a time: every refund owed, oldest first. */
  refundsOwed(): RefundOwed[] {
    const providerPaymentId = this.#providerPaymentId;
    if (providerPaymentId === null) return [];
    return this.#refunds
      .filter(refund => refund.state === RefundState.OWED)
      .map(refund => ({
        refundId: refund.id,
        providerPaymentId,
        amount: refund.amount,
        bookingId: this.#bookingId,
        attempt: refund.attempts,
      }));
  }

  /** The provider took the request for a refund and gave it an id: it is pending, and `RefundRequested` is recorded. */
  refundRequested({ refundId, providerRefundId }: { refundId: string; providerRefundId: string }): IResult {
    const refund = this.#refunds.find(each => each.id === refundId);
    if (!refund || refund.state !== RefundState.OWED || this.#providerPaymentId === null) return Result.ok();

    refund.state = RefundState.PENDING;
    refund.providerRefundId = providerRefundId;
    this.record(
      RefundRequestedEvent.set({
        ...this.facts(),
        providerPaymentId: this.#providerPaymentId,
        refundId,
        refundAmount: refund.amount,
      }),
    );
    return Result.ok();
  }

  /**
   * The provider says a refund succeeded: only now is that refund refunded, for the amount asked. It is the refund pending with
   * this id, or, when the provider ran it before this payment heard its id, the owed one of that amount. Any other word is
   * ignored, so that what is refunded never exceeds what was paid.
   */
  refundSucceeded({
    providerPaymentId,
    providerRefundId,
    amount,
    at = new Date(),
  }: {
    providerPaymentId: string;
    providerRefundId: string;
    amount: number;
    at?: Date;
  }): IResult {
    if (this.#providerPaymentId !== providerPaymentId) return Result.ok();

    const refund =
      this.#refunds.find(
        each =>
          each.state === RefundState.PENDING && each.providerRefundId === providerRefundId && each.amount === amount,
      ) ??
      this.#refunds.find(
        each => each.state === RefundState.OWED && each.providerRefundId === null && each.amount === amount,
      );
    if (!refund) return Result.ok();

    refund.state = RefundState.REFUNDED;
    refund.providerRefundId = providerRefundId;
    this.record(
      RefundSucceededEvent.set({
        ...this.facts(),
        providerPaymentId,
        refundId: refund.id,
        refundAmount: amount,
        hostId: this.#hostId,
        at: at.toISOString(),
        taxRefunded: refund.tax,
        city: this.#city,
        checkIn: this.#checkIn,
      }),
    );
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
    if (this.#providerPaymentId !== providerPaymentId) return Result.ok();

    const refund = this.#refunds.find(
      each => each.state === RefundState.PENDING && each.providerRefundId === providerRefundId,
    );
    if (!refund) return Result.ok();

    refund.state = RefundState.OWED;
    refund.providerRefundId = null;
    refund.attempts += 1;
    this.record(
      RefundFailedEvent.set({
        ...this.facts(),
        providerPaymentId,
        refundId: refund.id,
        refundAmount: refund.amount,
      }),
    );
    return Result.ok();
  }

  /** Whether the traveller's bank took the payment back and the dispute is still open. */
  get disputed(): boolean {
    return this.#dispute !== null && this.#dispute.outcome === null;
  }

  /** How the dispute closed, won or lost; null while it is open, or when none was made. */
  get disputeOutcome(): DisputeOutcome | null {
    return this.#dispute?.outcome ?? null;
  }

  /** What the provider refunded so far, in cents: the refunds it says succeeded. */
  get refunded(): number {
    return this.#refunds
      .filter(refund => refund.state === RefundState.REFUNDED)
      .reduce((sum, refund) => sum + refund.amount, 0);
  }

  get id(): Id {
    return this._id;
  }

  get bookingId(): string {
    return this.#bookingId;
  }

  get listingId(): string {
    return this.#listingId;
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

  /** What the refunds of this payment commit, in cents: every refund owed, pending or refunded. */
  private committed(): number {
    return this.#refunds.reduce((sum, refund) => sum + refund.amount, 0);
  }

  /**
   * The refund the payment owes back by itself, when its booking is cancelled or lapses after the payment was taken: `amount`,
   * or what is left of what was paid when less. It is owed once: a second word about the booking changes nothing, and so does
   * an amount of nothing, or a payment the provider has not taken. The behaviour that calls it records what it owes.
   */
  private owe({
    amount,
    tax,
    reason,
    at,
  }: {
    amount: number;
    tax: number;
    reason: string;
    at: Date;
  }): RefundFacts | undefined {
    if (this.#providerPaymentId === null || amount <= 0) return undefined;
    if (this.#refunds.some(refund => refund.by === null)) return undefined;

    const owed = Math.min(amount, this.#amount - this.committed());
    if (owed <= 0) return undefined;

    // The tourist tax is refunded first of what is owed back, up to the tax there is: a refund of less than the tax takes less of it.
    const refund = this.addRefund({ amount: owed, tax: Math.min(tax, owed), reason, by: null, at });
    return {
      ...this.facts(),
      providerPaymentId: this.#providerPaymentId,
      refundId: refund.id,
      refundAmount: owed,
    };
  }

  private addRefund({
    amount,
    tax,
    reason,
    by,
    at,
  }: {
    amount: number;
    tax: number;
    reason: string;
    by: string | null;
    at: Date;
  }): RefundSnapshot {
    const refund: RefundSnapshot = {
      id: Id.generate().value,
      amount,
      reason,
      by,
      state: RefundState.OWED,
      providerRefundId: null,
      attempts: 0,
      tax,
      at: at.toISOString(),
    };
    this.#refunds.push(refund);
    return refund;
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
