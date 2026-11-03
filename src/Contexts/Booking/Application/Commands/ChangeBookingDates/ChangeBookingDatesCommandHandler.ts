import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ChangeBookingDatesCommandEvent } from '@Contexts/Booking/Application/Commands/ChangeBookingDates/ChangeBookingDatesCommandEvent';
import { IPaymentStatus } from '@Contexts/Booking/Application/Ports/IPaymentStatus';
import { IBookings } from '@Contexts/Booking/Application/Ports/IBookings';
import { IListingCalendars } from '@Contexts/Booking/Application/Ports/IListingCalendars';
import { withOwnNightPrices } from '@Contexts/Booking/Application/ReadModel/ListingTerms';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { IStayPrices } from '@Contexts/Booking/Application/Ports/IStayPrices';
import { ITravellers } from '@Contexts/Booking/Application/Ports/ITravellers';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import { Quote } from '@Contexts/Booking/Domain/Quote/Quote';

/**
 * A traveller moves their confirmed booking to new dates (ADR 23). The new stay is priced as a quote for those dates would be,
 * from the listing's terms of today, and refused by every rule such a quote refuses. The nights the booking held are its own:
 * they are released first, so the new stay may keep some of them. The booking and its calendar are saved in the same transaction,
 * and the calendar's version refuses a concurrent taker. Anyone but the traveller is told the booking is not found (ADR 7).
 */
export class ChangeBookingDatesCommandHandler extends CommandHandler<ChangeBookingDatesCommandEvent> {
  constructor(
    private terms: IListingTerms,
    private calendars: IListingCalendars,
    private travellers: ITravellers,
    private bookings: IBookings,
    private payments: IPaymentStatus,
    private stayPrices: IStayPrices,
    private ttlSeconds: number,
  ) {
    super();
  }

  async execute({ payload }: ChangeBookingDatesCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;
    const who = caller.data.value;

    const booking = await this.bookings.load(payload.bookingId);
    if (!booking || booking.travellerId !== who) {
      return Result.fail(new NotFoundException('Booking', 'Booking not found'));
    }

    const stay = NightRange.create({ from: payload.checkIn, to: payload.checkOut });
    if (stay.isFailure()) return stay;
    const held = NightRange.create({ from: booking.checkIn, to: booking.checkOut });
    if (held.isFailure()) return held;

    // The time is asked once, and given to every rule that depends on it (DOMAIN-NON-DETERMINISM).
    const at = new Date().toISOString();
    const found = await this.terms.findListing(booking.listingId, stay.data.nights());
    if (!found) return Result.fail(new NotFoundException('Booking', 'Listing not found'));
    // A night its host priced one by one in Pricing takes that price over its season's (feature 45).
    const listing = withOwnNightPrices(found, await this.stayPrices.nightPricesOf(found.id, stay.data.nights()));

    const calendar = await this.calendars.load(booking.listingId);
    if (!calendar) return Result.fail(new NotFoundException('Booking', 'Calendar not found'));
    calendar.releaseNights({ bookingId: booking._id.value, range: held.data });

    const quote = Quote.create({
      request: {
        travellerId: who,
        isTraveller: await this.travellers.isTraveller(who),
        listing,
        range: stay.data,
        guests: booking.guests,
        nightsFree: calendar.free({ range: stay.data, at }),
        extraGuests: await this.stayPrices.extraGuestsOf(listing.id),
        lastMinute: await this.stayPrices.lastMinuteOf(listing.id),
      },
      ttlSeconds: this.ttlSeconds,
      at,
    });
    if (quote.isFailure()) return quote;

    const taken = calendar.takeNights({ bookingId: booking._id.value, range: stay.data, holdUntil: null, at });
    if (taken.isFailure()) return taken;
    // A payment under way or paid keeps the dates the booking has (ADR 32): the aggregate refuses the change with it.
    const payment = await this.payments.statusOf(booking._id.value);
    const changed = booking.changeDates({
      actorId: who,
      quote: quote.data,
      paymentStarted: payment !== null && payment.status !== 'due',
      at,
    });
    if (changed.isFailure()) return changed;

    const savedBooking = await this.bookings.save(booking);
    if (savedBooking.isFailure()) return savedBooking;
    const savedCalendar = await this.calendars.save(calendar);
    if (savedCalendar.isFailure()) return savedCalendar;

    this.publishDomainEvents(booking, context);
    this.publishDomainEvents(calendar, context);
    return Result.ok();
  }
}
