import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { SetArrivalDaysCommandEvent } from '@Contexts/Listings/Application/Commands/SetArrivalDays/SetArrivalDaysCommandEvent';
import { IListings } from '@Contexts/Listings/Application/Ports/IListings';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { permissionOver } from '@Contexts/Listings/Application/Permissions/permissionOver';
import { ArrivalDays } from '@Contexts/Listings/Domain/Listing/ArrivalDays';
import { isSeenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';

/**
 * A host sets the days a stay of a listing may start on and end on: the listing decides, and only its host may. A
 * listing its caller cannot see does not exist. A quote given before keeps the days it was given with (ADR 22).
 */
export class SetArrivalDaysCommandHandler extends CommandHandler<SetArrivalDaysCommandEvent> {
  constructor(
    private listings: IListings,
    private collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: SetArrivalDaysCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const listing = await this.listings.load(payload.listingId);
    const permission = listing ? await permissionOver(listing, caller.data.value, this.collaborators) : null;
    if (!listing || !isSeenBy(listing, caller.data.value, permission !== null)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }

    const arrivalDays = ArrivalDays.create({ checkInDays: payload.checkInDays, checkOutDays: payload.checkOutDays });
    if (arrivalDays.isFailure()) return arrivalDays;

    const set = listing.setArrivalDays({
      actorId: caller.data.value,
      actsForHost: permission === 'manager',
      arrivalDays: arrivalDays.data,
    });
    if (set.isFailure()) return set;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(listing, context);

    return Result.ok();
  }
}
