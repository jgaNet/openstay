import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { IStayPrices } from '@Contexts/Booking/Application/Ports/IStayPrices';
import { IQuoteQueries } from '@Contexts/Booking/Application/Ports/IQuoteQueries';
import { ITravellers } from '@Contexts/Booking/Application/Ports/ITravellers';
import { BookStayCommandEvent } from '@Contexts/Booking/Application/Commands/BookStay/BookStayCommandEvent';
import { Booking } from '@Contexts/Booking/Domain/Booking/Booking';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { IHoldRepository } from '@Contexts/Booking/Domain/Hold/Ports/IHoldRepository';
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
    private readonly holds: IHoldRepository,
    private readonly paymentTtlSeconds: number,
    private readonly stayPrices: IStayPrices,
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
      nightlyPrices: quote.nightlyPrices.map(price => ({ night: price.date, nightlyPrice: price.price })),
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
        : Booking.confirm({ ...request, paymentTtlSeconds: this.paymentTtlSeconds });
    if (booking.isFailure()) return booking;

    const calendar =
      (await this.calendars.findByListing(quote.listingId)) ?? ListingCalendar.create({ listingId: quote.listingId });
    // The traveller's own holds do not refuse their stay: the stay takes their nights from them (docs/adr/0021).
    const taken = calendar.takeNights(booking.data.id.value, stay.data, at, booking.data.expiresAt, travellerId);
    if (taken.isFailure()) return taken;

    // A hold of the traveller that shares a night with the stay is used up: its nights the stay does not keep are freed.
    const used = await this.holds.runningSharing(travellerId, quote.listingId, stay.data, at);
    for (const hold of used) {
      const ended = hold.use(booking.data.id.value, at);
      if (ended.isFailure()) return ended;
      const freed = calendar.releaseNights(hold.id.value);
      if (freed.isFailure()) return freed;
    }

    // A quote that gave a promotion code takes one of its uses here, in this transaction: a use that is not left refuses the
    // booking, and a booking that fails rolls the use back with it (docs/adr/0045-promotion-codes.md).
    if (quote.code !== null) {
      const codeUse = await this.stayPrices.useCode(quote.listingId, quote.code, context);
      if (codeUse.isFailure()) return codeUse;
    }

    const savedCalendar = await this.calendars.save(calendar);
    if (savedCalendar.isFailure()) return savedCalendar;

    const savedBooking = await this.bookings.save(booking.data);
    if (savedBooking.isFailure()) return savedBooking;

    for (const hold of used) {
      const savedHold = await this.holds.save(hold);
      if (savedHold.isFailure()) return savedHold;
    }

    this.publishDomainEvents(calendar, context);
    this.publishDomainEvents(booking.data, context);
    for (const hold of used) this.publishDomainEvents(hold, context);
    return Result.ok({ id: booking.data.id.value });
  }
}
