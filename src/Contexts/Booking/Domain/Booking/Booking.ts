import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';
import { ListingCaller } from '@SharedKernel/Domain';

import { Quote, VenueTerms } from '@Contexts/Booking/Domain/Quote/Quote';
import {
  HouseRules,
  QuoteLine,
  QuoteNight,
  cardFeeOf,
  touristTaxOf,
  totalOf,
} from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

import {
  BookingCancelledEvent,
  BookingConfirmedEvent,
  BookingLapsedEvent,
  BookingLapseHeldEvent,
  BookingLapseResumedEvent,
  BookingMarkedPaidEvent,
  BookingDatesChangedEvent,
  ArrivalConfirmedEvent,
  ArrivalInstructionsDueEvent,
  PaymentReminderDueEvent,
  ArrivalPresumedEvent,
  PaidBy,
  BookingDeclinedEvent,
  BookingRequestAcceptedEvent,
  BookingRequestedEvent,
  BookingRequestExpiredEvent,
  BookingRequestWithdrawnEvent,
} from './BookingEvents';
import {
  ArrivalAlreadySettled,
  BookingNoLongerCancellable,
  ArrivalNotConfirmable,
  ArrivalNotYet,
  NotTheArrivingTraveller,
  BookingDatesNotChangeable,
  BookingIsPaid,
  BookingLapseHeld,
  BookingNotConfirmed,
  BookingNotLapsable,
  BookingNotRequested,
  BookingPaymentStarted,
  CardNotVerified,
  EventTypeNotTaken,
  IntroductionMissing,
  IntroductionTooLong,
  ListingNoLongerPublished,
  NotABookingParty,
  NotTheBookingHost,
  NotTheBookingTraveller,
  PaymentNotOverdue,
  QuoteExpired,
  QuoteNotTheTravellers,
  RequestExpired,
  RequestNotExpired,
} from './BookingExceptions';
import { BookingHistoryStatus, BookingStatus } from './BookingReadModels';
import { IdempotencyKey } from './IdempotencyKey';
import { ConditionsVersion, ConditionsVersionSnapshot } from './ConditionsVersion';
import { CancelledBy, refundableOf } from './Refund';
import { BookingSource, BookingSourceName } from './BookingSource';

/** What a booking needs of the listing as it is when it is made: plain values, read through Booking's port. */
export interface BookedListing {
  id: string;
  hostId: string;
  /** The city the listing is in, as it is when the booking is made: the tourist tax the stay carries is the city's (ADR 42). */
  city: string;
  status: string;
  /** `instant`, or `request` when the stay waits for the host to accept or decline it. */
  bookingMode: string;
  /** Whether the host hosts for free (the free-hosting storm): the stay is asked for with an introduction. Left out, it is let. */
  free?: boolean;
  /** Whether the host of a free listing asks the traveller for a card verified at the provider, never charged (the free-hosting storm). */
  freeCardRequired?: boolean;
  /**
   * What the listing is as an event venue, when it is one (the event-venues storm): the events it takes and the deposit its host asks,
   * in the listing's currency's minor unit. Null or left out for a home.
   */
  venue?: VenueTerms | null;
}

/**
 * The event a venue was asked for (the event-venues storm): its type, the people it receives and those who sleep, as the quote stated
 * them, and the deposit held on the traveller's card, in the minor unit of the booking's currency (0 for none), as the venue asked it
 * when the request was made.
 */
export interface BookedEvent {
  type: string;
  attendees: number;
  sleepers: number;
  deposit: number;
}

/** The longest introduction a traveller sends with a stay, in characters (the free-hosting storm). */
export const INTRODUCTION_MAX_LENGTH = 2000;

/** How a confirmed booking was cancelled: by whom, when, and what it owes back, in cents. */
export interface Cancellation {
  by: CancelledBy;
  /** When it was cancelled, an ISO instant. */
  at: string;
  refundable: number;
}

/**
 * One change of a booking's state, as its history keeps it: where it became, the account that made it (null when nobody
 * acted: a booking confirmed at once, or a request that ran out), and when it happened, an ISO instant.
 */
export interface BookingChange {
  status: BookingHistoryStatus;
  by: string | null;
  at: string;
}

/** How an arrival was settled: confirmed by its traveller, or presumed by the sweep 24 hours after the arrival time; `at` an ISO instant. */
export interface Arrival {
  how: 'confirmed' | 'presumed';
  at: string;
}

/** An arrival is presumed this long after its arrival time, when nobody confirmed it. */
export const ARRIVAL_PRESUMED_AFTER_MS = 24 * 60 * 60 * 1000;

/**
 * The latest moment the arrival of a stay paid by card is settled, and its payout released, when its traveller reports nothing: its
 * arrival time plus the time after which it is presumed (ADR 118, ADR 121). A confirmation settles it earlier; a claim holds it.
 */
export function arrivalSettledBy(arrivesAt: Date): Date {
  return new Date(arrivesAt.getTime() + ARRIVAL_PRESUMED_AFTER_MS);
}

export interface BookingSnapshot {
  id: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  /** The city the listing was in when the booking was made; null for a booking made before cities were kept (ADR 42). */
  city: string | null;
  /** The currency every amount of the booking is in, ISO 4217: its quote's, kept by a change of dates (ADR 86). */
  currency: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  /** The children among the guests, as the quote the booking was made from states them (feature 91, ADR 90). */
  children: number;
  cancellationPolicy: string;
  /** The house rules the quote showed, kept as they were accepted. */
  houseRules: HouseRules;
  /** The version of the terms the traveller had accepted when booking, or null while none was published (request 98). Never changed. */
  termsVersion: string | null;
  lines: QuoteLine[];
  /** The price of each night of the stay before any discount, as the quote showed them: they add up to the nights line. */
  nightlyPrices: QuoteNight[];
  /** The traveller's key for this booking, or null when they sent none. */
  idempotencyKey: string | null;
  /** When it was made, an ISO instant. */
  madeAt: string;
  /** Where it is as stored: a request past its time still reads as `requested` here until it is expired. */
  status: BookingStatus;
  /** When a request waiting for its host expires, an ISO instant; null for any other booking. */
  expiresAt: string | null;
  /** When Payments said the booking was paid, an ISO instant; null until then. Its status does not change (ADR 32). */
  paidAt: string | null;
  /** How Payments said it was paid: by card through the provider, or directly to the host (ADR 40); null until then. */
  paidBy: PaidBy | null;
  /** When the arrival instructions fell due, the day before the check-in, an ISO instant; null until then (once per booking). */
  arrivalInstructionsDueAt: string | null;
  /** How the arrival was settled, and when: confirmed by the traveller, or presumed 24 hours after the arrival time; null until then. */
  arrival: Arrival | null;
  /**
   * The proof of transfer that holds the booking's lapse while the host side checks it, by the proof's id as Payments announced it;
   * null while nothing holds it (feature 73). A held booking does not lapse; its `dueBy` is kept as it was.
   */
  lapseHeldBy: string | null;
  /**
   * When the payment is due by, an ISO instant: `paymentTtlSeconds` after the booking was confirmed. Null while a request waits
   * for its host, and for a booking made before deadlines were kept (ADR 34).
   */
  dueBy: string | null;
  /**
   * When its traveller was reminded that the payment is close to its deadline, an ISO instant; null or left out until then, and for
   * a booking made before reminders (once per booking, the payment-deadline storm).
   */
  paymentRemindedAt?: string | null;
  /** Set once a confirmed booking is cancelled; null for any other booking. */
  cancellation: Cancellation | null;
  /** Every version of the conditions the booking was under, oldest first: the first is its own (ADR 28). */
  conditions: ConditionsVersionSnapshot[];
  /**
   * What the traveller wrote to introduce themselves to the host, trimmed: asked for a free stay, kept for any stay it came with;
   * null or left out when none was sent (the free-hosting storm).
   */
  introduction?: string | null;
  /**
   * Where the booking came from (the direct-channel storm): a statistic for its host, never shown to the traveller, never a price or
   * a rule; `link` or left out for a booking made before sources were kept.
   */
  source?: BookingSourceName;
  /** The event a venue was asked for; null or left out for a stay at a home (the event-venues storm). */
  event?: BookedEvent | null;
  version: number;
}

/** The status a booking reads as at `at`: a request waiting past its time reads as expired, without anyone acting. */
export function statusAt(status: BookingStatus, expiresAt: string | null, at: Date): BookingStatus {
  if (status === 'requested' && expiresAt !== null && new Date(expiresAt).getTime() <= at.getTime()) return 'expired';
  return status;
}

/**
 * A stay a traveller booked from a quote. At an instant listing it is confirmed at once; at a listing in request mode it
 * is a request that holds its nights until its host accepts or declines it, or until it expires. It keeps what the quote
 * showed — the lines, the total, the policy — and never reads the listing for them again, and the traveller's key, if
 * they sent one, so that the same request sent twice answers the same booking.
 */
export class Booking extends AggregateRoot {
  #snapshot: Omit<BookingSnapshot, 'id' | 'version' | 'conditions'>;
  /** Every version of the conditions, oldest first: the stored ones, and the ones begun since. */
  #conditions: ConditionsVersion[];
  /** The versions begun since the booking was read or made, which the repository stores. */
  #newConditions: ConditionsVersion[] = [];
  /** The changes of state made since the booking was read or made, in the order they happened. */
  #changes: BookingChange[] = [];

  private constructor(
    id: Id,
    snapshot: Omit<BookingSnapshot, 'id' | 'version' | 'conditions'>,
    conditions: ConditionsVersion[],
    version: number,
  ) {
    super(id, version);
    this.#snapshot = snapshot;
    this.#conditions = conditions;
  }

  /**
   * Books a stay from the traveller's own quote, if it is still valid at `at` and the listing is still published. At a
   * listing in request mode it is made as a request, which expires `requestTtlSeconds` after `at`; otherwise it is
   * confirmed at once, and owes its payment by `paymentTtlSeconds` after `at` (ADR 34). Whether every night can still be taken
   * is the calendar's rule, decided in the same transaction. Records the fact of what was made: a request, or a booking
   * confirmed at once.
   */
  static book({
    quote,
    listing,
    traveller,
    idempotencyKey,
    at,
    requestTtlSeconds,
    paymentTtlSeconds,
    termsVersion = null,
    introduction,
    cardVerified = false,
    source = BookingSource.link(),
    eventType,
  }: {
    quote: Quote;
    listing: BookedListing;
    traveller: Id;
    idempotencyKey?: IdempotencyKey;
    at: Date;
    requestTtlSeconds: number;
    paymentTtlSeconds: number;
    termsVersion?: string | null;
    /** What the traveller wrote to introduce themselves: required for a free stay, kept for any (the free-hosting storm). */
    introduction?: unknown;
    /** Whether the traveller verified a card at the provider, never charged: a free stay whose host asks for one needs it. */
    cardVerified?: boolean;
    /** Where the booking came from, kept for its host's figures and nothing else; a link's when none is given (the direct-channel storm). */
    source?: BookingSource;
    /** The event a venue is asked for: one of those it takes (the event-venues storm); ignored at a home. */
    eventType?: unknown;
  }): IResult<Booking> {
    if (!quote.travellerId.equals(traveller)) return Result.fail(new QuoteNotTheTravellers());
    if (quote.validUntil.getTime() <= at.getTime())
      return Result.fail(new QuoteExpired(quote.validUntil.toISOString()));
    if (listing.status !== 'published') return Result.fail(new ListingNoLongerPublished(listing.status));
    const venue = listing.venue ?? null;
    // A venue is asked for an event it takes, with a message to its host (the event-venues storm).
    if (venue && (typeof eventType !== 'string' || !venue.eventTypes.includes(eventType))) {
      return Result.fail(new EventTypeNotTaken(eventType, venue.eventTypes));
    }
    const introduced = introductionOf(introduction, listing.free === true || venue !== null);
    if (introduced.isFailure()) return Result.fail(introduced.error);
    // A venue that asks a deposit is asked for by a traveller whose card the provider verified: the deposit is held on it.
    if (venue && venue.deposit > 0 && !cardVerified) return Result.fail(new CardNotVerified());
    // A free stay whose host asks for it is asked for by a traveller whose card the provider verified, never charged: it keeps out
    // the accounts made to waste a host's nights (the free-hosting storm).
    if (listing.free === true && listing.freeCardRequired === true && !cardVerified) {
      return Result.fail(new CardNotVerified());
    }

    const requested = listing.bookingMode === 'request';
    const expiresAt = requested ? new Date(at.getTime() + requestTtlSeconds * 1000) : null;
    const status: BookingStatus = requested ? 'requested' : 'confirmed';
    // A stay that owes nothing has no payment to wait for, and never lapses unpaid (the free-hosting storm).
    const owed = totalOf(quote.lines) > 0;
    const confirmedDueBy = new Date(at.getTime() + paymentTtlSeconds * 1000).toISOString();
    const dueBy = requested || !owed ? null : confirmedDueBy;

    const booking = new Booking(
      Id.generate(),
      {
        listingId: listing.id,
        travellerId: traveller.value,
        hostId: listing.hostId,
        city: listing.city,
        currency: quote.currency.code,
        checkIn: quote.stay.checkIn,
        checkOut: quote.stay.checkOut,
        guests: quote.stay.guests,
        children: quote.stay.children,
        cancellationPolicy: quote.cancellationPolicy,
        houseRules: quote.houseRules,
        termsVersion,
        lines: quote.lines,
        nightlyPrices: quote.nightlyPrices,
        idempotencyKey: idempotencyKey ? idempotencyKey.value : null,
        madeAt: at.toISOString(),
        status,
        expiresAt: expiresAt ? expiresAt.toISOString() : null,
        paidAt: null,
        paidBy: null,
        arrivalInstructionsDueAt: null,
        arrival: null,
        lapseHeldBy: null,
        dueBy,
        cancellation: null,
        introduction: introduced.data,
        source: source.value,
        event: venue
          ? {
              type: eventType as string,
              attendees: quote.stay.guests,
              sleepers: quote.stay.sleepers,
              deposit: venue.deposit,
            }
          : null,
      },
      [],
      0,
    );
    const stay = {
      bookingId: booking._id.value,
      listingId: listing.id,
      travellerId: traveller.value,
      hostId: listing.hostId,
      checkIn: quote.stay.checkIn,
      checkOut: quote.stay.checkOut,
      city: listing.city,
      touristTax: touristTaxOf(quote.lines),
      cardFee: cardFeeOf(quote.lines),
      currency: quote.currency.code,
      total: booking.total,
    };
    booking.#changes.push({
      status,
      by: requested ? traveller.value : null,
      at: at.toISOString(),
    });
    booking.#begin(traveller.value, at.toISOString());
    if (expiresAt) {
      booking.record(BookingRequestedEvent.set({ ...stay, expiresAt: expiresAt.toISOString() }));
    } else {
      booking.record(BookingConfirmedEvent.set({ ...stay, dueBy: dueBy ?? confirmedDueBy }));
    }
    return Result.ok(booking);
  }

  /** Rebuilds a booking from storage. It records nothing: a stored booking is not a new fact. */
  static fromSnapshot(snapshot: BookingSnapshot): Booking {
    const { id, version, conditions, ...rest } = snapshot;
    return new Booking(
      new Id(id),
      {
        ...rest,
        lines: rest.lines.map(line => ({ ...line })),
        nightlyPrices: rest.nightlyPrices.map(night => ({ ...night })),
        arrival: rest.arrival ? { ...rest.arrival } : null,
        // A source not one of the list is corrupted storage, which throws (the direct-channel storm).
        ...(rest.source === undefined ? {} : { source: BookingSource.fromStored(rest.source).value }),
        event: rest.event ? { ...rest.event } : null,
      },
      conditions.map(condition => new ConditionsVersion(condition)),
      version,
    );
  }

  get id(): string {
    return this._id.value;
  }

  get listingId(): string {
    return this.#snapshot.listingId;
  }

  get travellerId(): string {
    return this.#snapshot.travellerId;
  }

  get guests(): number {
    return this.#snapshot.guests;
  }

  /** The children among the guests: a change of dates keeps them (feature 91). */
  get children(): number {
    return this.#snapshot.children;
  }

  /** The currency every amount of the booking is in: its quote's (ADR 86). */
  get currency(): string {
    return this.#snapshot.currency;
  }

  /** What the stay costs: the sum of the lines it was booked with, in the minor unit of its currency. */
  get total(): number {
    return totalOf(this.#snapshot.lines);
  }

  /** Where the booking is at `at`: a request past its time is expired. */
  statusAt(at: Date): BookingStatus {
    return statusAt(this.#snapshot.status, this.#snapshot.expiresAt, at);
  }

  /** The moment a request waiting for its host expires; null for any other booking. */
  get expiresAt(): Date | null {
    return this.#snapshot.expiresAt ? new Date(this.#snapshot.expiresAt) : null;
  }

  /** The moment the payment is due by; null for a request still waiting for its host (ADR 34). */
  get dueBy(): Date | null {
    return this.#snapshot.dueBy ? new Date(this.#snapshot.dueBy) : null;
  }

  /**
   * The host of the listing accepts a request waiting for them: the booking is confirmed, and owes its payment by
   * `paymentTtlSeconds` after `at` (ADR 34). Refused once it expired.
   */
  accept(by: ListingCaller, at: Date, paymentTtlSeconds: number): IResult<undefined> {
    const waiting = this.waitingFor(by, at);
    if (waiting.isFailure()) return waiting;

    const dueBy = new Date(at.getTime() + paymentTtlSeconds * 1000).toISOString();
    // A stay that owes nothing has no payment to wait for, and never lapses unpaid (the free-hosting storm).
    this.#snapshot = {
      ...this.#snapshot,
      status: 'confirmed',
      expiresAt: null,
      dueBy: this.owesNothing ? null : dueBy,
    };
    this.#changes.push({ status: 'confirmed', by: by.id.value, at: at.toISOString() });
    this.record(
      BookingRequestAcceptedEvent.set({
        bookingId: this._id.value,
        listingId: this.listingId,
        travellerId: this.#snapshot.travellerId,
        hostId: this.#snapshot.hostId,
        checkIn: this.#snapshot.checkIn,
        checkOut: this.#snapshot.checkOut,
        city: this.#snapshot.city,
        touristTax: touristTaxOf(this.#snapshot.lines),
        cardFee: cardFeeOf(this.#snapshot.lines),
        currency: this.#snapshot.currency,
        total: this.total,
        dueBy,
        ...(this.deposit > 0 && { deposit: this.deposit }),
      }),
    );
    return Result.ok();
  }

  /** The event a venue was asked for; null for a stay at a home (the event-venues storm). */
  get event(): BookedEvent | null {
    return this.#snapshot.event ? { ...this.#snapshot.event } : null;
  }

  /** The deposit held on the traveller's card for an event, in the booking's currency's minor unit; 0 for none. */
  get deposit(): number {
    return this.#snapshot.event?.deposit ?? 0;
  }

  /**
   * The sweep lapses a confirmed booking that is not paid once its payment is past its deadline, with nobody acting: its status is
   * `lapsed`, its history gains a step by nobody at the deadline, and its nights are freed by the calendar in the same transaction.
   * It is no longer cancelled, changed or paid (ADR 34). Records `BookingLapsed`.
   */
  lapse(at: Date): IResult<undefined> {
    if (this.#snapshot.status !== 'confirmed') return Result.fail(new BookingNotLapsable(this.#snapshot.status));
    if (this.settled) return Result.fail(new BookingIsPaid());
    if (this.#snapshot.lapseHeldBy !== null) return Result.fail(new BookingLapseHeld(this.#snapshot.lapseHeldBy));

    const dueBy = this.#snapshot.dueBy;
    if (dueBy === null || new Date(dueBy).getTime() > at.getTime()) {
      return Result.fail(new PaymentNotOverdue(dueBy ?? 'no deadline'));
    }

    this.#snapshot = { ...this.#snapshot, status: 'lapsed' };
    // The booking lapsed at its deadline, whenever the sweep got to it: that is when the change happened.
    this.#changes.push({ status: 'lapsed', by: null, at: dueBy });
    this.record(
      BookingLapsedEvent.set({
        bookingId: this._id.value,
        listingId: this.listingId,
        travellerId: this.#snapshot.travellerId,
        hostId: this.#snapshot.hostId,
      }),
    );
    return Result.ok();
  }

  /**
   * The sweep reminds the traveller of a confirmed booking not paid yet that its payment is close to its deadline: once `at` is within
   * `leadSeconds` of `dueBy` and before it, once per booking, by nobody (the payment-deadline storm). A booking whose lapse a proof of
   * transfer holds is not reminded: the traveller paid, and the host side checks it. Records `PaymentReminderDue` and answers true;
   * any other booking changes nothing and answers false.
   */
  remindPayment(at: Date, leadSeconds: number): boolean {
    if (this.#snapshot.status !== 'confirmed' || this.settled) return false;
    if (this.#snapshot.lapseHeldBy !== null || this.#snapshot.paymentRemindedAt) return false;
    const dueBy = this.#snapshot.dueBy;
    if (dueBy === null) return false;
    const left = new Date(dueBy).getTime() - at.getTime();
    if (left <= 0 || left > leadSeconds * 1000) return false;

    this.#snapshot = { ...this.#snapshot, paymentRemindedAt: at.toISOString() };
    this.record(
      PaymentReminderDueEvent.set({
        bookingId: this._id.value,
        listingId: this.listingId,
        travellerId: this.#snapshot.travellerId,
        hostId: this.#snapshot.hostId,
        dueBy,
      }),
    );
    return true;
  }

  /**
   * Payments says the booking was paid, by card or directly to the host. The first time records `BookingMarkedPaid`; the same word
   * again is nothing new. The booking's status does not change: a paid booking is still confirmed (ADR 32). A booking no longer
   * confirmed — lapsed or cancelled before the money came in — is not marked: Payments refunds what it owes back (ADR 34, ADR 35), and
   * nobody is told the stay was paid.
   */
  markPaid(at: Date, method: PaidBy): void {
    if (this.#snapshot.paidAt !== null) return;
    if (this.#snapshot.status !== 'confirmed') return;

    this.#snapshot = { ...this.#snapshot, paidAt: at.toISOString(), paidBy: method };
    this.record(
      BookingMarkedPaidEvent.set({
        bookingId: this._id.value,
        listingId: this.listingId,
        method,
        travellerId: this.#snapshot.travellerId,
        hostId: this.#snapshot.hostId,
        checkIn: this.#snapshot.checkIn,
        checkOut: this.#snapshot.checkOut,
        total: this.total,
        currency: this.#snapshot.currency,
        paidAt: at.toISOString(),
        checkInFrom: this.checkInFrom,
      }),
    );
  }

  /**
   * The arrival instructions of a paid booking fall due, the day before its check-in: the sweep says so once, by nobody, with the
   * listing's instructions as they stand (null when there are none). Records `ArrivalInstructionsDue` and answers true; a booking
   * that is not confirmed, not paid, or whose instructions already fell due changes nothing and answers false.
   */
  dueArrivalInstructions(
    at: Date,
    arrival: { arrivesAt: Date; timeZone: string; instructions: string | null },
  ): boolean {
    if (this.#snapshot.status !== 'confirmed' || !this.settled) return false;
    if (this.#snapshot.arrivalInstructionsDueAt !== null) return false;

    this.#snapshot = { ...this.#snapshot, arrivalInstructionsDueAt: at.toISOString() };
    this.record(
      ArrivalInstructionsDueEvent.set({
        bookingId: this._id.value,
        listingId: this.listingId,
        travellerId: this.#snapshot.travellerId,
        hostId: this.#snapshot.hostId,
        checkIn: this.#snapshot.checkIn,
        arrivesAt: arrival.arrivesAt.toISOString(),
        timeZone: arrival.timeZone,
        instructions: arrival.instructions,
      }),
    );
    return true;
  }

  /**
   * The traveller confirms their arrival, from the check-in day on: from `dayStarts`, when that day begins in the listing's time zone.
   * Only the traveller who made the booking confirms it, only for a confirmed booking that is paid, and only once: an arrival
   * confirmed or presumed is settled.
   */
  confirmArrival(by: Id, at: Date, dayStarts: Date): IResult<undefined> {
    if (this.#snapshot.travellerId !== by.value) return Result.fail(new NotTheArrivingTraveller());
    if (this.#snapshot.status !== 'confirmed' || !this.settled) {
      return Result.fail(new ArrivalNotConfirmable(this.#snapshot.status, this.settled));
    }
    if (this.#snapshot.arrival !== null) return Result.fail(new ArrivalAlreadySettled(this.#snapshot.arrival.how));
    if (at.getTime() < dayStarts.getTime()) return Result.fail(new ArrivalNotYet(this.#snapshot.checkIn));

    this.#snapshot = { ...this.#snapshot, arrival: { how: 'confirmed', at: at.toISOString() } };
    this.record(
      ArrivalConfirmedEvent.set({ bookingId: this._id.value, listingId: this.listingId, at: at.toISOString() }),
    );
    return Result.ok();
  }

  /**
   * Nobody confirmed the arrival of a stay paid by card 24 hours after its arrival time (`arrivesAt`): the sweep presumes it, by
   * nobody. Records `ArrivalPresumed` and answers true; a booking not confirmed, not paid by card, whose arrival is settled, or whose
   * time has not come changes nothing and answers false.
   */
  presumeArrival(at: Date, arrivesAt: Date): boolean {
    if (this.#snapshot.status !== 'confirmed' || this.#snapshot.paidBy !== 'card') return false;
    if (this.#snapshot.arrival !== null) return false;
    if (at.getTime() < arrivesAt.getTime() + ARRIVAL_PRESUMED_AFTER_MS) return false;

    this.#snapshot = { ...this.#snapshot, arrival: { how: 'presumed', at: at.toISOString() } };
    this.record(
      ArrivalPresumedEvent.set({ bookingId: this._id.value, listingId: this.listingId, at: at.toISOString() }),
    );
    return true;
  }

  /** The first night of the stay, YYYY-MM-DD. */
  get checkIn(): string {
    return this.#snapshot.checkIn;
  }

  /** The hour the house rules the traveller accepted let them arrive from, HH:MM. */
  get checkInFrom(): string {
    return this.#snapshot.houseRules.checkInFrom;
  }

  /** How the arrival was settled, or null while it is not. */
  get arrival(): Arrival | null {
    return this.#snapshot.arrival ? { ...this.#snapshot.arrival } : null;
  }

  /**
   * Payments says the traveller sent a proof of transfer: the booking no longer lapses while the host side checks it, and keeps its
   * `dueBy` (feature 73). The first word of a proof records `BookingLapseHeld`; the same word again is nothing new. A booking that is
   * no longer confirmed, or already paid, has no lapse to hold, and nothing changes.
   */
  holdLapse(proofId: string, at: Date): void {
    if (this.#snapshot.lapseHeldBy === proofId) return;
    if (this.#snapshot.status !== 'confirmed' || this.#snapshot.paidAt !== null) return;

    this.#snapshot = { ...this.#snapshot, lapseHeldBy: proofId };
    this.record(
      BookingLapseHeldEvent.set({
        bookingId: this._id.value,
        listingId: this.listingId,
        proofId,
        at: at.toISOString(),
      }),
    );
  }

  /**
   * Payments says the host side contested the proof that held the lapse, or that the payment that held it failed: the booking lapses
   * again under its original `dueBy`, at the next sweep once it has passed (feature 73). Records `BookingLapseResumed`; a word about a proof that does not hold the lapse (the
   * same word again) is nothing new.
   */
  resumeLapse(proofId: string, at: Date): void {
    if (this.#snapshot.lapseHeldBy !== proofId) return;

    this.#snapshot = { ...this.#snapshot, lapseHeldBy: null };
    this.record(
      BookingLapseResumedEvent.set({
        bookingId: this._id.value,
        listingId: this.listingId,
        proofId,
        at: at.toISOString(),
      }),
    );
  }

  /**
   * Payments says the traveller started paying at the provider (ADR 76's hold, for a payment): the booking no longer lapses while
   * the payment is under way, and keeps its `dueBy`, so that money already on its way is never refused for the minutes it takes to
   * arrive. A payment started after the deadline holds nothing: the booking was due already. The hold is the payment's id, released
   * by `resumeLapse` when the provider says it failed; a payment that succeeds marks the booking paid. Records `BookingLapseHeld`.
   */
  holdLapseWhilePaying(paymentId: string, startedAt: Date, at: Date): void {
    const dueBy = this.#snapshot.dueBy;
    if (dueBy === null || startedAt.getTime() > new Date(dueBy).getTime()) return;
    this.holdLapse(paymentId, at);
  }

  /** Whether a proof of transfer, or a payment under way, holds the booking's lapse. */
  get lapseHeld(): boolean {
    return this.#snapshot.lapseHeldBy !== null;
  }

  /** Whether Payments said the booking was paid. */
  get paid(): boolean {
    return this.#snapshot.paidAt !== null;
  }

  /** Whether the stay costs nothing, as a free one does (the free-hosting storm): nobody pays it, and nothing is refunded. */
  get owesNothing(): boolean {
    return this.total <= 0;
  }

  /** Whether nothing more is owed for the stay: Payments said it was paid, or it costs nothing (the free-hosting storm). */
  get settled(): boolean {
    return this.paid || this.owesNothing;
  }

  /** What the traveller wrote to introduce themselves to the host; null when they sent nothing (the free-hosting storm). */
  get introduction(): string | null {
    return this.#snapshot.introduction ?? null;
  }

  /** Where the booking came from, for its host's figures; a link's when it was made before sources were kept (the direct-channel storm). */
  get source(): BookingSourceName {
    return this.#snapshot.source ?? 'link';
  }

  /** The host of the listing declines a request waiting for them: the booking is declined, and its nights are freed. */
  decline(by: ListingCaller, at: Date): IResult<undefined> {
    const waiting = this.waitingFor(by, at);
    if (waiting.isFailure()) return waiting;

    this.#snapshot = { ...this.#snapshot, status: 'declined', expiresAt: null };
    this.#changes.push({ status: 'declined', by: by.id.value, at: at.toISOString() });
    this.record(
      BookingDeclinedEvent.set({ bookingId: this._id.value, listingId: this.listingId, travellerId: this.travellerId }),
    );
    return Result.ok();
  }

  /**
   * A confirmed booking is cancelled, by the traveller who made it or the host of its listing, and once only; never once its
   * arrival is settled, when the host's payout is released (ADR 140): what went wrong is then a claim. What is
   * refundable is decided here, from the booking's own policy and lines, who cancels, and the days before check-in
   * counted from `at`; the refund is owed, never paid. Records `BookingCancelled`; its nights are freed by the calendar,
   * in the same transaction.
   *
   * A request still waiting for its host, cancelled by the traveller who asked for it, is withdrawn instead (the withdraw-a-request
   * storm): it no longer expires, and nothing is refunded, since nothing was owed. It records `BookingRequestWithdrawn`, never
   * `BookingCancelled`; its nights are freed by the calendar, in the same transaction. A request already read as expired at `at` is
   * not waiting any more, and is refused as a cancellation of what is not confirmed. The host, or a manager of its organisation,
   * declines a request rather than cancels it.
   */
  cancel(by: ListingCaller, at: Date): IResult<undefined> {
    const who: CancelledBy | null =
      this.#snapshot.travellerId === by.id.value
        ? 'traveller'
        : this.#snapshot.hostId === by.id.value || by.managesOrganisation
          ? 'host'
          : null;
    if (who === null) return Result.fail(new NotABookingParty());
    if (this.#snapshot.status === 'requested' && who === 'traveller') {
      if (this.statusAt(at) !== 'requested') return Result.fail(new BookingNotConfirmed(this.statusAt(at)));
      this.#snapshot = { ...this.#snapshot, status: 'withdrawn', expiresAt: null };
      this.#changes.push({ status: 'withdrawn', by: by.id.value, at: at.toISOString() });
      this.record(
        BookingRequestWithdrawnEvent.set({
          bookingId: this._id.value,
          listingId: this.listingId,
          travellerId: this.#snapshot.travellerId,
          hostId: this.#snapshot.hostId,
          checkIn: this.#snapshot.checkIn,
          checkOut: this.#snapshot.checkOut,
          withdrawnAt: at.toISOString(),
        }),
      );
      return Result.ok();
    }
    if (this.#snapshot.status !== 'confirmed') return Result.fail(new BookingNotConfirmed(this.#snapshot.status));
    if (this.#snapshot.arrival) return Result.fail(new BookingNoLongerCancellable(this.#snapshot.arrival.how));

    const refundable = refundableOf({
      by: who,
      policy: this.#snapshot.cancellationPolicy,
      checkIn: this.#snapshot.checkIn,
      lines: this.#snapshot.lines,
      at,
    });
    this.#snapshot = {
      ...this.#snapshot,
      status: 'cancelled',
      cancellation: { by: who, at: at.toISOString(), refundable },
    };
    this.#changes.push({ status: 'cancelled', by: by.id.value, at: at.toISOString() });
    this.record(
      BookingCancelledEvent.set({
        bookingId: this._id.value,
        listingId: this.listingId,
        travellerId: this.#snapshot.travellerId,
        hostId: this.#snapshot.hostId,
        checkIn: this.#snapshot.checkIn,
        checkOut: this.#snapshot.checkOut,
        by: who,
        refundable,
        cancelledAt: at.toISOString(),
      }),
    );
    return Result.ok();
  }

  /**
   * The platform cancels a confirmed booking of a host whose account was suspended (request 66). Nobody acts, so the history
   * step names no one. As a host's cancellation, it refunds the whole total. Records `BookingCancelled` by the platform; its
   * nights are freed by the calendar, in the same transaction.
   */
  cancelByPlatform(at: Date): IResult<undefined> {
    if (this.#snapshot.status !== 'confirmed') return Result.fail(new BookingNotConfirmed(this.#snapshot.status));
    if (this.#snapshot.arrival) return Result.fail(new BookingNoLongerCancellable(this.#snapshot.arrival.how));

    const refundable = refundableOf({
      by: 'platform',
      policy: this.#snapshot.cancellationPolicy,
      checkIn: this.#snapshot.checkIn,
      lines: this.#snapshot.lines,
      at,
    });
    this.#snapshot = {
      ...this.#snapshot,
      status: 'cancelled',
      cancellation: { by: 'platform', at: at.toISOString(), refundable },
    };
    this.#changes.push({ status: 'cancelled', by: null, at: at.toISOString() });
    this.record(
      BookingCancelledEvent.set({
        bookingId: this._id.value,
        listingId: this.listingId,
        travellerId: this.#snapshot.travellerId,
        hostId: this.#snapshot.hostId,
        checkIn: this.#snapshot.checkIn,
        checkOut: this.#snapshot.checkOut,
        by: 'platform',
        refundable,
        cancelledAt: at.toISOString(),
      }),
    );
    return Result.ok();
  }

  /**
   * Whether the traveller's dates of this booking may be changed by `by`: only the traveller who made it, and only a
   * confirmed booking. Read before the new stay is priced, so that a refusal of the party or the status says so first.
   */
  checkChangeBy(by: Id): IResult<undefined> {
    if (this.#snapshot.travellerId !== by.value) return Result.fail(new NotTheBookingTraveller());
    if (this.#snapshot.status !== 'confirmed') return Result.fail(new BookingDatesNotChangeable(this.#snapshot.status));
    return Result.ok();
  }

  /**
   * The traveller moves a confirmed booking to other dates: its check-in and check-out are the new stay's, and its lines
   * are the lines that stay was priced at. Its policy, house rules and guests stay its own. The new stay is priced and
   * its nights taken by the caller, the calendar, in the same transaction. Records `BookingDatesChanged`, and a `changed`
   * step of its history made by the traveller.
   */
  changeDates({
    by,
    checkIn,
    checkOut,
    lines,
    nightlyPrices,
    paymentStarted = false,
    at,
  }: {
    by: Id;
    checkIn: string;
    checkOut: string;
    lines: QuoteLine[];
    /** The nights of the new stay, priced as the quote for it showed them. */
    nightlyPrices: QuoteNight[];
    /** Whether Payments has a payment under way for the booking: it keeps its dates while one is, and once it is paid (ADR 32). */
    paymentStarted?: boolean;
    at: Date;
  }): IResult<undefined> {
    const may = this.checkChangeBy(by);
    if (may.isFailure()) return may;
    if (paymentStarted || this.#snapshot.paidAt !== null) return Result.fail(new BookingPaymentStarted());

    this.#snapshot = {
      ...this.#snapshot,
      checkIn,
      checkOut,
      lines: lines.map(line => ({ ...line })),
      nightlyPrices: nightlyPrices.map(night => ({ ...night })),
    };
    this.#begin(by.value, at.toISOString());
    this.#changes.push({ status: 'changed', by: by.value, at: at.toISOString() });
    this.record(
      BookingDatesChangedEvent.set({
        bookingId: this._id.value,
        listingId: this.listingId,
        travellerId: this.#snapshot.travellerId,
        hostId: this.#snapshot.hostId,
        checkIn,
        checkOut,
        touristTax: touristTaxOf(lines),
        cardFee: cardFeeOf(lines),
        currency: this.#snapshot.currency,
        total: this.total,
      }),
    );
    return Result.ok();
  }

  /** The sweep expires a request whose time has passed without a decision. Nobody asks for it, so it names no one. */
  expire(at: Date): IResult<undefined> {
    if (this.#snapshot.status !== 'requested') return Result.fail(new BookingNotRequested(this.#snapshot.status));
    if (this.statusAt(at) !== 'expired') return Result.fail(new RequestNotExpired());

    this.#snapshot = { ...this.#snapshot, status: 'expired' };
    // The request ran out at its expiry, whenever the sweep got to it: that is when the change happened.
    this.#changes.push({ status: 'expired', by: null, at: this.#snapshot.expiresAt as string });
    this.record(
      BookingRequestExpiredEvent.set({
        bookingId: this._id.value,
        listingId: this.listingId,
        travellerId: this.travellerId,
      }),
    );
    return Result.ok();
  }

  /** The changes of state made since the booking was read or made, oldest first, for its history. */
  changes(): BookingChange[] {
    return this.#changes.map(change => ({ ...change }));
  }

  /** The versions of the conditions begun since the booking was read or made, oldest first, for the repository to store. */
  newConditions(): ConditionsVersionSnapshot[] {
    return this.#newConditions.map(condition => condition.toSnapshot());
  }

  toSnapshot(): BookingSnapshot {
    return {
      id: this._id.value,
      ...this.#snapshot,
      lines: this.#snapshot.lines.map(line => ({ ...line })),
      nightlyPrices: this.#snapshot.nightlyPrices.map(night => ({ ...night })),
      cancellation: this.#snapshot.cancellation ? { ...this.#snapshot.cancellation } : null,
      arrival: this.#snapshot.arrival ? { ...this.#snapshot.arrival } : null,
      event: this.#snapshot.event ? { ...this.#snapshot.event } : null,
      conditions: this.#conditions.map(condition => condition.toSnapshot()),
      version: this.version,
    };
  }

  /**
   * Begins a version of the conditions as the booking now stands: the first when it is made, and one more with each
   * change of dates. Called after the booking's own state is set, so the version is what the booking now is.
   */
  #begin(by: string, since: string) {
    const condition = new ConditionsVersion({
      version: this.#conditions.length + 1,
      since,
      by,
      checkIn: this.#snapshot.checkIn,
      checkOut: this.#snapshot.checkOut,
      guests: this.#snapshot.guests,
      lines: this.#snapshot.lines,
      nightlyPrices: this.#snapshot.nightlyPrices,
      cancellationPolicy: this.#snapshot.cancellationPolicy,
      houseRules: this.#snapshot.houseRules,
    });
    this.#conditions.push(condition);
    this.#newConditions.push(condition);
  }

  /** Only the host of the listing decides, and only a request still waiting for its decision, in time. */
  private waitingFor(by: ListingCaller, at: Date): IResult<undefined> {
    if (
      this.#snapshot.travellerId === by.id.value ||
      (this.#snapshot.hostId !== by.id.value && !by.managesOrganisation)
    ) {
      return Result.fail(new NotTheBookingHost());
    }
    if (this.#snapshot.status !== 'requested') return Result.fail(new BookingNotRequested(this.#snapshot.status));
    if (this.statusAt(at) === 'expired') {
      return Result.fail(new RequestExpired(this.#snapshot.expiresAt as string));
    }
    return Result.ok();
  }
}

/**
 * The introduction a stay is asked for with, trimmed: a free stay needs one, of at most 2000 characters; a paid stay keeps one when it
 * is sent, and has none otherwise (the free-hosting storm).
 */
function introductionOf(raw: unknown, required: boolean): IResult<string | null> {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) return required ? Result.fail(new IntroductionMissing()) : Result.ok(null);
  if (text.length > INTRODUCTION_MAX_LENGTH) return Result.fail(new IntroductionTooLong(text.length));
  return Result.ok(text);
}
