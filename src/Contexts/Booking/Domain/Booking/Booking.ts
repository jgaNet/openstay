import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import { BookingStatus, statusAt } from '@Contexts/Booking/Domain/Booking/BookingStatus';
import {
  BookingCancelledEvent,
  BookingConfirmedEvent,
  BookingDeclinedEvent,
  BookingMarkedPaidEvent,
  BookingFacts,
  BookingRequestAcceptedEvent,
  BookingRequestedEvent,
  BookingRequestExpiredEvent,
  BookingDatesChangedEvent,
  BookingLapsedEvent,
} from '@Contexts/Booking/Domain/Booking/Events/BookingEvents';
import { CancelledBy, refundableAmount } from '@Contexts/Booking/Domain/Booking/Refund';
import { BookingStep, CHANGED, HistoryStatus } from '@Contexts/Booking/Domain/Booking/BookingHistory';
import { ConditionsVersion, ConditionsVersionSnapshot } from '@Contexts/Booking/Domain/Booking/ConditionsVersion';
import { HouseRules } from '@Contexts/Booking/Domain/HouseRules';
import { isValidAt, NightPrice } from '@Contexts/Booking/Domain/Quote/Quote';
import {
  IdempotencyKeyInvalid,
  ListingNotPublished,
  QuoteExpired,
  BookingNotCancellable,
  RequestExpired,
  RequestNotExpired,
  RequestNotWaiting,
  BookingNotChangeable,
  BookingPaymentStarted,
  BookingNotLapsable,
} from '@Contexts/Booking/Domain/Booking/BookingExceptions';

/** A confirmed booking owes its payment within 3600 seconds of its confirmation, unless the caller says otherwise. */
export const DEFAULT_PAYMENT_TTL_SECONDS = 3600;

/** One named amount of a booking, as the quote showed it: whom it is for and how much, in cents. */
export interface BookingLine {
  label: string;
  for: string;
  amount: number;
}

/** A booking's request: the quote it is made from, the listing's facts as they stand, and the traveller's key. */
export interface BookingRequest {
  quoteId: string;
  listingId: string;
  hostId: string;
  travellerId: string;
  stay: NightRange;
  guests: number;
  lines: BookingLine[];
  /** The price of each night of the stay, in date order, as the quote priced it: the nights the lines' Nights line adds up. */
  nightlyPrices: NightPrice[];
  cancellationPolicy: string;
  houseRules: HouseRules;
  quoteValidUntil: Date;
  listingPublished: boolean;
  idempotencyKey?: string;
  /** How long a booking confirmed at once owes its payment for, in seconds from its confirmation. */
  paymentTtlSeconds?: number;
  /** The moment the booking is made; the validity of the quote is judged at it. */
  at?: Date;
}

/** A booking asked in request mode: the same facts, and how long its host has to decide, in seconds. */
export interface BookingRequestedRequest extends BookingRequest {
  ttlSeconds: number;
}

/** A booking as it is stored: plain values, the version it was read at, and its key when the traveller sent one. */
export interface BookingSnapshot {
  id: string;
  quoteId: string;
  listingId: string;
  hostId: string;
  travellerId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: BookingLine[];
  /** The price of each night of the stay, in date order, as its current stay was priced. */
  nightlyPrices: { date: string; price: number }[];
  total: number;
  cancellationPolicy: string;
  houseRules: HouseRules;
  idempotencyKey?: string;
  status: BookingStatus;
  expiresAt?: string;
  cancelledBy?: CancelledBy;
  cancelledAt?: string;
  refundable?: number;
  /** The moment the booking's payment was made, once the provider said so; absent until then. */
  paidAt?: string;
  /** The moment its payment is due by, set when it is confirmed; absent for a booking not confirmed yet. */
  paymentDueBy?: string;
  createdAt: string;
  /** Every change of the booking's state, oldest first, each with who made it (null for nobody) and when. */
  history: { status: HistoryStatus; by: string | null; at: string }[];
  /** Every version of the conditions the booking was under, oldest first; the first is the booking's own. */
  conditions: ConditionsVersionSnapshot[];
  version: number;
}

/** A cancelled booking's cancellation: who cancelled it, when, and what is owed back, in cents. */
export interface BookingCancellation {
  by: CancelledBy;
  at: Date;
  refundable: number;
}

/**
 * A stay a traveller booked from a valid quote. It keeps everything the quote showed: the lines, the total and the
 * cancellation policy, whatever the listing says afterwards. A booking made at once is confirmed; a booking made in
 * request mode waits for its host, holding its nights until the host accepts or declines it, or until it expires
 * (docs/adr/0007-requests-and-the-nights-they-hold.md). Its nights are taken and released by the listing's calendar in
 * the same write; the booking itself never looks at them.
 */
export class Booking extends AggregateRoot {
  readonly #quoteId: string;
  readonly #listingId: string;
  readonly #hostId: string;
  readonly #travellerId: string;
  #stay: NightRange;
  readonly #guests: number;
  #lines: BookingLine[];
  #nightlyPrices: NightPrice[];
  readonly #cancellationPolicy: string;
  readonly #houseRules: HouseRules;
  readonly #idempotencyKey?: string;
  readonly #createdAt: Date;
  readonly #expiresAt?: Date;
  readonly #history: BookingStep[];
  readonly #conditions: ConditionsVersion[];
  #cancellation?: BookingCancellation;
  #paidAt?: Date;
  #paymentDueBy?: Date;
  #status: BookingStatus;

  private constructor(fields: {
    id: Id;
    version: number;
    quoteId: string;
    listingId: string;
    hostId: string;
    travellerId: string;
    stay: NightRange;
    guests: number;
    lines: BookingLine[];
    nightlyPrices: NightPrice[];
    cancellationPolicy: string;
    houseRules: HouseRules;
    idempotencyKey?: string;
    status: BookingStatus;
    expiresAt?: Date;
    cancellation?: BookingCancellation;
    paidAt?: Date;
    paymentDueBy?: Date;
    createdAt: Date;
    history: BookingStep[];
    conditions: ConditionsVersion[];
  }) {
    super(fields.id, fields.version);
    this.#quoteId = fields.quoteId;
    this.#listingId = fields.listingId;
    this.#hostId = fields.hostId;
    this.#travellerId = fields.travellerId;
    this.#stay = fields.stay;
    this.#guests = fields.guests;
    this.#lines = fields.lines;
    this.#nightlyPrices = fields.nightlyPrices;
    this.#cancellationPolicy = fields.cancellationPolicy;
    this.#houseRules = fields.houseRules;
    this.#idempotencyKey = fields.idempotencyKey;
    this.#status = fields.status;
    this.#expiresAt = fields.expiresAt;
    this.#cancellation = fields.cancellation;
    this.#paidAt = fields.paidAt;
    this.#paymentDueBy = fields.paymentDueBy;
    this.#createdAt = fields.createdAt;
    this.#history = fields.history;
    this.#conditions = fields.conditions;
  }

  /**
   * Confirms a booking of a valid quote at once: the listing is published, the key (when sent) is usable, and the quote
   * has not stopped being valid at `at`. Its Id is generated here, and its confirmation is recorded.
   */
  static confirm({
    at = new Date(),
    paymentTtlSeconds = DEFAULT_PAYMENT_TTL_SECONDS,
    ...request
  }: BookingRequest): IResult<Booking> {
    const bookable = Booking.bookable(request, at);
    if (bookable.isFailure()) return bookable;

    const booking = Booking.fresh(request, at, BookingStatus.CONFIRMED, undefined);
    booking.#paymentDueBy = dueByFrom(at, paymentTtlSeconds);
    booking.record(
      BookingConfirmedEvent.set({
        ...booking.facts(),
        quoteId: request.quoteId,
        total: booking.totalAmount(),
        touristTax: booking.touristTaxAmount(),
      }),
    );
    return Result.ok(booking);
  }

  /**
   * Asks for a booking of a valid quote in request mode: the same checks as `confirm()`, and a request that waits for
   * its host until `ttlSeconds` after `at`. Its Id is generated here, and the request is recorded.
   */
  static request({ at = new Date(), ttlSeconds, ...request }: BookingRequestedRequest): IResult<Booking> {
    const bookable = Booking.bookable(request, at);
    if (bookable.isFailure()) return bookable;

    const expiresAt = new Date(at.getTime() + ttlSeconds * 1000);
    const booking = Booking.fresh(request, at, BookingStatus.REQUESTED, expiresAt);
    booking.record(
      BookingRequestedEvent.set({ ...booking.facts(), quoteId: request.quoteId, expiresAt: expiresAt.toISOString() }),
    );
    return Result.ok(booking);
  }

  /** Rebuilds a booking from storage. Records nothing; corrupted storage is a programming error, so it throws. */
  static fromSnapshot(snapshot: BookingSnapshot): Booking {
    const stay = NightRange.from({ from: snapshot.checkIn, to: snapshot.checkOut });
    if (stay.isFailure()) throw stay.error;

    return new Booking({
      id: new Id(snapshot.id),
      version: snapshot.version,
      quoteId: snapshot.quoteId,
      listingId: snapshot.listingId,
      hostId: snapshot.hostId,
      travellerId: snapshot.travellerId,
      stay: stay.data,
      guests: snapshot.guests,
      lines: snapshot.lines,
      nightlyPrices: snapshot.nightlyPrices.map(price => ({ night: price.date, nightlyPrice: price.price })),
      cancellationPolicy: snapshot.cancellationPolicy,
      houseRules: { ...snapshot.houseRules },
      idempotencyKey: snapshot.idempotencyKey,
      status: snapshot.status,
      expiresAt: snapshot.expiresAt ? new Date(snapshot.expiresAt) : undefined,
      cancellation:
        snapshot.cancelledBy !== undefined && snapshot.cancelledAt !== undefined && snapshot.refundable !== undefined
          ? { by: snapshot.cancelledBy, at: new Date(snapshot.cancelledAt), refundable: snapshot.refundable }
          : undefined,
      paidAt: snapshot.paidAt ? new Date(snapshot.paidAt) : undefined,
      paymentDueBy: snapshot.paymentDueBy ? new Date(snapshot.paymentDueBy) : undefined,
      createdAt: new Date(snapshot.createdAt),
      history: snapshot.history.map(step => ({ status: step.status, by: step.by, at: new Date(step.at) })),
      conditions: snapshot.conditions.map(version => {
        const stay = NightRange.from({ from: version.checkIn, to: version.checkOut });
        if (stay.isFailure()) throw stay.error;
        return {
          since: new Date(version.since),
          by: version.by,
          stay: stay.data,
          guests: version.guests,
          lines: version.lines.map(line => ({ ...line })),
          cancellationPolicy: version.cancellationPolicy,
          houseRules: { ...version.houseRules },
        };
      }),
    });
  }

  toSnapshot(): BookingSnapshot {
    return {
      id: this.id.value,
      quoteId: this.#quoteId,
      listingId: this.#listingId,
      hostId: this.#hostId,
      travellerId: this.#travellerId,
      checkIn: this.#stay.from,
      checkOut: this.#stay.to,
      guests: this.#guests,
      lines: this.#lines.map(line => ({ ...line })),
      nightlyPrices: this.#nightlyPrices.map(price => ({ date: price.night, price: price.nightlyPrice })),
      total: this.#lines.reduce((sum, line) => sum + line.amount, 0),
      cancellationPolicy: this.#cancellationPolicy,
      houseRules: { ...this.#houseRules },
      idempotencyKey: this.#idempotencyKey,
      status: this.#status,
      expiresAt: this.#expiresAt?.toISOString(),
      cancelledBy: this.#cancellation?.by,
      cancelledAt: this.#cancellation?.at.toISOString(),
      refundable: this.#cancellation?.refundable,
      paidAt: this.#paidAt?.toISOString(),
      paymentDueBy: this.#paymentDueBy?.toISOString(),
      createdAt: this.#createdAt.toISOString(),
      history: this.#history.map(step => ({ status: step.status, by: step.by, at: step.at.toISOString() })),
      conditions: this.#conditions.map(version => ({
        since: version.since.toISOString(),
        by: version.by,
        checkIn: version.stay.from,
        checkOut: version.stay.to,
        guests: version.guests,
        lines: version.lines.map(line => ({ ...line })),
        cancellationPolicy: version.cancellationPolicy,
        houseRules: { ...version.houseRules },
      })),
      version: this.version,
    };
  }

  /**
   * The host accepts a request while it waits: the booking is confirmed, and `BookingRequestAccepted` is recorded.
   * A request whose time has passed is refused as expired; one already decided is refused as not waiting.
   */
  accept(at: Date = new Date(), paymentTtlSeconds: number = DEFAULT_PAYMENT_TTL_SECONDS): IResult {
    const waiting = this.waiting(at);
    if (waiting.isFailure()) return waiting;

    this.#status = BookingStatus.CONFIRMED;
    this.#paymentDueBy = dueByFrom(at, paymentTtlSeconds);
    this.#history.push({ status: BookingStatus.CONFIRMED, by: this.#hostId, at });
    this.record(
      BookingRequestAcceptedEvent.set({
        ...this.facts(),
        total: this.totalAmount(),
        touristTax: this.touristTaxAmount(),
      }),
    );
    return Result.ok();
  }

  /** The host declines a request while it waits: its nights are to be released with it, and `BookingDeclined` is recorded. */
  decline(at: Date = new Date()): IResult {
    const waiting = this.waiting(at);
    if (waiting.isFailure()) return waiting;

    this.#status = BookingStatus.DECLINED;
    this.#history.push({ status: BookingStatus.DECLINED, by: this.#hostId, at });
    this.record(BookingDeclinedEvent.set(this.facts()));
    return Result.ok();
  }

  /**
   * A request whose time has passed is expired, and `BookingRequestExpired` is recorded. Nothing else expires: a request
   * that is still in time, or one already decided, is refused.
   */
  expire(at: Date = new Date()): IResult {
    if (this.#status !== BookingStatus.REQUESTED) {
      return Result.fail(new RequestNotWaiting({ bookingId: this.id.value, status: this.#status }));
    }
    if (statusAt(this.#status, this.#expiresAt, at) !== BookingStatus.EXPIRED) {
      return Result.fail(new RequestNotExpired({ bookingId: this.id.value }));
    }

    this.#status = BookingStatus.EXPIRED;
    // Nobody acted: the request expired at its time, which is the moment the history records.
    this.#history.push({ status: BookingStatus.EXPIRED, by: null, at: this.#expiresAt ?? at });
    this.record(BookingRequestExpiredEvent.set(this.facts()));
    return Result.ok();
  }

  /**
   * Cancels a confirmed booking, once: it reads as cancelled, with who cancelled it, when, and what is owed back under its
   * own policy (see `refundableAmount`), and `BookingCancelled` is recorded. Nothing is refunded here: the refund stays owed.
   */
  cancel(by: CancelledBy, at: Date = new Date()): IResult {
    if (this.#status !== BookingStatus.CONFIRMED) {
      return Result.fail(new BookingNotCancellable({ bookingId: this.id.value, status: this.#status }));
    }

    const refundable = refundableAmount({
      lines: this.#lines,
      checkIn: this.#stay.from,
      policy: this.#cancellationPolicy,
      by,
      at,
    });
    this.#status = BookingStatus.CANCELLED;
    this.#cancellation = { by, at, refundable };
    this.#history.push({
      status: BookingStatus.CANCELLED,
      by: by === CancelledBy.HOST ? this.#hostId : this.#travellerId,
      at,
    });
    this.record(BookingCancelledEvent.set({ ...this.facts(), by, refundable, refundableTax: this.touristTaxAmount() }));
    return Result.ok();
  }

  /**
   * Whether the dates of this booking may change at all: only a confirmed one may. The traveller asks, and the terms of the
   * new stay are read, only after this has passed.
   */
  canChangeDates(): IResult {
    if (this.#status !== BookingStatus.CONFIRMED) {
      return Result.fail(new BookingNotChangeable({ bookingId: this.id.value, status: this.#status }));
    }
    if (this.#paidAt) {
      return Result.fail(new BookingPaymentStarted({ bookingId: this.id.value, paymentStatus: 'paid' }));
    }
    return Result.ok();
  }

  /**
   * The provider said the booking's payment succeeded: the booking is paid, and `BookingMarkedPaid` is recorded, once. A
   * booking paid already is left as it is, and so is one that lapsed (a payment that late is refunded, not kept); its status does not change, since the payment is not the booking's status.
   */
  markPaid(at: Date = new Date()): IResult {
    if (this.#paidAt || this.#status === BookingStatus.LAPSED) return Result.ok();

    this.#paidAt = at;
    this.record(BookingMarkedPaidEvent.set({ ...this.facts(), paidAt: at.toISOString() }));
    return Result.ok();
  }

  /**
   * A confirmed booking not paid by its deadline lapses, with nobody acting: it is no longer confirmed, its nights are to be
   * released with it, and `BookingLapsed` is recorded. The history says it lapsed at its deadline. A booking that is paid,
   * not confirmed, or still in time is refused.
   */
  lapse(at: Date = new Date()): IResult {
    const due = this.#paymentDueBy;
    if (this.#status !== BookingStatus.CONFIRMED || this.#paidAt || due === undefined || at.getTime() < due.getTime()) {
      return Result.fail(new BookingNotLapsable({ bookingId: this.id.value, status: this.#status }));
    }

    this.#status = BookingStatus.LAPSED;
    this.#history.push({ status: BookingStatus.LAPSED, by: null, at: due });
    this.record(BookingLapsedEvent.set({ ...this.facts(), dueBy: due.toISOString() }));
    return Result.ok();
  }

  /**
   * Moves a confirmed booking to a new stay, priced by the caller as a quote for it would be: the stay and the lines are
   * replaced, and the cancellation policy and the house rules stay its own. The booking stays confirmed, and records a
   * `changed` step of its history, made by its traveller, and `BookingDatesChanged`. Its nights are changed by the
   * listing's calendar in the same write.
   */
  changeDates(
    { stay, lines, nightlyPrices }: { stay: NightRange; lines: BookingLine[]; nightlyPrices: NightPrice[] },
    at: Date = new Date(),
  ): IResult {
    const changeable = this.canChangeDates();
    if (changeable.isFailure()) return changeable;

    const previous = this.#stay;
    this.#stay = stay;
    this.#lines = lines.map(line => ({ ...line }));
    this.#nightlyPrices = nightlyPrices.map(price => ({ ...price }));
    this.#history.push({ status: CHANGED, by: this.#travellerId, at });
    this.#conditions.push(this.currentConditions(at, this.#travellerId));
    this.record(
      BookingDatesChangedEvent.set({
        ...this.facts(),
        previousCheckIn: previous.from,
        previousCheckOut: previous.to,
      }),
    );
    return Result.ok();
  }

  /** What the booking owes, in cents: the sum of the lines its quote showed. */
  totalAmount(): number {
    return this.#lines.reduce((sum, line) => sum + line.amount, 0);
  }

  /** The tourist tax in it, in cents: the quote's external line, which the city asks for and no host keeps. */
  touristTaxAmount(): number {
    return this.#lines.filter(line => line.for === 'external').reduce((sum, line) => sum + line.amount, 0);
  }

  /** The status this booking reads as at `at`: a request past its time is expired, whether or not that is recorded. */
  statusAt(at: Date = new Date()): BookingStatus {
    return statusAt(this.#status, this.#expiresAt, at);
  }

  get id(): Id {
    return this._id;
  }

  get travellerId(): string {
    return this.#travellerId;
  }

  get hostId(): string {
    return this.#hostId;
  }

  get listingId(): string {
    return this.#listingId;
  }

  get stay(): NightRange {
    return this.#stay;
  }

  get guests(): number {
    return this.#guests;
  }

  /** The status as it is recorded, which a request past its time may still read as waiting until it is expired. */
  get status(): BookingStatus {
    return this.#status;
  }

  get expiresAt(): Date | undefined {
    return this.#expiresAt;
  }

  /** Who cancelled the booking, when, and what is owed back; undefined while the booking is not cancelled. */
  get cancellation(): BookingCancellation | undefined {
    return this.#cancellation;
  }

  /** Every change of the booking's state recorded so far, oldest first (docs/adr/0009-the-booking-history-and-contact-details.md). */
  get history(): BookingStep[] {
    return this.#history.map(step => ({ ...step }));
  }

  /** Every version of the conditions the booking was under, oldest first; the first is the booking's own (docs/adr/0026). */
  get conditions(): ConditionsVersion[] {
    return this.#conditions.map(version => ({
      ...version,
      lines: version.lines.map(line => ({ ...line })),
      houseRules: { ...version.houseRules },
    }));
  }

  /** The conditions the booking is under now, as a version of its own: the stay, its lines and its terms as they stand. */
  private currentConditions(since: Date, by: string): ConditionsVersion {
    return {
      since,
      by,
      stay: this.#stay,
      guests: this.#guests,
      lines: this.#lines.map(line => ({ ...line })),
      cancellationPolicy: this.#cancellationPolicy,
      houseRules: { ...this.#houseRules },
    };
  }

  /** A request is accepted or declined only while it waits: an expired one is refused as expired, a decided one as not waiting. */
  private waiting(at: Date): IResult {
    const status = statusAt(this.#status, this.#expiresAt, at);
    if (status === BookingStatus.EXPIRED) {
      return Result.fail(new RequestExpired({ bookingId: this.id.value, expiresAt: this.#expiresAt?.toISOString() }));
    }
    if (status !== BookingStatus.REQUESTED) {
      return Result.fail(new RequestNotWaiting({ bookingId: this.id.value, status }));
    }
    return Result.ok();
  }

  private facts(): BookingFacts {
    return {
      bookingId: this.id.value,
      listingId: this.#listingId,
      hostId: this.#hostId,
      travellerId: this.#travellerId,
      checkIn: this.#stay.from,
      checkOut: this.#stay.to,
    };
  }

  /** The checks a booking of a quote passes whatever its mode: a published listing, a usable key, a quote still valid at `at`. */
  private static bookable(request: BookingRequest, at: Date): IResult {
    const { quoteId, listingId, quoteValidUntil, listingPublished, idempotencyKey } = request;

    if (!listingPublished) return Result.fail(new ListingNotPublished({ listingId }));
    if (idempotencyKey !== undefined && !isUsableKey(idempotencyKey)) {
      return Result.fail(new IdempotencyKeyInvalid({ length: idempotencyKey.length }));
    }
    if (!isValidAt(quoteValidUntil, at)) {
      return Result.fail(new QuoteExpired({ quoteId, validUntil: quoteValidUntil.toISOString() }));
    }
    return Result.ok();
  }

  private static fresh(request: BookingRequest, at: Date, status: BookingStatus, expiresAt: Date | undefined): Booking {
    const {
      quoteId,
      listingId,
      hostId,
      travellerId,
      stay,
      guests,
      lines,
      nightlyPrices,
      cancellationPolicy,
      houseRules,
      idempotencyKey,
    } = request;
    // A request is made by its traveller; a booking confirmed at once is made by nobody.
    const madeBy = status === BookingStatus.REQUESTED ? travellerId : null;
    const booking = new Booking({
      history: [{ status, by: madeBy, at }],
      conditions: [],
      id: Id.generate(),
      version: 0,
      quoteId,
      listingId,
      hostId,
      travellerId,
      stay,
      guests,
      lines: lines.map(line => ({ ...line })),
      nightlyPrices: nightlyPrices.map(price => ({ ...price })),
      cancellationPolicy,
      houseRules: { ...houseRules },
      idempotencyKey,
      status,
      expiresAt,
      createdAt: at,
    });
    // The first version of the conditions is the booking's own, brought in by its traveller when it is made.
    booking.#conditions.push(booking.currentConditions(at, travellerId));
    return booking;
  }
}

function dueByFrom(at: Date, ttlSeconds: number): Date {
  return new Date(at.getTime() + ttlSeconds * 1000);
}

function isUsableKey(key: string): boolean {
  return key.trim().length > 0 && key.length <= 255;
}
