import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { CancelledBy } from '@Contexts/Booking/Domain/Booking/Refund';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/ListingCalendar/Ports/IListingCalendarRepository';
import { loadBookingParty } from '@Contexts/Booking/Application/Commands/loadBookingParty';
import { CancelBookingCommandEvent } from '@Contexts/Booking/Application/Commands/CancelBooking/CancelBookingCommandEvent';

/**
 * The traveller who made a confirmed booking, or the host of its listing, cancels it, once. The booking says who cancelled
 * it and what is owed back; its nights are released in the same transaction, so the calendar and the booking agree.
 * Nothing is refunded here: the refund stays owed.
 */
export class CancelBookingCommandHandler extends CommandHandler<CancelBookingCommandEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly calendars: IListingCalendarRepository,
    private readonly listings: IListingTerms,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute(event: CancelBookingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;

    const loaded = await loadBookingParty(
      this.bookings,
      this.listings,
      this.collaborators,
      event.payload.id,
      caller.data.value,
    );
    if (loaded.isFailure()) return loaded;

    const booking = loaded.data;
    const by = booking.travellerId === caller.data.value ? CancelledBy.TRAVELLER : CancelledBy.HOST;
    const cancelled = booking.cancel(by);
    if (cancelled.isFailure()) return cancelled;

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
