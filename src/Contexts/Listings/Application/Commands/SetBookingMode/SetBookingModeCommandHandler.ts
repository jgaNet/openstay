import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { BookingMode } from '@Contexts/Listings/Domain/Listing/BookingMode';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { loadListingOf } from '@Contexts/Listings/Application/Commands/loadListingOf';
import { SetBookingModeCommandEvent } from '@Contexts/Listings/Application/Commands/SetBookingMode/SetBookingModeCommandEvent';

/**
 * The host of a listing sets how its bookings are confirmed: the mode is checked, then the listing is saved with it.
 * A request already made stays a request whatever the mode becomes; Booking reads the mode when a booking is made.
 */
export class SetBookingModeCommandHandler extends CommandHandler<SetBookingModeCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute(event: SetBookingModeCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const loaded = await loadListingOf(this.listings, this.collaborators, event.payload.id, caller.data.value);
    if (loaded.isFailure()) return loaded;

    const mode = BookingMode.from(event.payload.mode);
    if (mode.isFailure()) return mode;

    const listing = loaded.data;
    const changed = listing.setBookingMode(mode.data);
    if (changed.isFailure()) return changed;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
