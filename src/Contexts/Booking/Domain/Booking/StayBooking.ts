import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';

import { BookableListing, Booking } from '@Contexts/Booking/Domain/Booking/Booking';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { Quote } from '@Contexts/Booking/Domain/Quote/Quote';

/**
 * Booking a stay: a rule that spans two aggregates (storm hot spot). The quote must be the traveller's
 * — to anyone else it does not exist, as when it is read; the Booking decides the rest of its rules
 * and the calendar takes its nights for it — a request holds them until it expires — or refuses one
 * taken since the quote. Both are then saved
 * in one transaction, where the calendar's version refuses a second writer.
 */
export class StayBooking {
  book({
    traveller,
    quote,
    listing,
    calendar,
    requestTtlSeconds,
    idempotencyKey,
    now = new Date(),
  }: {
    traveller: Id;
    quote: Quote | null;
    listing: BookableListing | null;
    calendar: ListingCalendar;
    requestTtlSeconds: number;
    idempotencyKey?: string | null;
    now?: Date;
  }): IResult<Booking> {
    if (!quote || !quote.travellerId.equals(traveller)) {
      return Result.fail(new NotFoundException('Booking', 'Quote not found', { quoteId: quote?._id.value }));
    }
    if (!listing)
      return Result.fail(new NotFoundException('Booking', 'Listing not found', { listingId: quote.listingId }));

    const booking = Booking.book({ quote, listing, requestTtlSeconds, idempotencyKey, now });
    if (booking.isFailure()) return booking;
    const taken = calendar.take(booking.data.nights, booking.data._id.value, {
      heldUntil: booking.data.expiresAt,
      now,
    });
    if (taken.isFailure()) return taken;
    return booking;
  }
}
