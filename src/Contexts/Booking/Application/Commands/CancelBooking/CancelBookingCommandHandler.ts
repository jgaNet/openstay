import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { callerOf } from '@Contexts/Booking/Application/ListingCallers';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

import { CancelBookingCommandEvent } from './CancelBookingCommandEvent';

/**
 * Cancels a confirmed booking for the traveller who made it, or for the host of its listing or a manager of the organisation
 * it is in. The booking decides what is refundable; its nights are freed in the same transaction, and only when a night was taken.
 * It is cancelled at OpenStay's time, `clock` (request 57).
 */
export class CancelBookingCommandHandler extends CommandHandler<CancelBookingCommandEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly calendars: IListingCalendarRepository,
    private readonly listings: IListingTerms,
    private readonly collaborators: ICollaborators,
    private readonly clock: Clock = () => new Date(),
  ) {
    super();
  }

  async execute({ payload }: CancelBookingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return by;

    const booking = await this.bookings.findById(payload.bookingId);
    if (!booking) return Result.fail(new NotFoundException('Booking', 'Booking not found'));

    const listing = await this.listings.findById(booking.listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));

    const cancelled = booking.cancel(await callerOf(listing.organisationId, by.data, this.collaborators), this.clock());
    if (cancelled.isFailure()) return cancelled;

    const calendar = await this.calendars.findByListing(booking.listingId);
    const released = calendar ? calendar.release(new Id(booking.id), { kept: true }) : false;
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
