import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';
import { CancelBookingCommandEvent } from '@Contexts/Booking/Application/Commands/CancelBooking/CancelBookingCommandEvent';

/**
 * Its traveller or its listing's host cancels a confirmed booking (the booking decides who, whether, and
 * what is refundable, from today's date); its nights are released in the same transaction, as booking
 * takes them. To anyone but its traveller and its host the booking does not exist, as when it is read.
 */
export class CancelBookingCommandHandler extends CommandHandler<CancelBookingCommandEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly calendars: IListingCalendarRepository,
    private readonly now: () => Date = () => new Date(),
  ) {
    super();
  }

  async execute({ payload }: CancelBookingCommandEvent, context: ExecutionContext): Promise<IResult<void>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;

    const booking = await this.bookings.findById(payload.bookingId);
    const visible = booking && [booking.travellerId.value, booking.hostId].includes(caller.data.value);
    if (!booking || !visible) return Result.fail(new NotFoundException('Booking', 'Booking not found', payload));

    const cancelled = booking.cancel(caller.data, this.now());
    if (cancelled.isFailure()) return cancelled;
    const calendar = await this.calendars.findByListing(booking.listingId);
    if (!calendar)
      throw new Error(`The calendar of listing ${booking.listingId} is missing for booking ${booking._id.value}`);
    const released = calendar.release(booking._id.value);
    if (released.isFailure()) return released;
    const calendarSaved = await this.calendars.save(calendar);
    if (calendarSaved.isFailure()) return calendarSaved;
    const bookingSaved = await this.bookings.save(booking);
    if (bookingSaved.isFailure()) return bookingSaved;
    this.publishDomainEvents(booking, context);
    this.publishDomainEvents(calendar, context);
    return Result.ok();
  }
}
