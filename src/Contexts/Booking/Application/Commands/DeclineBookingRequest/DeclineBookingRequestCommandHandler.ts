import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/ListingCalendar/Ports/IListingCalendarRepository';
import { loadBookingOf } from '@Contexts/Booking/Application/Commands/loadBookingOf';
import { DeclineBookingRequestCommandEvent } from '@Contexts/Booking/Application/Commands/DeclineBookingRequest/DeclineBookingRequestCommandEvent';

/**
 * The host declines a request while it waits. The nights it held are released in the same transaction as the decision,
 * so the calendar and the booking say the same thing; a second writer on either re-reads and re-decides.
 */
export class DeclineBookingRequestCommandHandler extends CommandHandler<DeclineBookingRequestCommandEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly calendars: IListingCalendarRepository,
    private readonly listings: IListingTerms,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute(event: DeclineBookingRequestCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;

    const loaded = await loadBookingOf(
      this.bookings,
      this.listings,
      this.collaborators,
      event.payload.id,
      caller.data.value,
    );
    if (loaded.isFailure()) return loaded;

    const booking = loaded.data;
    const declined = booking.decline();
    if (declined.isFailure()) return declined;

    const calendar = await this.calendars.findByListing(booking.listingId);
    if (calendar) {
      const released = calendar.releaseNights(booking.id.value);
      if (released.isFailure()) return released;
      const savedCalendar = await this.calendars.save(calendar);
      if (savedCalendar.isFailure()) return savedCalendar;
      this.publishDomainEvents(calendar, context);
    }

    const saved = await this.bookings.save(booking);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(booking, context);
    return Result.ok();
  }
}
