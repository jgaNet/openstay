import { IResult, Result } from '@Architecture/Domain';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { StayBooking } from '@Contexts/Booking/Domain/Booking/StayBooking';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';
import { IQuoteRepository } from '@Contexts/Booking/Domain/Quote/Ports/IQuoteRepository';
import { IListingTerms } from '@Contexts/Booking/Domain/Search/Ports/IListingTerms';
import { BookStayCommandEvent } from '@Contexts/Booking/Application/Commands/BookStay/BookStayCommandEvent';

/**
 * A signed-in traveller books from their quote — confirmed at once, or a request at a listing booked
 * on request, which holds its nights until its host decides or it expires; the booking's id is the operation's result. A key this
 * traveller already booked with answers that booking and records nothing (storm hot spot). The booking
 * and the calendar that took its nights are saved in one transaction: of two travellers who read the
 * same calendar, the second loses on its version, is re-decided from a fresh read by the base handler,
 * and is then refused because the nights are taken.
 */
export class BookStayCommandHandler extends CommandHandler<BookStayCommandEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly quotes: IQuoteRepository,
    private readonly calendars: IListingCalendarRepository,
    private readonly listings: IListingTerms,
    private readonly requestTtlSeconds: number,
    private readonly now: () => Date = () => new Date(),
  ) {
    super();
  }

  async execute({ payload }: BookStayCommandEvent, context: ExecutionContext): Promise<IResult<{ id: string }>> {
    const traveller = requireSignedIn(context, 'Booking');
    if (traveller.isFailure()) return traveller;

    const key = payload.idempotencyKey || null;
    if (key) {
      const earlier = await this.bookings.findByIdempotencyKey(traveller.data.value, key);
      if (earlier) return Result.ok({ id: earlier._id.value });
    }

    const quote = await this.quotes.findById(payload.quoteId);
    const listing = quote ? await this.listings.of(quote.listingId) : null;
    const calendar = listing
      ? ((await this.calendars.findByListing(listing.id)) ?? ListingCalendar.open(listing.id))
      : ListingCalendar.open(quote?.listingId ?? payload.quoteId);

    const booking = new StayBooking().book({
      traveller: traveller.data,
      quote,
      listing,
      calendar,
      requestTtlSeconds: this.requestTtlSeconds,
      idempotencyKey: key,
      now: this.now(),
    });
    if (booking.isFailure()) return booking;

    const calendarSaved = await this.calendars.save(calendar);
    if (calendarSaved.isFailure()) return calendarSaved;
    const bookingSaved = await this.bookings.save(booking.data);
    if (bookingSaved.isFailure()) return bookingSaved;
    this.publishDomainEvents(booking.data, context);
    this.publishDomainEvents(calendar, context);
    return Result.ok({ id: booking.data._id.value });
  }
}
