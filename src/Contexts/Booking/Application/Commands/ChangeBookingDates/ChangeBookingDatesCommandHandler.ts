import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { IPaymentStatus } from '@Contexts/Booking/Application/Ports/IPaymentStatus';
import { IStayPrices } from '@Contexts/Booking/Application/Ports/IStayPrices';
import { ICityNightCaps } from '@Contexts/Booking/Application/Ports/ICityNightCaps';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';
import { passCardFee } from '@Contexts/Booking/Application/PassCardFee';
import { Quote } from '@Contexts/Booking/Domain/Quote/Quote';
import { QuoteStay } from '@Contexts/Booking/Domain/Quote/QuoteStay';

import { ChangeBookingDatesCommandEvent } from './ChangeBookingDatesCommandEvent';

/**
 * Moves a confirmed booking to other dates, for the traveller who made it. The new stay is priced as a quote for those
 * dates would be, at the listing's terms of today, and refused for everything such a quote refuses: the nights another
 * booking or the host holds, the stay's length, the booking window, the arrival days. The nights the booking holds are
 * its own: they are released first, so they count as free for the new stay, and the calendar takes the new nights. The
 * calendar and the booking are saved in one transaction, so that a concurrent taker of a night is refused by the calendar's
 * version, and the base handler reads again. The booking keeps its policy, house rules and guests; the host is not told. A booking
 * whose payment is under way or paid keeps its dates: that is refused, and the payment is read here for it (ADR 32).
 */
export class ChangeBookingDatesCommandHandler extends CommandHandler<ChangeBookingDatesCommandEvent> {
  constructor(
    private readonly listings: IListingTerms,
    private readonly bookings: IBookingRepository,
    private readonly calendars: IListingCalendarRepository,
    private readonly quoteTtlSeconds: number,
    private readonly payments: IPaymentStatus,
    private readonly stayPrices: IStayPrices,
    private readonly nightCaps: ICityNightCaps,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ChangeBookingDatesCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return by;

    const booking = await this.bookings.findById(payload.bookingId);
    if (!booking) return Result.fail(new NotFoundException('Booking', 'Booking not found'));

    const may = booking.checkChangeBy(by.data);
    if (may.isFailure()) return may;

    const stay = QuoteStay.create({
      checkIn: payload.checkIn,
      checkOut: payload.checkOut,
      guests: booking.guests,
      children: booking.children,
    });
    if (stay.isFailure()) return stay;

    const listing = await this.listings.findById(booking.listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));

    const at = this.clock();
    const calendar =
      (await this.calendars.findByListing(booking.listingId)) ??
      ListingCalendar.create({ listingId: booking.listingId, hostId: new Id(listing.hostId) });

    // The nights the booking holds are its own: freed here, so the new stay may keep any of them. Nothing is saved
    // unless the new stay is given and its nights taken.
    calendar.release(new Id(booking.id), { kept: true });
    // A promotion code is not given again when the dates change: the new stay is priced as the listing prices it today (ADR 47).
    const priced = await this.stayPrices.linesOf(
      listing.id,
      listing.nightlyPrice,
      {
        checkIn: stay.data.checkIn,
        checkOut: stay.data.checkOut,
        guests: stay.data.guests,
        children: stay.data.children,
        city: listing.city,
        touristTax: listing.touristTax,
      },
      at,
      null,
    );
    if (priced.isFailure()) return priced;
    const quote = Quote.create({
      listing,
      traveller: by.data,
      stay: stay.data,
      nightsFree: calendar.givesEveryNight(stay.data.nightList, at),
      prices: priced.data.lines,
      nightlyPrices: priced.data.nightlyPrices,
      touristTax: priced.data.touristTax,
      ttlSeconds: this.quoteTtlSeconds,
      at,
    });
    if (quote.isFailure()) return quote;

    // The new stay is priced as a quote would be today, the card fee line or not (feature 90).
    const passed = await passCardFee(quote.data, listing, this.stayPrices);
    if (passed.isFailure()) return passed;

    const payment = await this.payments.of(booking.id);
    const changed = booking.changeDates({
      by: by.data,
      checkIn: stay.data.checkIn,
      checkOut: stay.data.checkOut,
      lines: quote.data.lines,
      nightlyPrices: quote.data.nightlyPrices,
      paymentStarted: payment !== null && payment.status !== 'due',
      at,
    });
    if (changed.isFailure()) return changed;

    // The booking's own old nights were released above, so they do not count; the new ones may not pass the city's cap (feature 93).
    const nightCap = await this.nightCaps.findNightCap(listing.city);
    const taken = calendar.take(new Id(booking.id), stay.data.nightList, { at, nightCap });
    if (taken.isFailure()) return taken;

    const savedCalendar = await this.calendars.save(calendar);
    if (savedCalendar.isFailure()) return savedCalendar;

    const savedBooking = await this.bookings.save(booking);
    if (savedBooking.isFailure()) return savedBooking;

    this.publishDomainEvents(calendar, context);
    this.publishDomainEvents(booking, context);
    return Result.ok({ id: booking.id });
  }
}
