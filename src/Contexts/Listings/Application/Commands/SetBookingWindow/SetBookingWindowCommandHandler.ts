import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { SetBookingWindowCommandEvent } from '@Contexts/Listings/Application/Commands/SetBookingWindow/SetBookingWindowCommandEvent';
import { IListings } from '@Contexts/Listings/Application/Ports/IListings';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { permissionOver } from '@Contexts/Listings/Application/Permissions/permissionOver';
import { BookingWindow } from '@Contexts/Listings/Domain/Listing/BookingWindow';
import { isSeenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';

/**
 * A host sets how soon and how far ahead a stay of a listing may start: the listing decides, and only its host may. A
 * listing its caller cannot see does not exist. A quote given before keeps the window it was given with (ADR 21).
 */
export class SetBookingWindowCommandHandler extends CommandHandler<SetBookingWindowCommandEvent> {
  constructor(
    private listings: IListings,
    private collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: SetBookingWindowCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const listing = await this.listings.load(payload.listingId);
    const permission = listing ? await permissionOver(listing, caller.data.value, this.collaborators) : null;
    if (!listing || !isSeenBy(listing, caller.data.value, permission !== null)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }

    const window = BookingWindow.create({
      minNoticeDays: payload.minNoticeDays,
      maxAdvanceDays: payload.maxAdvanceDays,
    });
    if (window.isFailure()) return window;

    const set = listing.setBookingWindow({
      actorId: caller.data.value,
      actsForHost: permission === 'manager',
      window: window.data,
    });
    if (set.isFailure()) return set;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(listing, context);

    return Result.ok();
  }
}
