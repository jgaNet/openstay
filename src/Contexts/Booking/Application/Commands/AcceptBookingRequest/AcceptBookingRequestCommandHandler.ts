import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { NightsNotHeld } from '@Contexts/Booking/Domain/Calendar/CalendarExceptions';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

import { AcceptBookingRequestCommandEvent } from './AcceptBookingRequestCommandEvent';

/**
 * Accepts a request for the host of its listing: the booking is confirmed and its nights are kept for good. The booking
 * and the calendar are saved in one transaction, and a request whose time has passed is refused, its nights free.
 */
export class AcceptBookingRequestCommandHandler extends CommandHandler<AcceptBookingRequestCommandEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly calendars: IListingCalendarRepository,
  ) {
    super();
  }

  async execute({ payload }: AcceptBookingRequestCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return by;

    const booking = await this.bookings.findById(payload.bookingId);
    if (!booking) return Result.fail(new NotFoundException('Booking', 'Booking not found'));

    const at = new Date();
    const accepted = booking.accept(by.data, at);
    if (accepted.isFailure()) return accepted;

    const calendar = await this.calendars.findByListing(booking.listingId);
    if (!calendar) return Result.fail(new NightsNotHeld());
    const kept = calendar.keep(new Id(booking.id), at);
    if (kept.isFailure()) return kept;

    const savedCalendar = await this.calendars.save(calendar);
    if (savedCalendar.isFailure()) return savedCalendar;

    const savedBooking = await this.bookings.save(booking);
    if (savedBooking.isFailure()) return savedBooking;

    this.publishDomainEvents(calendar, context);
    this.publishDomainEvents(booking, context);
    return Result.ok();
  }
}
