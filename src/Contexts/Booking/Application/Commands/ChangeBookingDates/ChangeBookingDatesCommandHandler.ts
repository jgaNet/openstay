import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IStayPrices } from '@Contexts/Booking/Application/Ports/IStayPrices';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { stayPriceAsk, termsOfStay } from '@Contexts/Booking/Application/Commands/termsOfStay';
import { ChangeBookingDatesCommandEvent } from '@Contexts/Booking/Application/Commands/ChangeBookingDates/ChangeBookingDatesCommandEvent';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { ListingNotPublished, NotTheTraveller } from '@Contexts/Booking/Domain/Booking/BookingExceptions';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/ListingCalendar/Ports/IListingCalendarRepository';
import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import { priceStay } from '@Contexts/Booking/Domain/Quote/Quote';
import { IPaymentStatus } from '@Contexts/Booking/Application/Ports/IPaymentStatus';
import { BookingPaymentStarted } from '@Contexts/Booking/Domain/Booking/BookingExceptions';

/**
 * The traveller who made a confirmed booking moves it to other dates. Only that traveller may: the host is refused as not
 * the traveller, and anyone else does not see the booking. The new stay is priced and refused as a quote for it would be,
 * at the listing's terms of today and with the booking's guests; the nights the booking already holds count as its own.
 * A booking whose payment is under way is refused as well, the payment being the provider's to say (docs/adr/0029-paying-a-booking.md).
 * The calendar releases the nights the new stay does not keep and takes the new ones, and the booking takes the new stay
 * and its lines, in one transaction: the calendar's version refuses a concurrent taker, and the base handler re-decides
 * on a fresh read. The host is not told again: the booking is the same booking.
 */
export class ChangeBookingDatesCommandHandler extends CommandHandler<ChangeBookingDatesCommandEvent> {
  constructor(
    private readonly listings: IListingTerms,
    private readonly bookings: IBookingRepository,
    private readonly calendars: IListingCalendarRepository,
    private readonly payments: IPaymentStatus,
    private readonly stayPrices: IStayPrices,
  ) {
    super();
  }

  async execute(event: ChangeBookingDatesCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;
    const travellerId = caller.data.value;

    const { id, checkIn, checkOut } = event.payload;
    const booking = await this.bookings.findById(new Id(id));
    if (!booking || (booking.travellerId !== travellerId && booking.hostId !== travellerId)) {
      return Result.fail(new NotFoundException('Booking', 'Booking not found', { id }));
    }
    if (booking.travellerId !== travellerId) return Result.fail(new NotTheTraveller({ bookingId: id }));

    const changeable = booking.canChangeDates();
    if (changeable.isFailure()) return changeable;

    const payment = await this.payments.paymentOf(id);
    if (payment && payment.status !== 'due') {
      return Result.fail(new BookingPaymentStarted({ bookingId: id, paymentStatus: payment.status }));
    }

    const stay = NightRange.from({ from: checkIn, to: checkOut });
    if (stay.isFailure()) return stay;

    const { listingId } = booking;
    const listing = await this.listings.visibleTo(listingId, travellerId);
    if (!listing) return Result.fail(new ListingNotPublished({ listingId }));

    const nightlyPrices = await this.listings.visibleNightlyPrices(
      listingId,
      travellerId,
      stay.data.from,
      stay.data.to,
    );
    if (!nightlyPrices) return Result.fail(new NotFoundException('Booking', 'Listing not found', { id: listingId }));

    // A confirmed booking took its nights, so its listing has a calendar: without one the storage is corrupted.
    const calendar = await this.calendars.findByListing(listingId);
    if (!calendar) throw new Error(`The calendar of the listing ${listingId} of the booking ${id} was not found`);

    const at = new Date();
    const priced = priceStay({
      listingId,
      stay: stay.data,
      guests: booking.guests,
      terms: termsOfStay(
        listing,
        nightlyPrices,
        await this.stayPrices.linesOf(
          listingId,
          stayPriceAsk({ listing, guests: booking.guests, stay: stay.data, nightlyPrices, at }),
        ),
      ),
      blockedNights: calendar.unavailableFor(id, stay.data, at),
      at,
    });
    if (priced.isFailure()) return priced;

    const changed = booking.changeDates(
      { stay: stay.data, lines: priced.data.lines, nightlyPrices: priced.data.nightlyPrices },
      at,
    );
    if (changed.isFailure()) return changed;

    const moved = calendar.changeNights(id, stay.data, at);
    if (moved.isFailure()) return moved;

    const savedCalendar = await this.calendars.save(calendar);
    if (savedCalendar.isFailure()) return savedCalendar;

    const saved = await this.bookings.save(booking);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(calendar, context);
    this.publishDomainEvents(booking, context);
    return Result.ok();
  }
}
