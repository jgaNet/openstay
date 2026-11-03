import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  BookingCancelledEvent,
  BookingConfirmedEvent,
  BookingDatesChangedEvent,
  BookingDeclinedEvent,
  BookingFactPayload,
  BookingLapsedEvent,
  BookingMarkedPaidEvent,
  BookingRequestAcceptedEvent,
  BookingRequestedEvent,
  BookingRequestExpiredEvent,
} from '@Contexts/Booking/Domain/Booking/Events/BookingEvents';
import {
  BookingNotConfirmed,
  BookingNotWaiting,
  DatesLockedByPayment,
  ListingNoLongerPublished,
  NotPartyToBooking,
  NotTheHostOfBooking,
  NotTheTravellerOfBooking,
  NotYourQuote,
  QuoteExpired,
  RequestExpired,
} from '@Contexts/Booking/Domain/Booking/BookingExceptions';
import { CancelledBy, refundableOf } from '@Contexts/Booking/Domain/Booking/Refund';
import { HouseRules, Quote, quoteValidAt, QuotedNight, QuoteLine } from '@Contexts/Booking/Domain/Quote/Quote';

/**
 * Where a booking is. `confirmed`: booked at once, or accepted by its host. `requested`: waiting for its host until its
 * `expiresAt`. `declined`: refused by its host. `expired`: nobody decided it in time (ADR 8). `cancelled`: a confirmed booking
 * its traveller or its host cancelled, once (ADR 9). `lapsed`: a confirmed booking its traveller did not pay by its deadline, which
 * gave its nights back with nobody acting (ADR 34).
 */
export type BookingStatus = 'requested' | 'confirmed' | 'declined' | 'expired' | 'cancelled' | 'lapsed';

/** A step of a booking's history: a status it changed to, or `changed`, its dates moved by its traveller (ADR 23). */
export type HistoryStatus = BookingStatus | 'changed';

/** What a cancellation records: who cancelled, when, and what it says is owed back, in cents (ADR 9). */
export interface Cancellation {
  by: CancelledBy;
  at: string;
  refundable: number;
}

/**
 * A refund of a cancelled booking (ADR 9): `owed` until OpenStay has asked the provider, `pending` while it works on it, `refunded` once it
 * says so (ADR 35). The aggregate knows only that it was owed; the rest is Payments' word, read with the payment.
 */
export interface Refund {
  amount: number;
  status: 'owed' | 'pending' | 'refunded';
}

/** What the database holds of a booking, as it was last written. */
export interface BookingSnapshot {
  id: string;
  quoteId: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  nights: number;
  lines: QuoteLine[];
  total: number;
  /** The price of each night of the stay, as the quote (or the change of dates) gave them (feature 44). */
  nightlyPrices: QuotedNight[];
  cancellationPolicy: string;
  houseRules: HouseRules;
  status: BookingStatus;
  expiresAt: string | null;
  cancellation: Cancellation | null;
  refundOwed: boolean;
  /** The provider confirmed the payment of the booking's total (ADR 32). */
  paid: boolean;
  /** When the payment of a confirmed booking is due: `PAYMENT_TTL_SECONDS` after it was confirmed (ADR 34); null while waiting or when unknown. */
  paymentDueBy: string | null;
  idempotencyKey: string | null;
  createdAt: string;
  version: number;
}

/**
 * The facts a booking is decided from, as the handler gathered them: the caller, the quote it books from, the listing's
 * host, whether it is still published, whether its bookings wait for the host (a request), and the key the traveller sent
 * with the request, if any.
 */
export interface BookingRequest {
  travellerId: string;
  quote: Quote;
  listing: { hostId: string; published: boolean; requiresDecision: boolean };
  idempotencyKey: string | null;
}

/**
 * The status a booking shows at `at`: a request whose time is up reads as expired as soon as it is, whether or not anyone
 * has expired it yet (ADR 8). The one rule both the aggregate and the read side answer from.
 */
export function statusShownAt(
  { status, expiresAt }: { status: BookingStatus; expiresAt: string | null },
  at: string,
): BookingStatus {
  return status === 'requested' && expiresAt !== null && Date.parse(at) >= Date.parse(expiresAt) ? 'expired' : status;
}

/**
 * One change of a booking's state, as it happened (ADR 10): the status it changed to, the account that made the change
 * (`null` when nobody did: a booking confirmed at once, or a request that expired), and when it happened.
 */
export interface StatusChange {
  status: HistoryStatus;
  by: string | null;
  at: string;
}

/**
 * The conditions a booking was under from a moment: its stay, its lines, its total, its policy and its house rules, and who
 * brought them and since when (ADR 29). The first version is the booking's own, brought by its traveller when it was made;
 * a change of dates adds one, brought by the traveller who changed them. A version is written once and never changed.
 */
export interface ConditionsVersion {
  since: string;
  by: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: QuoteLine[];
  total: number;
  cancellationPolicy: string;
  houseRules: HouseRules;
}

/**
 * Whether the two parties of a booking may see each other's contact details at this status: once it was confirmed, and not
 * before. A request that is waiting, declined or expired never shows them; a cancelled booking, which was confirmed, still does (ADR 10).
 */
export function contactShared(status: BookingStatus): boolean {
  return status === 'confirmed' || status === 'cancelled' || status === 'lapsed';
}

/** The instant `seconds` after `at`, as ISO 8601. */
function after(at: string, seconds: number): string {
  return new Date(Date.parse(at) + seconds * 1000).toISOString();
}

/**
 * A stay a traveller booked from one of their quotes. It keeps everything the quote showed (its lines, its total and its
 * cancellation policy), whatever the listing says afterwards, and the key the traveller sent with it, so that the same key
 * answers this booking and makes no other (ADR 7).
 *
 * In an instant listing the booking is confirmed at once. In a request listing it is `requested`: it holds its nights until
 * `expiresAt`, and its host accepts or declines it before then (ADR 8). The nights are held by the listing's calendar, in the
 * same transaction: a booking is made only when its calendar gives every night.
 */
export class Booking extends AggregateRoot {
  readonly quoteId: string;
  readonly listingId: string;
  readonly travellerId: string;
  readonly hostId: string;
  readonly guests: number;
  readonly cancellationPolicy: string;
  /** The stay, its lines and its total: a traveller may move them, once confirmed (ADR 23). */
  #checkIn: string;
  #checkOut: string;
  #nights: number;
  #lines: QuoteLine[];
  #total: number;
  /** The price of each night of the stay, before any discount: the quote's, or the new stay's after a change of dates (feature 44). */
  #nightlyPrices: QuotedNight[];
  /** The house rules the quote showed: a booking keeps them whatever the listing says afterwards (ADR 15). */
  readonly houseRules: HouseRules;
  readonly idempotencyKey: string | null;
  readonly createdAt: string;
  #status: BookingStatus;
  #expiresAt: string | null;
  #cancellation: Cancellation | null;
  #refundOwed: boolean;
  /** Whether the provider confirmed the payment of the total: a fact of its own, not a status (ADR 32). */
  #paid: boolean;
  /** When the payment of the booking is due, once it is confirmed (ADR 34). */
  #paymentDueBy: string | null;
  /** The changes of state made since the booking was read, not yet kept by the store (ADR 10). */
  #changes: StatusChange[] = [];
  /** The versions of conditions made since the booking was read, not yet kept by the store (ADR 29). */
  #newConditions: ConditionsVersion[] = [];

  private constructor(state: Omit<BookingSnapshot, 'id'> & { id: Id }) {
    super(state.id, state.version);
    this.quoteId = state.quoteId;
    this.listingId = state.listingId;
    this.travellerId = state.travellerId;
    this.hostId = state.hostId;
    this.#checkIn = state.checkIn;
    this.#checkOut = state.checkOut;
    this.guests = state.guests;
    this.#nights = state.nights;
    this.#lines = state.lines;
    this.#total = state.total;
    this.#nightlyPrices = state.nightlyPrices;
    this.cancellationPolicy = state.cancellationPolicy;
    this.houseRules = state.houseRules;
    this.idempotencyKey = state.idempotencyKey;
    this.createdAt = state.createdAt;
    this.#status = state.status;
    this.#expiresAt = state.expiresAt;
    this.#cancellation = state.cancellation;
    this.#refundOwed = state.refundOwed;
    this.#paid = state.paid;
    this.#paymentDueBy = state.paymentDueBy;
  }

  /**
   * Makes a booking of a quote, or refuses it with the first rule it breaks: the quote is not the caller's, it is no longer
   * valid, or the listing is no longer published. A booking in an instant listing records BookingConfirmed, and a request records
   * BookingRequested: either fact tells the host of a new booking (ADR 8). The time is a parameter with a default; a
   * quote stops being valid at its `validUntil`, and a request at `requestTtlSeconds` after it was made.
   */
  static book({
    request,
    requestTtlSeconds,
    paymentTtlSeconds,
    at = new Date().toISOString(),
  }: {
    request: BookingRequest;
    requestTtlSeconds: number;
    /** How long a confirmed booking has to be paid, from its confirmation (ADR 34). */
    paymentTtlSeconds: number;
    at?: string;
  }): IResult<Booking> {
    const { travellerId, quote, listing, idempotencyKey } = request;

    if (quote.travellerId !== travellerId) return Result.fail(new NotYourQuote());
    if (!quoteValidAt(quote, at)) return Result.fail(new QuoteExpired());
    if (!listing.published) return Result.fail(new ListingNoLongerPublished());

    const waits = listing.requiresDecision;
    const booking = new Booking({
      id: Id.generate(),
      version: 0,
      quoteId: quote._id.value,
      listingId: quote.listingId,
      travellerId,
      hostId: listing.hostId,
      checkIn: quote.checkIn,
      checkOut: quote.checkOut,
      guests: quote.guests,
      nights: quote.nights,
      lines: quote.lines.map(line => ({ ...line })),
      total: quote.total,
      nightlyPrices: quote.nightlyPrices.map(night => ({ ...night })),
      cancellationPolicy: quote.cancellationPolicy,
      houseRules: { ...quote.houseRules },
      status: waits ? 'requested' : 'confirmed',
      expiresAt: waits ? new Date(Date.parse(at) + requestTtlSeconds * 1000).toISOString() : null,
      cancellation: null,
      refundOwed: false,
      paid: false,
      paymentDueBy: waits ? null : after(at, paymentTtlSeconds),
      idempotencyKey,
      createdAt: at,
    });
    booking.changeTo(booking.#status, waits ? travellerId : null, at);
    booking.keepConditions(at, travellerId);
    if (waits) {
      booking.record(
        BookingRequestedEvent.set({ ...booking.fact(), quoteId: booking.quoteId, expiresAt: booking.expiresAt }),
      );
    } else {
      booking.record(
        BookingConfirmedEvent.set({
          ...booking.fact(),
          quoteId: booking.quoteId,
          total: booking.total,
          checkIn: booking.checkIn,
          touristTax: booking.touristTax,
        }),
      );
    }
    return Result.ok(booking);
  }

  /** Rebuilds a booking from storage: records nothing. Corrupted storage is a programming error, not a refusal. */
  static fromSnapshot(snapshot: BookingSnapshot): Booking {
    return new Booking({ ...snapshot, id: new Id(snapshot.id) });
  }

  /** Where the booking is, as it shows at `at`: a request whose time is up reads as expired (ADR 8). */
  statusAt(at: string): BookingStatus {
    return statusShownAt({ status: this.#status, expiresAt: this.#expiresAt }, at);
  }

  get status(): BookingStatus {
    return this.#status;
  }

  get checkIn(): string {
    return this.#checkIn;
  }

  get checkOut(): string {
    return this.#checkOut;
  }

  get nights(): number {
    return this.#nights;
  }

  get lines(): QuoteLine[] {
    return this.#lines;
  }

  get total(): number {
    return this.#total;
  }

  /** The price of each night of the stay, in date order, before any discount (feature 44). */
  get nightlyPrices(): QuotedNight[] {
    return this.#nightlyPrices;
  }

  /** The city's tourist tax the stay's lines include, in cents: the external line, which the host collects (feature 38). */
  get touristTax(): number {
    return this.#lines.filter(line => line.for === 'external').reduce((sum, line) => sum + line.amount, 0);
  }

  /** When a request waiting for its host stops waiting; null once the booking is decided, or was never a request. */
  /** Whether the provider confirmed the payment of the total (ADR 32). */
  get paid(): boolean {
    return this.#paid;
  }

  /** When the payment of this confirmed booking is due, or null while it is waiting for its host, or was never confirmed (ADR 34). */
  get paymentDueBy(): string | null {
    return this.#paymentDueBy;
  }

  get expiresAt(): string | null {
    return this.#expiresAt;
  }

  /** What the cancellation recorded, or null while the booking was not cancelled (ADR 9). */
  get cancellation(): Cancellation | null {
    return this.#cancellation && { ...this.#cancellation };
  }

  /** The refund of a cancelled booking: owed, never refunded, since nothing is paid yet. Null while it is not cancelled (ADR 9). */
  get refund(): Refund | null {
    if (!this.#cancellation || !this.#refundOwed) return null;
    return { amount: this.#cancellation.refundable, status: 'owed' };
  }

  /**
   * A traveller or the host cancels a confirmed booking, once. What is refundable is decided here, from the booking's own
   * policy, lines and check-in, who cancels and the time (ADR 9). The booking is cancelled, and its refund is owed; the
   * calendar frees its nights in the same transaction. Records BookingCancelled.
   */
  cancel({
    actorId,
    actsForHost = false,
    at = new Date().toISOString(),
  }: {
    actorId: string;
    actsForHost?: boolean;
    at?: string;
  }): IResult<unknown> {
    const by: CancelledBy | null =
      actorId === this.travellerId ? 'traveller' : actorId === this.hostId || actsForHost ? 'host' : null;
    if (by === null) return Result.fail(new NotPartyToBooking());
    if (this.#status !== 'confirmed') return Result.fail(new BookingNotConfirmed());

    const refundable = refundableOf({
      lines: this.lines,
      policy: this.cancellationPolicy,
      cancelledBy: by,
      checkIn: this.checkIn,
      at,
    });
    this.#status = 'cancelled';
    this.#expiresAt = null;
    this.#cancellation = { by, at, refundable };
    this.#refundOwed = true;
    this.changeTo('cancelled', actorId, at);
    this.record(BookingCancelledEvent.set({ ...this.fact(), by, at, refundable }));
    return Result.ok();
  }

  /**
   * The traveller moves a confirmed booking to the stay of `quote`, which the handler priced as a quote for those dates would be
   * (ADR 23). The stay, its lines and its total are replaced; its cancellation policy and house rules stay its own. The calendar
   * holds the nights, in the same transaction. Records BookingDatesChanged and a `changed` step in its history, by the traveller;
   * the host is not told again, since the booking is the same booking.
   */
  changeDates({
    actorId,
    quote,
    paymentStarted = false,
    at = new Date().toISOString(),
  }: {
    actorId: string;
    quote: Quote;
    /** Whether a payment of the total is under way at the provider: the handler reads it from Payments (ADR 32). */
    paymentStarted?: boolean;
    at?: string;
  }): IResult<unknown> {
    if (actorId !== this.travellerId) return Result.fail(new NotTheTravellerOfBooking());
    if (this.#status !== 'confirmed') return Result.fail(new BookingNotConfirmed());
    if (this.#paid || paymentStarted) return Result.fail(new DatesLockedByPayment());

    this.#checkIn = quote.checkIn;
    this.#checkOut = quote.checkOut;
    this.#nights = quote.nights;
    this.#lines = quote.lines.map(line => ({ ...line }));
    this.#total = quote.total;
    this.#nightlyPrices = quote.nightlyPrices.map(night => ({ ...night }));
    this.changeTo('changed', actorId, at);
    this.keepConditions(at, actorId);
    this.record(
      BookingDatesChangedEvent.set({
        ...this.fact(),
        checkIn: quote.checkIn,
        checkOut: quote.checkOut,
        total: quote.total,
      }),
    );
    return Result.ok();
  }

  /** The host accepts a request: the booking is confirmed, its nights are taken for good, and its payment is due (ADR 34). */
  accept({
    actorId,
    actsForHost = false,
    paymentTtlSeconds,
    at = new Date().toISOString(),
  }: {
    actorId: string;
    actsForHost?: boolean;
    paymentTtlSeconds: number;
    at?: string;
  }): IResult<unknown> {
    const decidable = this.decidable({ actorId, actsForHost, at });
    if (decidable.isFailure()) return decidable;

    this.#status = 'confirmed';
    this.#expiresAt = null;
    this.#paymentDueBy = after(at, paymentTtlSeconds);
    this.changeTo('confirmed', actorId, at);
    this.record(
      BookingRequestAcceptedEvent.set({
        ...this.fact(),
        total: this.#total,
        checkIn: this.#checkIn,
        touristTax: this.touristTax,
      }),
    );
    return Result.ok();
  }

  /**
   * A confirmed booking nobody paid by its deadline lapses, at the moment the deadline passed (ADR 34): its nights are free again,
   * and its history says so, by nobody. It is no longer cancelled, changed or paid. Records BookingLapsed. A booking whose deadline
   * has not passed, or that is paid, is no change: the sweep asks, and the answer is the same at any time it is asked.
   */
  lapse({ at = new Date().toISOString() }: { at?: string } = {}): IResult<unknown> {
    if (!this.isLapseDue(at)) return Result.ok();

    const dueAt = this.#paymentDueBy as string;
    this.#status = 'lapsed';
    this.changeTo('lapsed', null, dueAt);
    this.record(BookingLapsedEvent.set(this.fact()));
    return Result.ok();
  }

  /** Whether the booking is confirmed, unpaid, and past its payment deadline at `at` (ADR 34). */
  isLapseDue(at: string): boolean {
    return (
      this.#status === 'confirmed' &&
      !this.#paid &&
      this.#paymentDueBy !== null &&
      Date.parse(at) >= Date.parse(this.#paymentDueBy)
    );
  }

  /**
   * The provider confirmed the payment of the total: the booking is paid, once. Its status does not change, and a paid booking
   * stays paid whatever is confirmed again (ADR 32). A booking that lapsed stays lapsed: its payment is refunded (ADR 34).
   */
  markPaid(): IResult<unknown> {
    if (this.#paid) return Result.ok();
    this.#paid = true;
    this.record(BookingMarkedPaidEvent.set(this.fact()));
    return Result.ok();
  }

  /** The host declines a request: the booking is declined, and its nights are released by the calendar. */
  decline({
    actorId,
    actsForHost = false,
    at = new Date().toISOString(),
  }: {
    actorId: string;
    actsForHost?: boolean;
    at?: string;
  }): IResult<unknown> {
    const decidable = this.decidable({ actorId, actsForHost, at });
    if (decidable.isFailure()) return decidable;

    this.#status = 'declined';
    this.#expiresAt = null;
    this.changeTo('declined', actorId, at);
    this.record(BookingDeclinedEvent.set(this.fact()));
    return Result.ok();
  }

  /**
   * Expires a request nobody decided, once its time is up. Records nothing and changes nothing when the request is not yet
   * due, or is not waiting: the sweep may call it on what has since been decided.
   */
  expire({ at = new Date().toISOString() }: { at?: string } = {}): IResult<unknown> {
    if (this.#status !== 'requested' || this.statusAt(at) !== 'expired') return Result.ok();

    // A request expires at the moment its time ran out, not at the moment the sweep noticed (ADR 10).
    const dueAt = this.#expiresAt ?? at;
    this.#status = 'expired';
    this.#expiresAt = null;
    this.changeTo('expired', null, dueAt);
    this.record(BookingRequestExpiredEvent.set(this.fact()));
    return Result.ok();
  }

  /**
   * The changes of state made since the booking was read, oldest first, handed over once: the store keeps them in the transaction
   * of the save that stores the state they describe (ADR 10). Records no domain event.
   */
  pullStatusChanges(): StatusChange[] {
    const changes = this.#changes;
    this.#changes = [];
    return changes;
  }

  /**
   * The versions of conditions made since the booking was read, oldest first, handed over once: the store keeps them in the
   * transaction of the save that makes them, numbered after the versions it holds (ADR 29). Records no domain event.
   */
  pullConditionsVersions(): ConditionsVersion[] {
    const versions = this.#newConditions;
    this.#newConditions = [];
    return versions;
  }

  toSnapshot(): BookingSnapshot {
    return {
      id: this._id.value,
      quoteId: this.quoteId,
      listingId: this.listingId,
      travellerId: this.travellerId,
      hostId: this.hostId,
      checkIn: this.checkIn,
      checkOut: this.checkOut,
      guests: this.guests,
      nights: this.nights,
      lines: this.lines.map(line => ({ ...line })),
      total: this.total,
      nightlyPrices: this.nightlyPrices.map(night => ({ ...night })),
      cancellationPolicy: this.cancellationPolicy,
      houseRules: { ...this.houseRules },
      status: this.#status,
      expiresAt: this.#expiresAt,
      cancellation: this.cancellation,
      refundOwed: this.#refundOwed,
      paid: this.#paid,
      paymentDueBy: this.#paymentDueBy,
      idempotencyKey: this.idempotencyKey,
      createdAt: this.createdAt,
      version: this.version,
    };
  }

  /** Only the host of the listing decides, and only while the request is waiting and its time is not up (ADR 8). */
  /**
   * The host decides a request, or a manager of the listing's organisation on the host's behalf, which the handler reads and
   * says so as `actsForHost` (ADR 28). The traveller does not.
   */
  private decidable({
    actorId,
    actsForHost,
    at,
  }: {
    actorId: string;
    actsForHost: boolean;
    at: string;
  }): IResult<unknown> {
    if (actorId !== this.hostId && !actsForHost) return Result.fail(new NotTheHostOfBooking());
    if (this.statusAt(at) === 'expired') return Result.fail(new RequestExpired());
    if (this.#status !== 'requested') return Result.fail(new BookingNotWaiting());
    return Result.ok();
  }

  /** Keeps the change of state the behaviour made, with the account that made it and when (ADR 10). */
  private changeTo(status: HistoryStatus, by: string | null, at: string): void {
    this.#changes.push({ status, by, at });
  }

  /** Keeps the conditions the booking is under now as a new version, brought by `by` since `since` (ADR 29). */
  private keepConditions(since: string, by: string): void {
    this.#newConditions.push({
      since,
      by,
      checkIn: this.#checkIn,
      checkOut: this.#checkOut,
      guests: this.guests,
      lines: this.#lines.map(line => ({ ...line })),
      total: this.#total,
      cancellationPolicy: this.cancellationPolicy,
      houseRules: { ...this.houseRules },
    });
  }

  private fact(): BookingFactPayload {
    return { bookingId: this._id.value, listingId: this.listingId, travellerId: this.travellerId, hostId: this.hostId };
  }
}
