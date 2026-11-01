import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { LocateListingCommandEvent } from '@Contexts/Listings/Application/Commands/LocateListing/LocateListingCommandEvent';
import { IListings } from '@Contexts/Listings/Application/Ports/IListings';
import { Location } from '@Contexts/Listings/Domain/Listing/Location';
import { isSeenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';

/** A host places a listing on the map; a listing its caller cannot see does not exist. */
export class LocateListingCommandHandler extends CommandHandler<LocateListingCommandEvent> {
  constructor(private listings: IListings) {
    super();
  }

  async execute({ payload }: LocateListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const listing = await this.listings.load(payload.listingId);
    if (!listing || !isSeenBy(listing, caller.data.value)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }

    const location = Location.create({ latitude: payload.latitude, longitude: payload.longitude });
    if (location.isFailure()) return location;

    const placed = listing.locate({ actorId: caller.data.value, location: location.data });
    if (placed.isFailure()) return placed;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(listing, context);

    return Result.ok();
  }
}
