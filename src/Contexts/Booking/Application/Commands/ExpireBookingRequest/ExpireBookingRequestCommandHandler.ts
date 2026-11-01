import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';

import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';
import { ExpireBookingRequestCommandEvent } from '@Contexts/Booking/Application/Commands/ExpireBookingRequest/ExpireBookingRequestCommandEvent';

/**
 * By nobody (storm hot spot): the sweep writes down a request whose time has passed as expired, and
 * frees the nights it still holds, in one transaction. It already read as expired; a booking that is no
 * longer a request past its time — decided, or already expired by a sweep before — is left as it is.
 */
export class ExpireBookingRequestCommandHandler extends CommandHandler<ExpireBookingRequestCommandEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly calendars: IListingCalendarRepository,
    private readonly now: () => Date = () => new Date(),
  ) {
    super();
  }

  /** Nobody may ask for it from outside: only a context with no caller, the sweep's, runs it. */
  protected async guard(_: ExpireBookingRequestCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    return context.auth.subjectId
      ? Result.fail(new NotAllowedException('Booking', 'A request is expired by nobody', {}))
      : Result.ok();
  }

  async execute({ payload }: ExpireBookingRequestCommandEvent, context: ExecutionContext): Promise<IResult<void>> {
    const booking = await this.bookings.findById(payload.bookingId);
    if (!booking) return Result.ok();
    const expired = booking.expire(this.now());
    if (expired.isFailure()) return Result.ok();

    const calendar = await this.calendars.findByListing(booking.listingId);
    if (calendar) {
      const released = calendar.release(booking._id.value);
      if (released.isFailure()) return released;
      const calendarSaved = await this.calendars.save(calendar);
      if (calendarSaved.isFailure()) return calendarSaved;
    }
    const bookingSaved = await this.bookings.save(booking);
    if (bookingSaved.isFailure()) return bookingSaved;
    this.publishDomainEvents(booking, context);
    if (calendar) this.publishDomainEvents(calendar, context);
    return Result.ok();
  }
}
