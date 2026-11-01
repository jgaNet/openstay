import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

import { DeclineBookingRequestCommandEvent } from './DeclineBookingRequestCommandEvent';

/**
 * Declines a request for the host of its listing: the booking is declined and its nights are free again, in the same
 * transaction as the booking's decision.
 */
export class DeclineBookingRequestCommandHandler extends CommandHandler<DeclineBookingRequestCommandEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly calendars: IListingCalendarRepository,
  ) {
    super();
  }

  async execute({ payload }: DeclineBookingRequestCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return by;

    const booking = await this.bookings.findById(payload.bookingId);
    if (!booking) return Result.fail(new NotFoundException('Booking', 'Booking not found'));

    const declined = booking.decline(by.data, new Date());
    if (declined.isFailure()) return declined;

    const calendar = await this.calendars.findByListing(booking.listingId);
    const released = calendar ? calendar.release(new Id(booking.id)) : false;
    if (calendar && released) {
      const savedCalendar = await this.calendars.save(calendar);
      if (savedCalendar.isFailure()) return savedCalendar;
      this.publishDomainEvents(calendar, context);
    }

    const savedBooking = await this.bookings.save(booking);
    if (savedBooking.isFailure()) return savedBooking;

    this.publishDomainEvents(booking, context);
    return Result.ok();
  }
}
