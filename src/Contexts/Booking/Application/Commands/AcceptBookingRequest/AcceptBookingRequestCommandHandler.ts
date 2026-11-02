import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { loadBookingOf } from '@Contexts/Booking/Application/Commands/loadBookingOf';
import { AcceptBookingRequestCommandEvent } from '@Contexts/Booking/Application/Commands/AcceptBookingRequest/AcceptBookingRequestCommandEvent';

/**
 * The host accepts a request while it waits: only the host decides, and a request whose time has passed is refused as
 * expired. The booking is saved at the version it was read at; a second writer re-reads and re-decides.
 */
export class AcceptBookingRequestCommandHandler extends CommandHandler<AcceptBookingRequestCommandEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly listings: IListingTerms,
    private readonly collaborators: ICollaborators,
    private readonly paymentTtlSeconds: number,
  ) {
    super();
  }

  async execute(event: AcceptBookingRequestCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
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
    const accepted = booking.accept(new Date(), this.paymentTtlSeconds);
    if (accepted.isFailure()) return accepted;

    const saved = await this.bookings.save(booking);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(booking, context);
    return Result.ok();
  }
}
