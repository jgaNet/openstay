import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { Quote } from '@Contexts/Booking/Domain/Quote/Quote';
import { QuoteLine, totalOf } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

import { BookingConfirmedEvent } from './BookingEvents';
import { ListingNoLongerPublished, QuoteExpired, QuoteNotTheTravellers } from './BookingExceptions';
import { IdempotencyKey } from './IdempotencyKey';

/** What a booking needs of the listing as it is when it is made: plain values, read through Booking's port. */
export interface BookedListing {
  id: string;
  hostId: string;
  status: string;
}

export interface BookingSnapshot {
  id: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  cancellationPolicy: string;
  lines: QuoteLine[];
  /** The traveller's key for this booking, or null when they sent none. */
  idempotencyKey: string | null;
  /** When it was made, an ISO instant. */
  madeAt: string;
  version: number;
}

/**
 * A stay a traveller booked from a quote, confirmed at once. It keeps what the quote showed — the lines, the total, the
 * policy — and never reads the listing for them again. It also keeps the traveller's key, if they sent one, so that
 * the same request sent twice answers the same booking.
 */
export class Booking extends AggregateRoot {
  readonly #snapshot: Omit<BookingSnapshot, 'id' | 'version'>;

  private constructor(id: Id, snapshot: Omit<BookingSnapshot, 'id' | 'version'>, version: number) {
    super(id, version);
    this.#snapshot = snapshot;
  }

  /**
   * Confirms a stay from the traveller's own quote, if it is still valid at `at` and the listing is still published.
   * Whether every night can still be taken is the calendar's rule, decided in the same transaction. Records that the
   * booking is confirmed.
   */
  static confirm({
    quote,
    listing,
    traveller,
    idempotencyKey,
    at = new Date(),
  }: {
    quote: Quote;
    listing: BookedListing;
    traveller: Id;
    idempotencyKey?: IdempotencyKey;
    at?: Date;
  }): IResult<Booking> {
    if (!quote.travellerId.equals(traveller)) return Result.fail(new QuoteNotTheTravellers());
    if (quote.validUntil.getTime() <= at.getTime())
      return Result.fail(new QuoteExpired(quote.validUntil.toISOString()));
    if (listing.status !== 'published') return Result.fail(new ListingNoLongerPublished(listing.status));

    const booking = new Booking(
      Id.generate(),
      {
        listingId: listing.id,
        travellerId: traveller.value,
        hostId: listing.hostId,
        checkIn: quote.stay.checkIn,
        checkOut: quote.stay.checkOut,
        guests: quote.stay.guests,
        cancellationPolicy: quote.cancellationPolicy,
        lines: quote.lines,
        idempotencyKey: idempotencyKey ? idempotencyKey.value : null,
        madeAt: at.toISOString(),
      },
      0,
    );
    booking.record(
      BookingConfirmedEvent.set({
        bookingId: booking._id.value,
        listingId: listing.id,
        travellerId: traveller.value,
        hostId: listing.hostId,
        checkIn: quote.stay.checkIn,
        checkOut: quote.stay.checkOut,
      }),
    );
    return Result.ok(booking);
  }

  /** Rebuilds a booking from storage. It records nothing: a stored booking is not a new fact. */
  static fromSnapshot(snapshot: BookingSnapshot): Booking {
    const { id, version, ...rest } = snapshot;
    return new Booking(new Id(id), { ...rest, lines: rest.lines.map(line => ({ ...line })) }, version);
  }

  get id(): string {
    return this._id.value;
  }

  /** What the stay costs: the sum of the lines it was booked with, in cents. */
  get total(): number {
    return totalOf(this.#snapshot.lines);
  }

  toSnapshot(): BookingSnapshot {
    return {
      id: this._id.value,
      ...this.#snapshot,
      lines: this.#snapshot.lines.map(line => ({ ...line })),
      version: this.version,
    };
  }
}
