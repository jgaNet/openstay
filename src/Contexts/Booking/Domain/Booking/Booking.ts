import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { BookingConfirmedEvent } from '@Contexts/Booking/Domain/Booking/Events/BookingEvents';
import {
  ListingNoLongerPublished,
  NotYourQuote,
  QuoteExpired,
} from '@Contexts/Booking/Domain/Booking/BookingExceptions';
import { Quote, QuoteLine } from '@Contexts/Booking/Domain/Quote/Quote';

/** What the database holds of a booking: written once, never changed. */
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
  status: 'confirmed';
  idempotencyKey: string | null;
  createdAt: string;
}

/**
 * The facts a booking is decided from, as the handler gathered them: the caller, the quote it books from, the listing's
 * host and whether it is still published, and the key the traveller sent with the request, if any.
 */
export interface BookingRequest {
  travellerId: string;
  quote: Quote;
  listing: { hostId: string; published: boolean };
  idempotencyKey: string | null;
}

/**
 * A stay a traveller booked from one of their quotes, confirmed at once. It keeps everything the quote showed (its lines,
 * its total and its cancellation policy), whatever the listing says afterwards, and the key the traveller sent with it, so
 * that the same key answers this booking and makes no other (ADR 7).
 *
 * The nights are taken by the calendar of the listing, in the same transaction: a booking is confirmed only when its
 * calendar gives every night. A booking is created with its identity, and is never changed.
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
  readonly status = 'confirmed' as const;
  readonly idempotencyKey: string | null;
  readonly createdAt: string;

  private constructor(state: Omit<BookingSnapshot, 'id' | 'status'> & { id: Id; version: number }) {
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
  }

  /**
   * Confirms a booking of a quote, or refuses it with the first rule it breaks: the quote is not the caller's, it is no
   * longer valid, or the listing is no longer published. The nights are not decided here: the calendar takes them. The
   * time is a parameter with a default; a quote stops being valid at its `validUntil`.
   */
  static confirm({
    request,
    at = new Date().toISOString(),
  }: {
    request: BookingRequest;
    at?: string;
  }): IResult<Booking> {
    const { travellerId, quote, listing, idempotencyKey } = request;

    if (quote.travellerId !== travellerId) return Result.fail(new NotYourQuote());
    if (Date.parse(at) >= Date.parse(quote.validUntil)) return Result.fail(new QuoteExpired());
    if (!listing.published) return Result.fail(new ListingNoLongerPublished());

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
      idempotencyKey,
      createdAt: at,
    });
    booking.record(
      BookingConfirmedEvent.set({
        bookingId: booking._id.value,
        quoteId: booking.quoteId,
        listingId: booking.listingId,
        travellerId,
        hostId: booking.hostId,
      }),
    );
    return Result.ok(booking);
  }

  /** Rebuilds a booking from storage: records nothing, and is never changed afterwards. */
  static fromSnapshot(snapshot: BookingSnapshot): Booking {
    return new Booking({ ...snapshot, id: new Id(snapshot.id), version: 0 });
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
      status: this.status,
      idempotencyKey: this.idempotencyKey,
      createdAt: this.createdAt,
    };
  }
}
