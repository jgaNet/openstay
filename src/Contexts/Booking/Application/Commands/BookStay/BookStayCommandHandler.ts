import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { BookStayCommandEvent } from '@Contexts/Booking/Application/Commands/BookStay/BookStayCommandEvent';
import { IBookings } from '@Contexts/Booking/Application/Ports/IBookings';
import { IListingCalendars } from '@Contexts/Booking/Application/Ports/IListingCalendars';
import { IHolds } from '@Contexts/Booking/Application/Ports/IHolds';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { IQuotes } from '@Contexts/Booking/Application/Ports/IQuotes';
import { IStayPrices } from '@Contexts/Booking/Application/Ports/IStayPrices';
import { PUBLISHED_STATUS, REQUEST_MODE } from '@Contexts/Booking/Application/ReadModel/ListingTerms';
import { Booking } from '@Contexts/Booking/Domain/Booking/Booking';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { HoldOnCalendar } from '@Contexts/Booking/Domain/Hold/HoldOnCalendar';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';

/**
 * A traveller books from one of their quotes: the booking decides the quote's rules (the quote is theirs, still valid, the
 * listing still published), and the calendar holds its nights, in the same transaction. In an instant listing the booking is
 * confirmed at once; in a request listing it is a request, holding its nights until its host decides or its time is up (ADR 8).
 * The booking's id is the operation's result.
 *
 * The traveller's key is looked up first, on every attempt: a request that lost the race for the nights is run again from
 * a fresh read, finds the booking the other request made with the same key, and answers it (ADR 7).
 */
export class BookStayCommandHandler extends CommandHandler<BookStayCommandEvent> {
  constructor(
    private terms: IListingTerms,
    private calendars: IListingCalendars,
    private quotes: IQuotes,
    private bookings: IBookings,
    private holds: IHolds,
    private stayPrices: IStayPrices,
    private requestTtlSeconds: number,
    private paymentTtlSeconds: number,
  ) {
    super();
  }

  async execute({ payload }: BookStayCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;
    const travellerId = caller.data.value;
    const idempotencyKey = payload.idempotencyKey;

    if (idempotencyKey !== null) {
      const earlier = await this.bookings.findByIdempotencyKey(travellerId, idempotencyKey);
      if (earlier) return Result.ok(earlier._id.value);
    }

    const quote = await this.quotes.load(payload.quoteId);
    if (!quote) return Result.fail(new NotFoundException('Booking', 'Quote not found'));

    const listing = await this.terms.findListing(quote.listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));

    const booking = Booking.book({
      request: {
        travellerId,
        quote,
        listing: {
          hostId: listing.hostId,
          published: listing.status === PUBLISHED_STATUS,
          requiresDecision: listing.bookingMode === REQUEST_MODE,
        },
        idempotencyKey,
      },
      requestTtlSeconds: this.requestTtlSeconds,
      paymentTtlSeconds: this.paymentTtlSeconds,
    });
    if (booking.isFailure()) return booking;

    const range = NightRange.create({ from: quote.checkIn, to: quote.checkOut });
    if (range.isFailure()) return range;

    const calendar = (await this.calendars.load(listing.id)) ?? ListingCalendar.create({ listingId: listing.id });
    // The traveller's own holds that share a night with the stay are used up: the booking takes their nights (ADR 24).
    const at = new Date().toISOString();
    const used = (await this.holds.findRunning(travellerId, at)).filter(hold => hold.overlaps(range.data));
    for (const hold of used) {
      HoldOnCalendar.unplace({ hold, calendar });
      const usedUp = hold.use({ at });
      if (usedUp.isFailure()) return usedUp;
    }

    const taken = calendar.takeNights({
      bookingId: booking.data._id.value,
      range: range.data,
      holdUntil: booking.data.expiresAt,
    });
    if (taken.isFailure()) return taken;

    const savedBooking = await this.bookings.save(booking.data);
    if (savedBooking.isFailure()) return savedBooking;
    for (const hold of used) {
      const savedHold = await this.holds.save(hold);
      if (savedHold.isFailure()) return savedHold;
    }
    const savedCalendar = await this.calendars.save(calendar);
    if (savedCalendar.isFailure()) return savedCalendar;

    // The code's use is taken in this booking's own transaction, last (feature 43, ADR 47): a refusal here, with no use left, or a race
    // lost, is the booking's refusal, and what the booking wrote above is rolled back with it. A retry runs from a fresh read, so the use
    // is never taken twice.
    if (quote.code !== null) {
      const used = await this.stayPrices.usePromotionCode({ listingId: quote.listingId, code: quote.code }, context);
      if (used.isFailure()) return used;
    }

    this.publishDomainEvents(booking.data, context);
    for (const hold of used) this.publishDomainEvents(hold, context);
    this.publishDomainEvents(calendar, context);
    return Result.ok(booking.data._id.value);
  }
}
