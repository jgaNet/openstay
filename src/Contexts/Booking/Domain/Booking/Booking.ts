import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { ListingNotPublished, QuoteExpired } from '@Contexts/Booking/Domain/Booking/BookingExceptions';
import { BookingConfirmedEvent } from '@Contexts/Booking/Domain/Booking/Events/BookingEvents';
import { Quote } from '@Contexts/Booking/Domain/Quote/Quote';
import { QUOTE_LINE_FOR, QuoteLine } from '@Contexts/Booking/Domain/Quote/QuoteLine';
import { Stay } from '@Contexts/Booking/Domain/Search/Stay';

export type BookingStatus = 'confirmed';

/** What the repository stores of a booking, and rebuilds it from. */
export interface BookingSnapshot {
  id: string;
  quoteId: string;
  travellerId: string;
  hostId: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: QuoteLine[];
  cancellationPolicy: string;
  status: BookingStatus;
  bookedAt: string;
  idempotencyKey: string | null;
  version: number;
}

/** The listing a booking is made at, as Booking reads it when the stay is booked. */
export interface BookableListing {
  id: string;
  hostId: string;
  status: string;
}

/**
 * A stay a traveller booked (storm hot spot: its own aggregate, not part of the calendar — a listing's
 * bookings grow without bound). It keeps everything its quote showed — the lines, the total, the
 * policy — whatever the listing says afterwards, and the key the traveller sent it with, so that the
 * same request sent again answers it instead of booking twice.
 */
export class Booking extends AggregateRoot {
  private constructor(
    id: Id,
    readonly quoteId: string,
    readonly travellerId: Id,
    readonly hostId: string,
    readonly listingId: string,
    readonly stay: Stay,
    readonly guests: number,
    private readonly _lines: QuoteLine[],
    readonly cancellationPolicy: string,
    readonly status: BookingStatus,
    readonly bookedAt: Date,
    readonly idempotencyKey: string | null,
    version: number,
  ) {
    super(id, version);
  }

  get lines(): QuoteLine[] {
    return this._lines.map(line => ({ ...line }));
  }

  get total(): number {
    return this._lines.reduce((sum, { amount }) => sum + amount, 0);
  }

  get nights(): string[] {
    return this.stay.nights;
  }

  /**
   * Books the stay of a quote, confirmed at once: refused when the quote is no longer valid or the
   * listing no longer published. Whose quote it is, and whether its nights are still free, are the
   * domain service's and the calendar's to say. The time is a parameter.
   */
  static confirm({
    quote,
    listing,
    idempotencyKey = null,
    now = new Date(),
  }: {
    quote: Quote;
    listing: BookableListing;
    idempotencyKey?: string | null;
    now?: Date;
  }): IResult<Booking> {
    if (now.getTime() > quote.validUntil.getTime()) {
      return Result.fail(new QuoteExpired(quote._id.value, quote.validUntil.toISOString()));
    }
    if (listing.status !== 'published') return Result.fail(new ListingNotPublished(listing.id));

    const booking = new Booking(
      Id.generate(),
      quote._id.value,
      quote.travellerId,
      listing.hostId,
      quote.listingId,
      quote.stay,
      quote.guests,
      quote.lines,
      quote.cancellationPolicy,
      'confirmed',
      now,
      idempotencyKey || null,
      0,
    );
    booking.record(
      BookingConfirmedEvent.set({
        bookingId: booking._id.value,
        quoteId: booking.quoteId,
        travellerId: booking.travellerId.value,
        hostId: booking.hostId,
        listingId: booking.listingId,
        ...booking.stay.value,
        guests: booking.guests,
        lines: booking.lines,
        total: booking.total,
        cancellationPolicy: booking.cancellationPolicy,
      }),
    );
    return Result.ok(booking);
  }

  static fromSnapshot(s: BookingSnapshot): Booking {
    const stay = Stay.create(s.checkIn, s.checkOut);
    const linesValid =
      Array.isArray(s.lines) &&
      s.lines.every(line => QUOTE_LINE_FOR.includes(line.for) && Number.isInteger(line.amount));
    if (
      stay.isFailure() ||
      !linesValid ||
      !s.id ||
      !s.travellerId ||
      !s.hostId ||
      !s.listingId ||
      s.status !== 'confirmed' ||
      !Number.isInteger(s.guests)
    ) {
      throw new Error(`Corrupted booking snapshot ${s.id}`);
    }
    return new Booking(
      new Id(s.id),
      s.quoteId,
      new Id(s.travellerId),
      s.hostId,
      s.listingId,
      stay.data,
      s.guests,
      s.lines,
      s.cancellationPolicy,
      s.status,
      new Date(s.bookedAt),
      s.idempotencyKey,
      s.version,
    );
  }

  toSnapshot(): BookingSnapshot {
    return {
      id: this._id.value,
      quoteId: this.quoteId,
      travellerId: this.travellerId.value,
      hostId: this.hostId,
      listingId: this.listingId,
      ...this.stay.value,
      guests: this.guests,
      lines: this.lines,
      cancellationPolicy: this.cancellationPolicy,
      status: this.status,
      bookedAt: this.bookedAt.toISOString(),
      idempotencyKey: this.idempotencyKey,
      version: this.version,
    };
  }
}
