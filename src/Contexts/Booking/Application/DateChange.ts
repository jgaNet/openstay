import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';

import { stayPricesOf } from '@Contexts/Booking/Application/StayPricesOf';
import { ICityNightCaps } from '@Contexts/Booking/Application/Ports/ICityNightCaps';
import { IListingTerms, ListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { IPaymentStatus } from '@Contexts/Booking/Application/Ports/IPaymentStatus';
import { IStayPrices } from '@Contexts/Booking/Application/Ports/IStayPrices';
import { passCardFee } from '@Contexts/Booking/Application/PassCardFee';
import { Booking } from '@Contexts/Booking/Domain/Booking/Booking';
import { DateChangeBindingContent } from '@Contexts/Booking/Domain/Booking/DateChangeDigest';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';
import { Quote } from '@Contexts/Booking/Domain/Quote/Quote';
import { QuoteStay } from '@Contexts/Booking/Domain/Quote/QuoteStay';
import { totalOf } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

/** What a change of dates reads, through Booking's ports: the listing's terms, the calendar, Pricing's lines, the payment's state, the city's cap. */
export interface DateChangePorts {
  listings: IListingTerms;
  calendars: IListingCalendarRepository;
  stayPrices: IStayPrices;
  payments: IPaymentStatus;
  nightCaps: ICityNightCaps;
  quoteTtlSeconds: number;
}

/**
 * A change of dates prepared and not yet decided: the new stay, the quote it was priced as, the calendar with the booking's own
 * nights freed, what the aggregates need to decide (the payment's state, the city's cap), and what binds an approval to it. The
 * caller then asks the booking to change its dates and the calendar to take the nights, and saves both — or saves nothing, for a
 * preview.
 */
export interface DateChangePreparation {
  stay: QuoteStay;
  listing: ListingTerms;
  calendar: ListingCalendar;
  quote: Quote;
  paymentStarted: boolean;
  nightCap: number | null;
  binding: DateChangeBindingContent;
}

/**
 * The change of a confirmed booking's dates, prepared once for the command and for its preview (ADR 100), so that what the person
 * approves is what the command decides: the new stay is priced as a quote for those dates would be, at the listing's terms of
 * today, and refused for everything such a quote refuses — the nights another booking or the host holds, the stay's length, the
 * booking window, the arrival days. The nights the booking holds are its own: they are released from the calendar here, so they
 * count as free for the new stay. A promotion code is not given again: the new stay is priced as the listing prices it today
 * (ADR 47). Nothing is saved, and the booking is not changed: the caller asks the aggregates to decide on what is prepared.
 */
export class DateChange {
  constructor(private readonly ports: DateChangePorts) {}

  async prepare({
    booking,
    by,
    checkIn,
    checkOut,
    at,
  }: {
    booking: Booking;
    by: Id;
    checkIn: unknown;
    checkOut: unknown;
    at: Date;
  }): Promise<IResult<DateChangePreparation>> {
    const may = booking.checkChangeBy(by);
    if (may.isFailure()) return Result.fail(may.error);

    // An event keeps its sleepers when it moves (the event-venues storm).
    const stay = QuoteStay.create({
      checkIn,
      checkOut,
      guests: booking.guests,
      children: booking.children,
      sleepers: booking.event?.sleepers ?? 0,
    });
    if (stay.isFailure()) return Result.fail(stay.error);

    const listing = await this.ports.listings.findById(booking.listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));

    const calendar =
      (await this.ports.calendars.findByListing(booking.listingId)) ??
      ListingCalendar.create({ listingId: booking.listingId, hostId: new Id(listing.hostId) });
    calendar.release(new Id(booking.id), { kept: true });

    const priced = await stayPricesOf(
      this.ports.stayPrices,
      listing,
      {
        nights: stay.data.nightList,
        checkIn: stay.data.checkIn,
        checkOut: stay.data.checkOut,
        guests: stay.data.guests,
        children: stay.data.children,
        sleepers: stay.data.sleepers,
        city: listing.city,
        touristTax: listing.touristTax,
      },
      at,
      null,
    );
    if (priced.isFailure()) return Result.fail(priced.error);
    const quote = Quote.create({
      listing,
      traveller: by,
      stay: stay.data,
      nightsFree: calendar.givesEveryNight(stay.data.nightList, at),
      prices: priced.data.lines,
      nightlyPrices: priced.data.nightlyPrices,
      touristTax: priced.data.touristTax,
      ttlSeconds: this.ports.quoteTtlSeconds,
      at,
    });
    if (quote.isFailure()) return Result.fail(quote.error);

    // The new stay is priced as a quote would be today, the card fee line or not (feature 90).
    const passed = await passCardFee(quote.data, listing, this.ports.stayPrices);
    if (passed.isFailure()) return Result.fail(passed.error);

    // Whether Payments has a payment under way: the booking keeps its dates while one is, and once it is paid (ADR 32).
    const payment = await this.ports.payments.of(booking.id);
    // The booking's own old nights were released above, so they do not count; the new ones may not pass the city's cap (feature 93).
    const nightCap = await this.ports.nightCaps.findNightCap(listing.city);

    const before = booking.toSnapshot();
    return Result.ok({
      stay: stay.data,
      listing,
      calendar,
      quote: quote.data,
      paymentStarted: payment !== null && payment.status !== 'due',
      nightCap,
      binding: {
        bookingId: booking.id,
        status: before.status,
        checkIn: before.checkIn,
        checkOut: before.checkOut,
        total: booking.total,
        currency: booking.currency,
        newCheckIn: stay.data.checkIn,
        newCheckOut: stay.data.checkOut,
        newTotal: totalOf(quote.data.lines),
      },
    });
  }
}
