import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  DisputeClosedEvent,
  DisputeOpenedEvent,
  PaymentDeclaredEvent,
  PaymentHeldEvent,
  PaymentHoldLiftedEvent,
  PaymentReleasedEvent,
  PaymentDueEvent,
  PaymentFailedEvent,
  PaymentRequiresActionEvent,
  PaymentStartedEvent,
  PaymentSucceededEvent,
  RefundFailedEvent,
  RefundOwedEvent,
  RefundRequestedEvent,
  RefundSucceededEvent,
  TransferConfirmedEvent,
  TransferContestedEvent,
  TransferProofSentEvent,
} from './PaymentEvents';
import {
  InvalidPaymentAmount,
  InvalidProviderDispute,
  InvalidProviderPayment,
  InvalidProviderRefund,
  InvalidRefundAmount,
  InvalidRefundReason,
  NotTheTraveller,
  PaymentAlreadyPaid,
  PaymentBookingLapsed,
  PaymentNotDue,
  PaymentNotPaid,
  RefundAfterPayout,
  RefundExceedsPaid,
  TransferNotAwaitingHost,
  TransferProofAlreadySent,
  InvalidContestReason,
  PaymentTransferAwaitingHost,
  PaymentTotalChanged,
} from './PaymentExceptions';
import { DisputeOutcome, PaymentStatus, RefundStatus, TransferProofType } from './PaymentReadModels';
import { TransferProofFile } from './TransferProofFile';

/** The longest reason the host side gives for contesting a transfer, in characters (feature 73). */
export const MAX_CONTEST_REASON = 500;

/**
 * The proof of a direct transfer the traveller sent, as the payment keeps it (feature 73): what the file is (its bytes are kept apart,
 * under `proofId`), when it was sent, and what the host side decided. `status` is stored as `proof-sent` until the host side acts:
 * `unconfirmed` is read from `at` and the clock, never stored. The proof is the traveller's word: nothing here verifies a payment.
 */
export interface PaymentTransfer {
  proofId: string;
  name: string;
  type: TransferProofType;
  size: number;
  status: 'proof-sent' | 'confirmed-by-host' | 'contested';
  /** When the proof was sent, an ISO instant. */
  at: string;
  /** The host side's reason, once it contested the transfer; null otherwise. */
  reason: string | null;
  /** When the host side confirmed or contested, an ISO instant; null while it has not. */
  decidedAt: string | null;
}

/** The longest reason a host gives for a refund, in characters (ADR 36). */
export const MAX_REFUND_REASON = 200;

/** The reason a refund of a stay moved to a lower total carries (ADR 141): it is nobody's, and it is not a cancellation's. */
export const REPRICED_REASON = 'The stay was moved to a lower total after it was paid';

/**
 * One refund of a payment, `amount` in cents, never more than was paid in all (ADR 34, ADR 35, ADR 36). `by` is the account that
 * refunded it, a host or a manager of the listing; null for the refund the cancellation or a lapse owes, which has no reason either.
 * `attempt` counts the requests the provider refused, so that each asking carries its own idempotency key.
 */
export interface PaymentRefund {
  id: string;
  amount: number;
  reason: string | null;
  by: string | null;
  /** The claim whose decision this refund carries out, null for every other refund (ADR 75). Owed once per claim. */
  claimId: string | null;
  status: RefundStatus;
  /** The provider's id of the refund, once it has one. */
  providerRefundId: string | null;
  attempt: number;
  /** When the refund was owed, an ISO instant. */
  at: string;
}

/** A payment as it is stored: one per booking, with the provider payment that is under way, if any. */
export interface PaymentSnapshot {
  id: string;
  bookingId: string;
  travellerId: string;
  /** The listing the booking is at: the account that refunds it is asked of it (ADR 36). Null for a payment opened before that. */
  listingId: string | null;
  /** The host the booking is at, who is paid what the stay earned (ADR 37). Null for a payment opened before that. */
  hostId: string | null;
  /** The first night of the stay, YYYY-MM-DD: the host is paid once it has begun, in UTC (ADR 37). Null as hostId is. */
  checkIn: string | null;
  /** The city the booking's listing is in, or null for a payment opened before cities were kept (ADR 42). */
  city: string | null;
  /** The tourist tax the booking carries for the city, in cents, as the booking said it when it owed the total (ADR 42). */
  touristTax: number;
  /** The card fee the booking passes on to the traveller, in cents: the line of the quote the provider keeps; 0 for a booking without one (feature 90). */
  cardFee: number;
  amount: number;
  /** The currency of the amount, the fee and every refund: the booking's, ISO 4217; `EUR` for a payment opened before currencies (ADR 86). */
  currency: string;
  status: PaymentStatus;
  /** Counts the payments the booking has asked for: a payment that failed is followed by a new one. */
  attempt: number;
  providerPaymentId: string | null;
  payUrl: string | null;
  /** The page the traveller acts on while the payment requires their action (strong authentication); null otherwise. */
  actionUrl: string | null;
  fee: number;
  /** When the payment is due by, an ISO instant, as the booking decided it; null for a payment opened before deadlines (ADR 34). */
  dueBy: string | null;
  /** Whether the booking lapsed: a payment that then succeeds is refunded in full (ADR 34). */
  lapsed: boolean;
  /** Whether the booking was cancelled: its payment, if not paid, is no longer one to make (ADR 72). */
  cancelled: boolean;
  /** Every refund of the payment, oldest first. */
  refunds: PaymentRefund[];
  /**
   * What the booking's cancellation owes back, when it was cancelled while this payment was still under way: owed once the payment
   * succeeds (ADR 35). 0 otherwise.
   */
  cancelledRefund: number;
  /**
   * The stay's total, when the booking was moved to a lower one after this payment was started (ADR 141): the payment under way keeps
   * the amount the provider was asked for, and the difference is owed back once it succeeds. Null otherwise.
   */
  repricedTotal: number | null;
  /** Whether the traveller's bank disputes the payment now: its payout is held while it does (ADR 43). */
  disputed: boolean;
  /** The provider's id of the payment's dispute, open or closed; null while it has none (ADR 43). */
  disputeId: string | null;
  /** How the dispute closed, once it has; null while it is open, or while there is none (ADR 43). */
  disputeOutcome: DisputeOutcome | null;
  /** The proof of a direct transfer the traveller sent, or null while none was (feature 73). */
  transfer: PaymentTransfer | null;
  /**
   * Whether the host's payout is released: Booking said the stay's arrival is settled, confirmed or presumed (ADR 118). A payment made
   * before the arrival-held payout reads released.
   */
  released: boolean;
  /** The claim that holds the host's payout while it is undecided, by its id; null while none does (ADR 118). */
  heldByClaim: string | null;
  version: number;
}

/**
 * What a booking owes, and whether it is paid (ADR 32). It is due from the moment the booking owes its total, until the provider
 * says it is paid. Paying asks the provider for a payment of the amount, once: while that payment is under way, asking again gives
 * the same one. The provider's word moves it, and only its word: a payment that fails is due again. A payment under way may wait
 * for the traveller's action at the bank (ADR 33); it stays so until the provider says it succeeded or failed. The payment holds
 * every refund of what was paid, and refuses one that would make the refunds more than the payment (ADR 36). Each change is a
 * domain event.
 */
export class Payment extends AggregateRoot {
  readonly #bookingId: string;
  readonly #travellerId: string;
  readonly #listingId: string | null;
  readonly #hostId: string | null;
  #checkIn: string | null;
  readonly #city: string | null;
  #touristTax: number;
  #cardFee: number;
  #amount: number;
  #status: PaymentStatus;
  #attempt: number;
  #providerPaymentId: string | null;
  #payUrl: string | null;
  #actionUrl: string | null;
  #fee: number;
  #dueBy: string | null;
  #lapsed: boolean;
  #cancelled: boolean;
  #refunds: PaymentRefund[];
  #currency: string;
  #cancelledRefund: number;
  #repricedTotal: number | null;
  #disputed: boolean;
  #disputeId: string | null;
  #disputeOutcome: DisputeOutcome | null;
  #transfer: PaymentTransfer | null;
  #released: boolean;
  #heldByClaim: string | null;

  private constructor(id: Id, fields: Omit<PaymentSnapshot, 'id' | 'version'>, version: number) {
    super(id, version);
    this.#bookingId = fields.bookingId;
    this.#travellerId = fields.travellerId;
    this.#listingId = fields.listingId;
    this.#hostId = fields.hostId;
    this.#checkIn = fields.checkIn;
    this.#city = fields.city;
    this.#touristTax = fields.touristTax;
    this.#cardFee = fields.cardFee;
    this.#amount = fields.amount;
    this.#currency = fields.currency;
    this.#status = fields.status;
    this.#attempt = fields.attempt;
    this.#providerPaymentId = fields.providerPaymentId;
    this.#payUrl = fields.payUrl;
    this.#actionUrl = fields.actionUrl;
    this.#fee = fields.fee;
    this.#dueBy = fields.dueBy;
    this.#lapsed = fields.lapsed;
    this.#cancelled = fields.cancelled;
    this.#refunds = fields.refunds.map(refund => ({ ...refund }));
    this.#cancelledRefund = fields.cancelledRefund;
    this.#repricedTotal = fields.repricedTotal ?? null;
    this.#disputed = fields.disputed;
    this.#disputeId = fields.disputeId;
    this.#disputeOutcome = fields.disputeOutcome;
    this.#transfer = fields.transfer ? { ...fields.transfer } : null;
    this.#released = fields.released;
    this.#heldByClaim = fields.heldByClaim;
  }

  /**
   * The payment a booking owes its total for: due, with nothing paid and nothing under way, and due by `dueBy`, the moment the
   * booking decided it owes it by (ADR 34). Records `PaymentDue`.
   */
  static due({
    bookingId,
    travellerId,
    listingId,
    hostId = null,
    checkIn = null,
    city = null,
    touristTax = 0,
    cardFee = 0,
    amount,
    currency = 'EUR',
    dueBy,
  }: {
    bookingId: string;
    travellerId: string;
    listingId: string;
    hostId?: string | null;
    checkIn?: string | null;
    city?: string | null;
    touristTax?: number;
    cardFee?: number;
    amount: unknown;
    /** The booking's currency, ISO 4217; the euro when the fact named none (ADR 86). */
    currency?: string;
    dueBy: string;
  }): IResult<Payment> {
    if (!isWholeAmount(amount) || amount <= 0) return Result.fail(new InvalidPaymentAmount(amount));

    const payment = new Payment(
      Id.generate(),
      {
        bookingId,
        travellerId,
        listingId,
        hostId,
        checkIn,
        city,
        touristTax,
        cardFee,
        amount,
        currency,
        status: 'due',
        attempt: 1,
        providerPaymentId: null,
        payUrl: null,
        actionUrl: null,
        fee: 0,
        dueBy,
        lapsed: false,
        cancelled: false,
        refunds: [],
        cancelledRefund: 0,
        repricedTotal: null,
        disputed: false,
        disputeId: null,
        disputeOutcome: null,
        transfer: null,
        released: false,
        heldByClaim: null,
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

  /** The currency of the payment, its fee and its refunds: the booking's (ADR 86). */
  get currency(): string {
    return this.#currency;
  }

  /** Only the booking's traveller pays it. */
  checkPayBy(traveller: string): IResult<undefined> {
    return this.#travellerId === traveller ? Result.ok() : Result.fail(new NotTheTraveller());
  }

  /**
   * Whether the payment may be asked of the provider for the booking whose total Booking states now, `bookingTotal` in cents, or null
   * when Booking states none (ADR 156, amends ADR 141). A move commits the booking's new total before Booking's fact reaches the
   * payment: a payment still due at another amount than that total is refused, never asked at the total the booking no longer shows.
   * Once the move reaches it, the payment follows the new total and is asked for it.
   */
  checkFollows(bookingTotal: number | null): IResult<undefined> {
    if (bookingTotal === null || this.#status !== 'due' || bookingTotal === this.#amount) return Result.ok();
    return Result.fail(new PaymentTotalChanged(bookingTotal, this.#amount));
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
    // A booking cancelled before it was paid owes nothing (ADR 35): it is no longer paid.
    if (this.#status !== 'due' || this.#cancelled) return Result.fail(new PaymentNotDue());
    if (this.transferAwaitsHost) return Result.fail(new PaymentTransferAwaitingHost());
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
   * payment that is not under way is nothing new, and a payment whose amount is not the one it asked for is refused. A booking that
   * lapsed or was cancelled before the money came in owes its refund now (ADR 34, ADR 35).
   */
  receiveSucceeded(answer: { amount: unknown; fee: unknown }, at: Date): IResult<undefined> {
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
    // A stay moved to a lower total while the payment was under way owes the difference back (ADR 141), before what a cancellation owes.
    if (this.#repricedTotal !== null && !this.#lapsed) this.#oweRepriced(at);
    if (!this.#hasSystemRefund() && (this.#lapsed || this.#cancelledRefund > 0)) {
      const owed = this.#lapsed ? this.#remaining() : Math.min(this.#cancelledRefund, this.#refundable());
      if (owed > 0) {
        const refund = this.#owe(owed, null, null, at);
        this.record(
          RefundOwedEvent.set({
            paymentId: this._id.value,
            bookingId: this.#bookingId,
            refundId: refund.id,
            amount: refund.amount,
          }),
        );
      }
    }
    return Result.ok();
  }

  /**
   * The booking lapsed, with nobody acting (ADR 34): it can no longer be paid. A payment already paid is refunded in what is left
   * of it; one not yet paid is marked, so that a payment that succeeds for it later is refunded too. Lapsing twice is nothing new.
   */
  lapse(at: Date): void {
    if (this.#lapsed) return;

    this.#lapsed = true;
    if (this.#status === 'paid' && !this.#hasSystemRefund() && this.#remaining() > 0) {
      const refund = this.#owe(this.#remaining(), null, null, at);
      this.record(
        RefundOwedEvent.set({
          paymentId: this._id.value,
          bookingId: this.#bookingId,
          refundId: refund.id,
          amount: refund.amount,
        }),
      );
    }
  }

  /**
   * The booking was cancelled, and what its cancellation owes back is `refundable`, in cents (ADR 35). A payment already paid owes
   * that back at once; a payment still under way owes it when its success comes; a payment not yet made owes nothing, and so does a
   * cancellation already owed. What is owed is never more than what is left of what was paid. Cancelling again is nothing new.
   */
  cancel(refundable: number, at: Date): void {
    this.#cancelled = true;
    if (this.#hasSystemRefund() || refundable <= 0) return;

    if (this.#status === 'paid') {
      const owed = Math.min(refundable, this.#refundable());
      if (owed > 0) {
        const refund = this.#owe(owed, null, null, at);
        this.record(
          RefundOwedEvent.set({
            paymentId: this._id.value,
            bookingId: this.#bookingId,
            refundId: refund.id,
            amount: refund.amount,
          }),
        );
      }
    } else if (this.#isUnderWay()) {
      this.#cancelledRefund = Math.min(refundable, this.#amount - this.#cardFee);
    }
  }

  /**
   * A host, or a manager of the listing's organisation, refunds part of the paid booking: `amount` in cents, at least 1, with a
   * `reason` of 1 to 200 characters, by `by` (ADR 36). Only a paid payment is refunded, whatever the booking's status; the refunds
   * of the payment, the cancellation's and the host's together, never exceed what was paid, so a refund that would is refused. The
   * refund is owed until the provider takes it. A booking whose payout was opened, owed, asked or paid, is no longer refunded by the
   * host (ADR 140): `payoutOpened` says so, from the payouts. Records `RefundOwed`, and answers the refund's id.
   */
  refundByHost(
    refund: { amount: unknown; reason: unknown; by: string; payoutOpened: boolean },
    at: Date,
  ): IResult<{ id: string }> {
    if (this.#status !== 'paid') return Result.fail(new PaymentNotPaid());
    if (refund.payoutOpened) return Result.fail(new RefundAfterPayout());
    if (!isWholeAmount(refund.amount) || refund.amount < 1) return Result.fail(new InvalidRefundAmount(refund.amount));

    const reason = typeof refund.reason === 'string' ? refund.reason.trim() : '';
    const length = Array.from(reason).length;
    if (length < 1 || length > MAX_REFUND_REASON) return Result.fail(new InvalidRefundReason());
    if (refund.amount > this.#refundable()) return Result.fail(new RefundExceedsPaid(this.#refundable()));

    const owed = this.#owe(refund.amount, refund.by, reason, at);
    this.record(
      RefundOwedEvent.set({
        paymentId: this._id.value,
        bookingId: this.#bookingId,
        refundId: owed.id,
        amount: owed.amount,
      }),
    );
    return Result.ok({ id: owed.id });
  }

  /**
   * A claim the traveller opened is decided for them with `amount` in cents, 1 or more, and a `note` (request 72, ADR 75). Only a
   * payment paid through the provider refunds it: a payment declared paid directly, or not paid, owes nothing, and so does a claim
   * with nothing left to refund. The refund is the amount decided, or what is left of what was paid if that is less, and it is owed
   * until the provider takes it. A claim already refunded is nothing new, so a decision heard twice refunds once. Records
   * `RefundOwed` when it owes one, and answers the refund owed for the claim, or null when nothing is owed.
   */
  refundForClaim(
    claim: { claimId: string; amount: unknown; note: string; by: string },
    at: Date,
  ): IResult<PaymentRefund | null> {
    const known = this.#refunds.find(refund => refund.claimId === claim.claimId);
    if (known) return Result.ok({ ...known });
    if (this.#status !== 'paid') return Result.ok(null);
    if (!isWholeAmount(claim.amount) || claim.amount < 1) return Result.fail(new InvalidRefundAmount(claim.amount));

    const amount = Math.min(claim.amount, this.#refundable());
    if (amount < 1) return Result.ok(null);

    const note = claim.note.trim();
    const owed = this.#owe(amount, claim.by, note === '' ? null : note, at, claim.claimId);
    this.record(
      RefundOwedEvent.set({
        paymentId: this._id.value,
        bookingId: this.#bookingId,
        refundId: owed.id,
        amount: owed.amount,
      }),
    );
    return Result.ok({ ...owed });
  }

  /**
   * The provider accepted the refund owed, for the booking as its reference. The refund is owed until then, and a refund already
   * under way or made is nothing new. A refund of another amount, reference or payment is refused (ADR 34, ADR 35, ADR 36). Records
   * `RefundRequested`: the refund is pending until the provider says it is made.
   */
  requestRefund(
    refundId: string,
    answer: { id: unknown; payment: unknown; amount: unknown; reference: unknown; status: unknown },
  ): IResult<undefined> {
    const refund = this.#refunds.find(r => r.id === refundId);
    if (!refund || refund.status !== 'owed') return Result.ok();
    if (typeof answer.id !== 'string' || answer.id.trim() === '') {
      return Result.fail(new InvalidProviderRefund('no refund id'));
    }
    if (answer.payment !== this.#providerPaymentId) {
      return Result.fail(new InvalidProviderRefund('a refund of another payment'));
    }
    if (answer.amount !== refund.amount) {
      return Result.fail(new InvalidProviderRefund('an amount other than the refund owed'));
    }
    if (answer.reference !== this.#bookingId) {
      return Result.fail(new InvalidProviderRefund('a reference other than the booking'));
    }
    if (answer.status !== 'pending') {
      return Result.fail(new InvalidProviderRefund('a refund that is not pending'));
    }

    refund.status = 'pending';
    refund.providerRefundId = answer.id;
    this.record(
      RefundRequestedEvent.set({
        paymentId: this._id.value,
        bookingId: this.#bookingId,
        refundId: refund.id,
        providerRefundId: answer.id,
        amount: refund.amount,
      }),
    );
    return Result.ok();
  }

  /**
   * The provider says the refund was made: the traveller has their money back. Taken from the provider's word, whether it was
   * asked for here or not. A refund already made, or none of this payment's, is nothing new. Records `RefundSucceeded`.
   * The answer is the amount this refund made now, in cents, or null when it made nothing new: a receipt is issued for that amount only.
   */
  receiveRefundSucceeded(answer: { id?: unknown; payment: unknown; amount: unknown }): IResult<number | null> {
    const refund = this.#refundFor(answer.id, answer.amount, ['owed', 'pending']);
    if (!refund || refund.status === 'refunded') return Result.ok(null);
    if (answer.payment !== this.#providerPaymentId) {
      return Result.fail(new InvalidProviderRefund('a refund of another payment'));
    }
    if (answer.amount !== refund.amount) {
      return Result.fail(new InvalidProviderRefund('an amount other than the refund owed'));
    }

    refund.status = 'refunded';
    if (typeof answer.id === 'string') refund.providerRefundId = answer.id;
    this.record(
      RefundSucceededEvent.set({
        paymentId: this._id.value,
        bookingId: this.#bookingId,
        refundId: refund.id,
        amount: refund.amount,
      }),
    );
    return Result.ok(refund.amount);
  }

  /**
   * The provider refused the refund: it is owed again, and asked again by the next run, under a new key (ADR 34). A refund that is
   * not pending is nothing new. Records `RefundFailed`.
   */
  receiveRefundFailed(answer: { id?: unknown; amount?: unknown }): void {
    const refund = this.#refundFor(answer.id, answer.amount, ['pending']);
    if (!refund || refund.status !== 'pending') return;

    refund.status = 'owed';
    refund.providerRefundId = null;
    refund.attempt += 1;
    this.record(
      RefundFailedEvent.set({
        paymentId: this._id.value,
        bookingId: this.#bookingId,
        refundId: refund.id,
        amount: refund.amount,
      }),
    );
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
   * The provider says the traveller's bank disputes the paid payment (ADR 43): the payment reads disputed, and its payout is held until
   * the dispute closes. A dispute already known is nothing new, open or closed. A dispute on a payment not paid, or with an id or an
   * amount that is not a whole number of cents above zero, is refused. Records `DisputeOpened`.
   */
  openDispute(dispute: { id: unknown; amount: unknown }): IResult<undefined> {
    if (typeof dispute.id !== 'string' || dispute.id.trim() === '') {
      return Result.fail(new InvalidProviderDispute('no dispute id'));
    }
    if (this.#disputeId === dispute.id) return Result.ok();
    if (this.#status !== 'paid')
      return Result.fail(new InvalidProviderDispute('a dispute on a payment that is not paid'));
    if (!isWholeAmount(dispute.amount) || dispute.amount <= 0 || dispute.amount > this.#amount) {
      return Result.fail(new InvalidProviderDispute('an amount that is not a part of the payment'));
    }

    this.#disputed = true;
    this.#disputeId = dispute.id;
    this.#disputeOutcome = null;
    this.record(
      DisputeOpenedEvent.set({
        paymentId: this._id.value,
        bookingId: this.#bookingId,
        disputeId: dispute.id,
        amount: dispute.amount,
      }),
    );
    return Result.ok();
  }

  /**
   * The provider says the dispute closed, `won` or `lost` (ADR 43). A dispute that closed is nothing new. One whose opening was never
   * seen (the provider's events arrived out of order) is opened and closed in turn, so that it is never lost. The outcome is refused
   * if it is neither `won` nor `lost`, and so is an amount that is not a whole number of cents above zero. Records `DisputeOpened`
   * when it had to open the dispute first, and `DisputeClosed`.
   */
  closeDispute(dispute: { id: unknown; amount: unknown; outcome: unknown }): IResult<undefined> {
    if (dispute.outcome !== 'won' && dispute.outcome !== 'lost') {
      return Result.fail(new InvalidProviderDispute('an outcome that is neither won nor lost'));
    }
    if (typeof dispute.id !== 'string' || dispute.id.trim() === '') {
      return Result.fail(new InvalidProviderDispute('no dispute id'));
    }
    if (!isWholeAmount(dispute.amount) || dispute.amount <= 0 || dispute.amount > this.#amount) {
      return Result.fail(new InvalidProviderDispute('an amount that is not a part of the payment'));
    }

    if (this.#disputeId !== dispute.id) {
      const opened = this.openDispute({ id: dispute.id, amount: dispute.amount });
      if (opened.isFailure()) return opened;
    } else if (!this.#disputed) {
      return Result.ok();
    }

    this.#disputed = false;
    this.#disputeOutcome = dispute.outcome;
    this.record(
      DisputeClosedEvent.set({
        paymentId: this._id.value,
        bookingId: this.#bookingId,
        disputeId: dispute.id,
        outcome: dispute.outcome,
        amount: dispute.amount,
      }),
    );
    return Result.ok();
  }

  /**
   * The host says the booking was paid directly, outside Akoste (ADR 40). Only a due payment is declared: one under way, paid,
   * lapsed or cancelled is refused, and one already declared is nothing new. A declared payment is never verified, and the provider never moves it.
   * Records `PaymentDeclared`.
   */
  declarePaid(): IResult<undefined> {
    if (this.#status === 'declared') return Result.ok();
    if (this.#status === 'paid') return Result.fail(new PaymentAlreadyPaid());
    if (this.#lapsed) return Result.fail(new PaymentBookingLapsed());
    if (this.#status !== 'due' || this.#cancelled) return Result.fail(new PaymentNotDue());

    this.#status = 'declared';
    this.record(
      PaymentDeclaredEvent.set({
        paymentId: this._id.value,
        bookingId: this.#bookingId,
        amount: this.#amount,
      }),
    );
    return Result.ok();
  }

  /**
   * The booking's traveller sends a file as proof of a direct transfer, while the payment is due (feature 73). Only the traveller
   * sends one, only one per booking, and only for a due payment of a booking that neither lapsed nor was cancelled; the file is a
   * PDF, a JPEG or a PNG of at most 5 MB, read from its bytes. The proof waits for the host side; the payment stays due. Records
   * `TransferProofSent`, and answers the proof as it is kept.
   */
  sendTransferProof(traveller: string, file: { name: unknown; bytes: Uint8Array }, at: Date): IResult<PaymentTransfer> {
    if (this.#travellerId !== traveller) return Result.fail(new NotTheTraveller());
    if (this.#transfer !== null) return Result.fail(new TransferProofAlreadySent());
    if (this.#status === 'paid') return Result.fail(new PaymentAlreadyPaid());
    if (this.#lapsed) return Result.fail(new PaymentBookingLapsed());
    if (this.#status !== 'due' || this.#cancelled) return Result.fail(new PaymentNotDue());
    const proof = TransferProofFile.create(file.name, file.bytes);
    if (proof.isFailure()) return proof;

    const transfer: PaymentTransfer = {
      proofId: Id.generate().value,
      name: proof.data.name,
      type: proof.data.type,
      size: proof.data.size,
      status: 'proof-sent',
      at: at.toISOString(),
      reason: null,
      decidedAt: null,
    };
    this.#transfer = transfer;
    this.record(
      TransferProofSentEvent.set({
        paymentId: this._id.value,
        bookingId: this.#bookingId,
        proofId: transfer.proofId,
        sentAt: transfer.at,
      }),
    );
    return Result.ok({ ...transfer });
  }

  /**
   * The host side confirms the transfer whose proof waits for it, proof-sent or unconfirmed (feature 73): the payment is declared
   * exactly as a host declares it (ADR 40), never verified, and the transfer reads `confirmed-by-host`. Records `PaymentDeclared` and
   * `TransferConfirmed`.
   */
  confirmTransfer(at: Date): IResult<undefined> {
    if (this.#transfer === null || this.#transfer.status !== 'proof-sent') {
      return Result.fail(new TransferNotAwaitingHost());
    }
    // Declared exactly as a host declares it (ADR 40): a payment paid, lapsed or no longer due is refused.
    if (this.#status === 'paid') return Result.fail(new PaymentAlreadyPaid());
    if (this.#lapsed) return Result.fail(new PaymentBookingLapsed());
    if (this.#status !== 'due' && this.#status !== 'declared') return Result.fail(new PaymentNotDue());
    if (this.#status === 'due' && this.#cancelled) return Result.fail(new PaymentNotDue());

    if (this.#status === 'due') {
      this.#status = 'declared';
      this.record(
        PaymentDeclaredEvent.set({
          paymentId: this._id.value,
          bookingId: this.#bookingId,
          amount: this.#amount,
        }),
      );
    }
    this.#transfer = { ...this.#transfer, status: 'confirmed-by-host', decidedAt: at.toISOString() };
    this.record(
      TransferConfirmedEvent.set({
        paymentId: this._id.value,
        bookingId: this.#bookingId,
        proofId: this.#transfer.proofId,
        confirmedAt: at.toISOString(),
      }),
    );
    return Result.ok();
  }

  /**
   * The host side contests the transfer whose proof waits for it, proof-sent or unconfirmed, with a reason of 1 to 500 characters
   * (feature 73): the transfer reads `contested`, and the payment, which stayed due, is due again under its original dueBy. Records
   * `TransferContested`.
   */
  contestTransfer(reason: unknown, at: Date): IResult<undefined> {
    if (this.#transfer === null || this.#transfer.status !== 'proof-sent') {
      return Result.fail(new TransferNotAwaitingHost());
    }
    if (typeof reason !== 'string') return Result.fail(new InvalidContestReason());
    const length = [...reason.trim()].length;
    if (length < 1 || [...reason].length > MAX_CONTEST_REASON) return Result.fail(new InvalidContestReason());

    this.#transfer = { ...this.#transfer, status: 'contested', reason, decidedAt: at.toISOString() };
    this.record(
      TransferContestedEvent.set({
        paymentId: this._id.value,
        bookingId: this.#bookingId,
        proofId: this.#transfer.proofId,
        reason,
        contestedAt: at.toISOString(),
      }),
    );
    return Result.ok();
  }

  /** Whether a proof of transfer waits for the host side (proof-sent or unconfirmed): the booking is not paid through the provider. */
  get transferAwaitsHost(): boolean {
    return this.#transfer !== null && this.#transfer.status === 'proof-sent';
  }

  /** The proof of transfer the traveller sent, or null while none was (feature 73). */
  get transfer(): PaymentTransfer | null {
    return this.#transfer ? { ...this.#transfer } : null;
  }

  /**
   * The booking's total changed: a payment still due asks for the new total (ADR 32). Booking refuses to move a booking whose payment
   * was started, but it reads that from Payments' read model, so a payment started in between meets the move here (ADR 141): it keeps
   * the amount the provider was asked for, takes the new check-in (the payout waits for it), and a lower total owes the difference
   * back — at once when the payment is paid, once it succeeds while it is under way. A higher total is left as asked: the traveller paid
   * what they were shown. A payment declared paid directly, lapsed or cancelled keeps its amount.
   */
  reprice(
    amount: unknown,
    stay: { checkIn: string; touristTax: number; cardFee?: number },
    at: Date,
  ): IResult<undefined> {
    if (!isWholeAmount(amount) || amount <= 0) return Result.fail(new InvalidPaymentAmount(amount));
    if (this.#status !== 'due') {
      const started = this.#isUnderWay() || this.#status === 'paid';
      if (!started || this.#lapsed || this.#cancelled) return Result.ok();
      this.#checkIn = stay.checkIn;
      this.#repricedTotal = amount < this.#amount ? amount : null;
      if (this.#status === 'paid' && this.#repricedTotal !== null) this.#oweRepriced(at);
      return Result.ok();
    }

    this.#amount = amount;
    this.#checkIn = stay.checkIn;
    this.#touristTax = stay.touristTax;
    this.#cardFee = stay.cardFee ?? 0;
    return Result.ok();
  }

  get id(): string {
    return this._id.value;
  }

  get bookingId(): string {
    return this.#bookingId;
  }

  get travellerId(): string {
    return this.#travellerId;
  }

  /** The listing the booking is at, or null for a payment opened before listings were kept with it (ADR 36). */
  get listingId(): string | null {
    return this.#listingId;
  }

  /** The host the booking is at, or null for a payment opened before hosts were kept with it (ADR 37). */
  get hostId(): string | null {
    return this.#hostId;
  }

  /** The first night of the stay, YYYY-MM-DD, or null for a payment opened before check-ins were kept (ADR 37). */
  get checkIn(): string | null {
    return this.#checkIn;
  }

  /** The city the booking's listing is in, or null for a payment opened before cities were kept (ADR 42). */
  get city(): string | null {
    return this.#city;
  }

  /** The card fee line the booking carries, in cents: the provider keeps it, and it is never refunded (feature 90). 0 without one. */
  get cardFee(): number {
    return this.#cardFee;
  }

  /** The tourist tax the booking carries for the city, in cents: collected for the city, never for the host (ADR 42). */
  get touristTax(): number {
    return this.#touristTax;
  }

  /**
   * What the host is owed for the stay on `day` (YYYY-MM-DD, the UTC date), in cents (ADR 37): what was paid, less the provider's fee,
   * less every refund of the payment, the cancellation's and the host's alike, whether owed, pending or made. Nothing is owed until the
   * payment is paid, the check-in has begun (`day` is the check-in or later) and the payment knows its host; a payment that was
   * refunded in full owes nothing. Zero when nothing is owed.
   */
  hostPayoutOn(day: string): number {
    if (this.#status !== 'paid' || this.#hostId === null || this.#checkIn === null) return 0;
    if (this.#checkIn > day) return 0;
    if (this.payoutHeld) return 0;

    const refunded = this.#refunds.reduce((sum, refund) => sum + refund.amount, 0);
    return Math.max(0, this.#amount - this.#fee - refunded);
  }

  get amount(): number {
    return this.#amount;
  }

  /** Whether the traveller's bank disputes the payment now: true from `dispute.created` until `dispute.closed` (ADR 43). */
  get disputed(): boolean {
    return this.#disputed;
  }

  /** How the payment's dispute closed, or null while it is open or none has been (ADR 43). */
  get disputeOutcome(): DisputeOutcome | null {
    return this.#disputeOutcome;
  }

  /**
   * Whether the host's payout is held for this payment: a dispute is open, or was lost, so that the host is paid nothing more for it.
   * A payout the sweep has not asked for yet is not asked while this holds (ADR 43).
   */
  get payoutHeld(): boolean {
    return this.#disputed || this.#disputeOutcome === 'lost' || this.#heldByClaim !== null;
  }

  /** Whether the host's payout is released: the stay's arrival is settled (ADR 118). */
  get released(): boolean {
    return this.#released;
  }

  /**
   * Booking says the stay's arrival is settled, confirmed by its traveller or presumed (ADR 118): the host's payout is released. The same
   * word again is nothing new. Records `PaymentReleased`.
   */
  release(presumed: boolean, at: Date): void {
    if (this.#released) return;
    this.#released = true;
    this.record(
      PaymentReleasedEvent.set({
        paymentId: this._id.value,
        bookingId: this.#bookingId,
        presumed,
        at: at.toISOString(),
      }),
    );
  }

  /**
   * Support says a claim was opened on the booking (ADR 118): the host's payout is held while it is undecided. The same claim again is
   * nothing new. Records `PaymentHeld`.
   */
  holdForClaim(claimId: string): void {
    if (this.#heldByClaim === claimId) return;
    this.#heldByClaim = claimId;
    this.record(PaymentHeldEvent.set({ paymentId: this._id.value, bookingId: this.#bookingId, claimId }));
  }

  /**
   * Support says a claim was decided (ADR 118): if it is the claim that holds the payout, the hold is lifted. Any other claim, or the
   * same word again, is nothing new. Records `PaymentHoldLifted`.
   */
  liftClaimHold(claimId: string): void {
    if (this.#heldByClaim !== claimId) return;
    this.#heldByClaim = null;
    this.record(PaymentHoldLiftedEvent.set({ paymentId: this._id.value, bookingId: this.#bookingId, claimId }));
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

  /** When the payment is due by, as the booking decided it; null for a payment opened before deadlines were kept (ADR 34). */
  get dueBy(): string | null {
    return this.#dueBy;
  }

  /** Whether the booking was cancelled (ADR 72). */
  get cancelled(): boolean {
    return this.#cancelled;
  }

  /** Whether the booking lapsed: it can no longer be paid (ADR 34). */
  get lapsed(): boolean {
    return this.#lapsed;
  }

  /** Every refund of the payment, oldest first. */
  get refunds(): PaymentRefund[] {
    return this.#refunds.map(refund => ({ ...refund }));
  }

  /** The refunds the provider has yet to be asked for, oldest first. */
  get owedRefunds(): PaymentRefund[] {
    return this.refunds.filter(refund => refund.status === 'owed');
  }

  /** What has been refunded to the traveller so far, in cents: the refunds the provider says were made. */
  get refunded(): number {
    return this.#refunds.reduce((sum, refund) => sum + (refund.status === 'refunded' ? refund.amount : 0), 0);
  }

  /**
   * The key a refund request carries: per refund and per asking, so that a refusal and a new asking are two requests, never one
   * doubled (ADR 34).
   */
  refundIdempotencyKey(refund: PaymentRefund): string {
    return `refund:${refund.id}:${refund.attempt}`;
  }

  /** A payment under way: asked of the provider and not yet decided, whether it waits for the traveller or not. */
  #isUnderWay(): boolean {
    return this.#status === 'pending' || this.#status === 'requires_action';
  }

  /** Whether the booking's cancellation or a lapse already owes a refund: those are owed once, whatever else is refunded. */
  /** A cancellation's or a lapse's refund: owed by nobody, with no reason (ADR 35); the difference of a moved stay carries one. */
  #hasSystemRefund(): boolean {
    return this.#refunds.some(refund => refund.by === null && refund.reason === null);
  }

  /** Owes back what a stay moved to a lower total no longer costs (ADR 141), once, never more than is still refundable. */
  #oweRepriced(at: Date): void {
    const total = this.#repricedTotal;
    this.#repricedTotal = null;
    if (total === null) return;
    const owed = Math.min(this.#amount - total, this.#refundable());
    if (owed <= 0) return;
    const refund = this.#owe(owed, null, REPRICED_REASON, at);
    this.record(
      RefundOwedEvent.set({
        paymentId: this._id.value,
        bookingId: this.#bookingId,
        refundId: refund.id,
        amount: refund.amount,
      }),
    );
  }

  /** What is left of what was paid, in cents: the refunds, owed or made, take their amounts from it. */
  #remaining(): number {
    return this.#amount - this.#refunds.reduce((sum, refund) => sum + refund.amount, 0);
  }

  /**
   * What a refund of the traveller's may still take, in cents: what is left of what was paid, less the card fee line, which the
   * provider keeps (feature 90). A lapse refunds the whole payment instead, the line included (`#remaining`).
   */
  #refundable(): number {
    return Math.max(0, this.#remaining() - this.#cardFee);
  }

  /** What a refund of the traveller's may still take, in cents, as `refundByHost` decides it: read to prepare a refund (ADR 100). */
  get refundable(): number {
    return this.#refundable();
  }

  /**
   * The refund a provider answer is about: the one with the provider's id; else, among the refunds in one of `statuses`, the one
   * for that amount, or else the first of them, so that an answer about another amount is refused rather than taken for nothing.
   * Undefined when no refund of this payment is in those statuses.
   */
  #refundFor(providerRefundId: unknown, amount: unknown, statuses: RefundStatus[]): PaymentRefund | undefined {
    const known =
      typeof providerRefundId === 'string'
        ? this.#refunds.find(refund => refund.providerRefundId === providerRefundId)
        : undefined;
    if (known) return known;

    const candidates = this.#refunds.filter(refund => statuses.includes(refund.status));
    return candidates.find(refund => refund.amount === amount) ?? candidates[0];
  }

  /** Owes a refund of `amount`, in cents, under a new id. The behaviour that owes it records the event. */
  #owe(
    amount: number,
    by: string | null,
    reason: string | null,
    at: Date,
    claimId: string | null = null,
  ): PaymentRefund {
    const refund: PaymentRefund = {
      id: Id.generate().value,
      amount,
      reason,
      by,
      claimId,
      status: 'owed',
      providerRefundId: null,
      attempt: 1,
      at: at.toISOString(),
    };
    this.#refunds.push(refund);
    return refund;
  }

  toSnapshot(): PaymentSnapshot {
    return {
      id: this._id.value,
      bookingId: this.#bookingId,
      travellerId: this.#travellerId,
      listingId: this.#listingId,
      hostId: this.#hostId,
      checkIn: this.#checkIn,
      city: this.#city,
      touristTax: this.#touristTax,
      cardFee: this.#cardFee,
      amount: this.#amount,
      currency: this.#currency,
      status: this.#status,
      attempt: this.#attempt,
      providerPaymentId: this.#providerPaymentId,
      payUrl: this.#payUrl,
      actionUrl: this.#actionUrl,
      fee: this.#fee,
      dueBy: this.#dueBy,
      lapsed: this.#lapsed,
      cancelled: this.#cancelled,
      refunds: this.refunds,
      cancelledRefund: this.#cancelledRefund,
      repricedTotal: this.#repricedTotal,
      disputed: this.#disputed,
      disputeId: this.#disputeId,
      disputeOutcome: this.#disputeOutcome,
      transfer: this.#transfer ? { ...this.#transfer } : null,
      released: this.#released,
      heldByClaim: this.#heldByClaim,
      version: this.version,
    };
  }
}

function isWholeAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}
