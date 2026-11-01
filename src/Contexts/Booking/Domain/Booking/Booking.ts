import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  BookingConfirmedEvent,
  BookingDeclinedEvent,
  BookingFactPayload,
  BookingRequestAcceptedEvent,
  BookingRequestedEvent,
  BookingRequestExpiredEvent,
} from '@Contexts/Booking/Domain/Booking/Events/BookingEvents';
import {
  BookingNotWaiting,
  ListingNoLongerPublished,
  NotTheHostOfBooking,
  NotYourQuote,
  QuoteExpired,
  RequestExpired,
} from '@Contexts/Booking/Domain/Booking/BookingExceptions';
import { Quote, QuoteLine } from '@Contexts/Booking/Domain/Quote/Quote';

/**
 * Where a booking is. `confirmed`: booked at once, or accepted by its host. `requested`: waiting for its host until its
 * `expiresAt`. `declined`: refused by its host. `expired`: nobody decided it in time (ADR 8).
 */
export type BookingStatus = 'requested' | 'confirmed' | 'declined' | 'expired';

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
  cancellationPolicy: string;
  status: BookingStatus;
  expiresAt: string | null;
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
  readonly checkIn: string;
  readonly checkOut: string;
  readonly guests: number;
  readonly nights: number;
  readonly lines: QuoteLine[];
  readonly total: number;
  readonly cancellationPolicy: string;
  readonly idempotencyKey: string | null;
  readonly createdAt: string;
  #status: BookingStatus;
  #expiresAt: string | null;

  private constructor(state: Omit<BookingSnapshot, 'id'> & { id: Id }) {
    super(state.id, state.version);
    this.quoteId = state.quoteId;
    this.listingId = state.listingId;
    this.travellerId = state.travellerId;
    this.hostId = state.hostId;
    this.checkIn = state.checkIn;
    this.checkOut = state.checkOut;
    this.guests = state.guests;
    this.nights = state.nights;
    this.lines = state.lines;
    this.total = state.total;
    this.cancellationPolicy = state.cancellationPolicy;
    this.idempotencyKey = state.idempotencyKey;
    this.createdAt = state.createdAt;
    this.#status = state.status;
    this.#expiresAt = state.expiresAt;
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
    at = new Date().toISOString(),
  }: {
    request: BookingRequest;
    requestTtlSeconds: number;
    at?: string;
  }): IResult<Booking> {
    const { travellerId, quote, listing, idempotencyKey } = request;

    if (quote.travellerId !== travellerId) return Result.fail(new NotYourQuote());
    if (Date.parse(at) >= Date.parse(quote.validUntil)) return Result.fail(new QuoteExpired());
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
      cancellationPolicy: quote.cancellationPolicy,
      status: waits ? 'requested' : 'confirmed',
      expiresAt: waits ? new Date(Date.parse(at) + requestTtlSeconds * 1000).toISOString() : null,
      idempotencyKey,
      createdAt: at,
    });
    if (waits) {
      booking.record(
        BookingRequestedEvent.set({ ...booking.fact(), quoteId: booking.quoteId, expiresAt: booking.expiresAt }),
      );
    } else {
      booking.record(BookingConfirmedEvent.set({ ...booking.fact(), quoteId: booking.quoteId }));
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

  /** When a request waiting for its host stops waiting; null once the booking is decided, or was never a request. */
  get expiresAt(): string | null {
    return this.#expiresAt;
  }

  /** The host accepts a request: the booking is confirmed and its nights are taken for good. */
  accept({ actorId, at = new Date().toISOString() }: { actorId: string; at?: string }): IResult<unknown> {
    const decidable = this.decidable({ actorId, at });
    if (decidable.isFailure()) return decidable;

    this.#status = 'confirmed';
    this.#expiresAt = null;
    this.record(BookingRequestAcceptedEvent.set(this.fact()));
    return Result.ok();
  }

  /** The host declines a request: the booking is declined, and its nights are released by the calendar. */
  decline({ actorId, at = new Date().toISOString() }: { actorId: string; at?: string }): IResult<unknown> {
    const decidable = this.decidable({ actorId, at });
    if (decidable.isFailure()) return decidable;

    this.#status = 'declined';
    this.#expiresAt = null;
    this.record(BookingDeclinedEvent.set(this.fact()));
    return Result.ok();
  }

  /**
   * Expires a request nobody decided, once its time is up. Records nothing and changes nothing when the request is not yet
   * due, or is not waiting: the sweep may call it on what has since been decided.
   */
  expire({ at = new Date().toISOString() }: { at?: string } = {}): IResult<unknown> {
    if (this.#status !== 'requested' || this.statusAt(at) !== 'expired') return Result.ok();

    this.#status = 'expired';
    this.#expiresAt = null;
    this.record(BookingRequestExpiredEvent.set(this.fact()));
    return Result.ok();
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
      cancellationPolicy: this.cancellationPolicy,
      status: this.#status,
      expiresAt: this.#expiresAt,
      idempotencyKey: this.idempotencyKey,
      createdAt: this.createdAt,
      version: this.version,
    };
  }

  /** Only the host of the listing decides, and only while the request is waiting and its time is not up (ADR 8). */
  private decidable({ actorId, at }: { actorId: string; at: string }): IResult<unknown> {
    if (actorId !== this.hostId) return Result.fail(new NotTheHostOfBooking());
    if (this.statusAt(at) === 'expired') return Result.fail(new RequestExpired());
    if (this.#status !== 'requested') return Result.fail(new BookingNotWaiting());
    return Result.ok();
  }

  private fact(): BookingFactPayload {
    return { bookingId: this._id.value, listingId: this.listingId, travellerId: this.travellerId, hostId: this.hostId };
  }
}
