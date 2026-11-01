import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { Booking } from '@Contexts/Booking/Domain/Booking/Booking';
import { IdempotencyKey } from '@Contexts/Booking/Domain/Booking/IdempotencyKey';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';
import { IQuoteRepository } from '@Contexts/Booking/Domain/Quote/Ports/IQuoteRepository';

import { BookStayCommandEvent } from './BookStayCommandEvent';

/**
 * Books a stay from the caller's quote. At a listing that takes instant bookings it is confirmed at once; at one in
 * request mode it is a request, holding its nights until its host decides or the request expires. The calendar takes
 * the nights and the booking is made in one transaction, so that of travellers booking the same nights at once only the
 * first to write wins: the calendar's version refuses the others, the base handler reads again, and the calendar then
 * refuses them as nights not available. A key the caller already booked with answers that booking and changes nothing.
 */
export class BookStayCommandHandler extends CommandHandler<BookStayCommandEvent> {
  constructor(
    private readonly listings: IListingTerms,
    private readonly quotes: IQuoteRepository,
    private readonly calendars: IListingCalendarRepository,
    private readonly bookings: IBookingRepository,
    private readonly requestTtlSeconds: number,
  ) {
    super();
  }

  async execute({ payload }: BookStayCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return by;

    let key: IdempotencyKey | undefined;
    if (payload.idempotencyKey !== undefined) {
      const made = IdempotencyKey.from(payload.idempotencyKey);
      if (made.isFailure()) return made;
      key = made.data;

      const earlier = await this.bookings.findByTravellerAndKey(by.data.value, key.value);
      if (earlier) return Result.ok({ id: earlier.id });
    }

    const quote = await this.quotes.findById(payload.quoteId);
    if (!quote) return Result.fail(new NotFoundException('Booking', 'Quote not found'));

    const listing = await this.listings.findById(quote.listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));

    const at = new Date();
    const booking = Booking.book({
      quote,
      listing,
      traveller: by.data,
      idempotencyKey: key,
      at,
      requestTtlSeconds: this.requestTtlSeconds,
    });
    if (booking.isFailure()) return booking;

    const calendar =
      (await this.calendars.findByListing(listing.id)) ??
      ListingCalendar.create({ listingId: listing.id, hostId: new Id(listing.hostId) });

    // A request holds its nights until it expires; a confirmed booking takes them for good.
    const taken = calendar.take(booking.data._id, quote.stay.nightList, {
      heldUntil: booking.data.expiresAt,
      at,
    });
    if (taken.isFailure()) return taken;

    const savedCalendar = await this.calendars.save(calendar);
    if (savedCalendar.isFailure()) return savedCalendar;

    const savedBooking = await this.bookings.save(booking.data);
    if (savedBooking.isFailure()) return savedBooking;

    this.publishDomainEvents(calendar, context);
    this.publishDomainEvents(booking.data, context);
    return Result.ok({ id: booking.data.id });
  }
}
