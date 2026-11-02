import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { Booking } from '@Contexts/Booking/Domain/Booking/Booking';
import { IdempotencyKey } from '@Contexts/Booking/Domain/Booking/IdempotencyKey';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';
import { HoldOnCalendar } from '@Contexts/Booking/Domain/Hold/HoldOnCalendar';
import { IHoldRepository } from '@Contexts/Booking/Domain/Hold/Ports/IHoldRepository';
import { IQuoteRepository } from '@Contexts/Booking/Domain/Quote/Ports/IQuoteRepository';

import { BookStayCommandEvent } from './BookStayCommandEvent';

/**
 * Books a stay from the caller's quote. At a listing that takes instant bookings it is confirmed at once; at one in
 * request mode it is a request, holding its nights until its host decides or the request expires. The calendar takes
 * the nights and the booking is made in one transaction, so that of travellers booking the same nights at once only the
 * first to write wins: the calendar's version refuses the others, the base handler reads again, and the calendar then
 * refuses them as nights not available. A key the caller already booked with answers that booking and changes nothing.
 * The nights the caller holds are theirs to book; each hold of theirs at the listing that shares a night with the stay is
 * used up, and the calendar frees its nights, before it takes the stay's, in the same transaction.
 */
export class BookStayCommandHandler extends CommandHandler<BookStayCommandEvent> {
  constructor(
    private readonly listings: IListingTerms,
    private readonly quotes: IQuoteRepository,
    private readonly calendars: IListingCalendarRepository,
    private readonly bookings: IBookingRepository,
    private readonly holds: IHoldRepository,
    private readonly requestTtlSeconds: number,
    private readonly paymentTtlSeconds: number,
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
      paymentTtlSeconds: this.paymentTtlSeconds,
    });
    if (booking.isFailure()) return booking;

    const calendar =
      (await this.calendars.findByListing(listing.id)) ??
      ListingCalendar.create({ listingId: listing.id, hostId: new Id(listing.hostId) });

    const used = (await this.holds.findRunningByTravellerAndListing(by.data.value, listing.id, at)).filter(hold =>
      hold.sharesANightWith(quote.stay.nightList),
    );
    for (const hold of used) {
      const usedUp = hold.use(booking.data._id, at);
      if (usedUp.isFailure()) return usedUp;
      HoldOnCalendar.freeNights(calendar, hold);
    }

    // A request holds its nights until it expires; a confirmed booking takes them for good.
    const taken = calendar.take(booking.data._id, quote.stay.nightList, {
      heldUntil: booking.data.expiresAt,
      at,
      for: by.data,
    });
    if (taken.isFailure()) return taken;

    const savedCalendar = await this.calendars.save(calendar);
    if (savedCalendar.isFailure()) return savedCalendar;

    for (const hold of used) {
      const savedHold = await this.holds.save(hold);
      if (savedHold.isFailure()) return savedHold;
    }

    const savedBooking = await this.bookings.save(booking.data);
    if (savedBooking.isFailure()) return savedBooking;

    this.publishDomainEvents(calendar, context);
    used.forEach(hold => this.publishDomainEvents(hold, context));
    this.publishDomainEvents(booking.data, context);
    return Result.ok({ id: booking.data.id });
  }
}
