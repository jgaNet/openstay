import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { SetBookingModeCommandEvent } from '@Contexts/Listings/Application/Commands/SetBookingMode/SetBookingModeCommandEvent';
import { IListings } from '@Contexts/Listings/Application/Ports/IListings';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { permissionOver } from '@Contexts/Listings/Application/Permissions/permissionOver';
import { isSeenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';

/**
 * A host sets how the bookings of a listing are confirmed. A request already made stays a request: the mode is read by
 * Booking when a booking is made, and kept with it (ADR 8). A listing its caller cannot see does not exist.
 */
export class SetBookingModeCommandHandler extends CommandHandler<SetBookingModeCommandEvent> {
  constructor(
    private listings: IListings,
    private collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: SetBookingModeCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const listing = await this.listings.load(payload.listingId);
    const permission = listing ? await permissionOver(listing, caller.data.value, this.collaborators) : null;
    if (!listing || !isSeenBy(listing, caller.data.value, permission !== null)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }

    const set = listing.setBookingMode({
      actorId: caller.data.value,
      actsForHost: permission === 'manager',
      mode: payload.mode,
    });
    if (set.isFailure()) return set;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(listing, context);

    return Result.ok();
  }
}
