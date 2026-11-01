import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';
import { DeclineBookingRequestCommandEvent } from '@Contexts/Booking/Application/Commands/DeclineBookingRequest/DeclineBookingRequestCommandEvent';

/**
 * The listing's host declines a request still waiting (the booking decides who and until when); its
 * nights are released in the same transaction, as booking takes them (storm hot spot). To anyone but
 * its traveller and its host the booking does not exist, as when it is read.
 */
export class DeclineBookingRequestCommandHandler extends CommandHandler<DeclineBookingRequestCommandEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly calendars: IListingCalendarRepository,
    private readonly now: () => Date = () => new Date(),
  ) {
    super();
  }

  async execute({ payload }: DeclineBookingRequestCommandEvent, context: ExecutionContext): Promise<IResult<void>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;

    const booking = await this.bookings.findById(payload.bookingId);
    const visible = booking && [booking.travellerId.value, booking.hostId].includes(caller.data.value);
    if (!booking || !visible) return Result.fail(new NotFoundException('Booking', 'Booking not found', payload));

    const decided = booking.decline(caller.data, this.now());
    if (decided.isFailure()) return decided;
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
