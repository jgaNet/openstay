import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { Location } from '@Contexts/Listings/Domain/Listing/Location';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { loadListingOf } from '@Contexts/Listings/Application/Commands/loadListingOf';
import { LocateListingCommandEvent } from '@Contexts/Listings/Application/Commands/LocateListing/LocateListingCommandEvent';

/** The host of a listing places it on the map: the coordinates are checked, then saved with what changed. */
export class LocateListingCommandHandler extends CommandHandler<LocateListingCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute(event: LocateListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const loaded = await loadListingOf(this.listings, this.collaborators, event.payload.id, caller.data.value);
    if (loaded.isFailure()) return loaded;

    const location = Location.from({ latitude: event.payload.latitude, longitude: event.payload.longitude });
    if (location.isFailure()) return location;

    const listing = loaded.data;
    const placed = listing.locate(location.data);
    if (placed.isFailure()) return placed;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
