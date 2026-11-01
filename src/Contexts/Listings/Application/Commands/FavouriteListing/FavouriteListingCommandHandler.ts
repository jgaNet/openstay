import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { FavouriteListingCommandEvent } from '@Contexts/Listings/Application/Commands/FavouriteListing/FavouriteListingCommandEvent';
import { IFavourites } from '@Contexts/Listings/Application/Ports/IFavourites';
import { IListings } from '@Contexts/Listings/Application/Ports/IListings';
import { Favourites } from '@Contexts/Listings/Domain/Favourites/Favourites';
import { isSeenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';

/**
 * A traveller saves a listing to their favourites. A listing already saved is answered at once, without reading it again.
 * Any other listing must be one the traveller may see, and the aggregate decides whether it is published; a listing that
 * is not seen by the caller does not exist for them.
 */
export class FavouriteListingCommandHandler extends CommandHandler<FavouriteListingCommandEvent> {
  constructor(
    private listings: IListings,
    private favourites: IFavourites,
  ) {
    super();
  }

  async execute({ payload }: FavouriteListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;
    const traveller = caller.data.value;

    const favourites = (await this.favourites.load(traveller)) ?? Favourites.create({ travellerId: traveller });
    if (favourites.holds(payload.listingId)) return Result.ok();

    const listing = await this.listings.load(payload.listingId);
    if (!listing || !isSeenBy(listing, traveller)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }

    const saved = favourites.favourite({ listing: { id: payload.listingId, status: listing.status } });
    if (saved.isFailure()) return saved;

    const stored = await this.favourites.save(favourites);
    if (stored.isFailure()) return stored;
    this.publishDomainEvents(favourites, context);

    return Result.ok();
  }
}
