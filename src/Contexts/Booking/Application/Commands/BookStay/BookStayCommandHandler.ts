import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { IQuoteQueries } from '@Contexts/Booking/Application/Ports/IQuoteQueries';
import { ITravellers } from '@Contexts/Booking/Application/Ports/ITravellers';
import { BookStayCommandEvent } from '@Contexts/Booking/Application/Commands/BookStay/BookStayCommandEvent';
import { Booking } from '@Contexts/Booking/Domain/Booking/Booking';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { ListingNotPublished } from '@Contexts/Booking/Domain/Booking/BookingExceptions';
import { ListingCalendar } from '@Contexts/Booking/Domain/ListingCalendar/ListingCalendar';
import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/ListingCalendar/Ports/IListingCalendarRepository';
import { NotATraveller } from '@Contexts/Booking/Domain/Quote/QuoteExceptions';

/** The status a listing carries when it can be found and booked, as Listings states it. */
const PUBLISHED = 'published';

/** The booking mode of a listing whose bookings wait for its host's decision, as Listings states it. */
const REQUEST_MODE = 'request';

/**
 * A traveller books from a quote of theirs. A repeated key of the same traveller answers the booking it made, and
 * records nothing. Otherwise the caller must be a traveller; the quote must be theirs (for anyone else it does not
 * exist); the listing must still be published; the quote must still be valid; and every night of its stay must still
 * be free in the listing's calendar. A listing in request mode makes a request that holds those nights until its host
 * decides or until it expires; any other listing confirms the booking at once. The calendar and the booking are written
 * in one transaction: the calendar's version refuses a second writer, and the base handler re-decides the booking from a
 * fresh read, so a night taken in between is refused, not booked twice.
 */
export class BookStayCommandHandler extends CommandHandler<BookStayCommandEvent> {
  constructor(
    private readonly listings: IListingTerms,
    private readonly travellers: ITravellers,
    private readonly quotes: IQuoteQueries,
    private readonly calendars: IListingCalendarRepository,
    private readonly bookings: IBookingRepository,
    private readonly requestTtlSeconds: number,
  ) {
    super();
  }

  async execute(event: BookStayCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;
    const travellerId = caller.data.value;

    if (!(await this.travellers.isTraveller(travellerId))) return Result.fail(new NotATraveller());

    const { quoteId, idempotencyKey } = event.payload;
    if (idempotencyKey !== undefined) {
      const earlier = await this.bookings.findByIdempotencyKey(travellerId, idempotencyKey);
      if (earlier) return Result.ok({ id: earlier.id.value });
    }

    const quote = await this.quotes.findView(quoteId);
    if (!quote || quote.travellerId !== travellerId) {
      return Result.fail(new NotFoundException('Booking', 'Quote not found', { id: quoteId }));
    }

    const listing = await this.listings.visibleTo(quote.listingId, travellerId);
    if (!listing) return Result.fail(new ListingNotPublished({ listingId: quote.listingId }));

    const stay = NightRange.from({ from: quote.checkIn, to: quote.checkOut });
    if (stay.isFailure()) return stay;

    const at = new Date();
    const request = {
      quoteId,
      listingId: quote.listingId,
      hostId: listing.hostId,
      travellerId,
      stay: stay.data,
      guests: quote.guests,
      lines: quote.lines,
      cancellationPolicy: quote.cancellationPolicy,
      houseRules: quote.houseRules,
      quoteValidUntil: new Date(quote.validUntil),
      listingPublished: listing.status === PUBLISHED,
      idempotencyKey,
      at,
    };
    const booking =
      listing.bookingMode === REQUEST_MODE
        ? Booking.request({ ...request, ttlSeconds: this.requestTtlSeconds })
        : Booking.confirm(request);
    if (booking.isFailure()) return booking;

    const calendar =
      (await this.calendars.findByListing(quote.listingId)) ?? ListingCalendar.create({ listingId: quote.listingId });
    const taken = calendar.takeNights(booking.data.id.value, stay.data, at, booking.data.expiresAt);
    if (taken.isFailure()) return taken;

    const savedCalendar = await this.calendars.save(calendar);
    if (savedCalendar.isFailure()) return savedCalendar;

    const savedBooking = await this.bookings.save(booking.data);
    if (savedBooking.isFailure()) return savedBooking;

    this.publishDomainEvents(calendar, context);
    this.publishDomainEvents(booking.data, context);
    return Result.ok({ id: booking.data.id.value });
  }
}
