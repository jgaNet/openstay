import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { AcceptBookingRequestCommandEvent } from '@Contexts/Booking/Application/Commands/AcceptBookingRequest/AcceptBookingRequestCommandEvent';
import { IBookings } from '@Contexts/Booking/Application/Ports/IBookings';
import { IListingCalendars } from '@Contexts/Booking/Application/Ports/IListingCalendars';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { permissionOver } from '@Contexts/Booking/Application/Permissions/permissionOver';

/**
 * The host accepts a request: the booking is confirmed, and the calendar holds its nights for good, in the same transaction.
 * A booking its caller is neither the traveller nor the host of does not exist for them; a traveller who is not its host is
 * refused, as is a request no longer waiting or whose time is up (ADR 8).
 */
export class AcceptBookingRequestCommandHandler extends CommandHandler<AcceptBookingRequestCommandEvent> {
  constructor(
    private bookings: IBookings,
    private calendars: IListingCalendars,
    private terms: IListingTerms,
    private collaborators: ICollaborators,
    private paymentTtlSeconds: number,
  ) {
    super();
  }

  async execute({ payload }: AcceptBookingRequestCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;
    const who = caller.data.value;

    const booking = await this.bookings.load(payload.bookingId);
    const permission = booking
      ? await permissionOver(await this.terms.findListing(booking.listingId), who, this.collaborators)
      : null;
    if (!booking || (booking.travellerId !== who && booking.hostId !== who && permission === null)) {
      return Result.fail(new NotFoundException('Booking', 'Booking not found'));
    }

    const accepted = booking.accept({
      actorId: who,
      actsForHost: permission === 'manager',
      paymentTtlSeconds: this.paymentTtlSeconds,
    });
    if (accepted.isFailure()) return accepted;

    const calendar = await this.calendars.load(booking.listingId);
    if (!calendar) return Result.fail(new NotFoundException('Booking', 'Calendar not found'));
    calendar.settle({ bookingId: booking._id.value });

    const savedBooking = await this.bookings.save(booking);
    if (savedBooking.isFailure()) return savedBooking;
    const savedCalendar = await this.calendars.save(calendar);
    if (savedCalendar.isFailure()) return savedCalendar;

    this.publishDomainEvents(booking, context);
    return Result.ok();
  }
}
