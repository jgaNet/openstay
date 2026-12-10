import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { Favourites } from '@Contexts/Listings/Domain/Favourites/Favourites';
import { IFavouritesRepository } from '@Contexts/Listings/Domain/Favourites/Ports/IFavouritesRepository';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';

import { FavouriteListingCommandEvent } from './FavouriteListingCommandEvent';

/**
 * Saves a listing to the signed-in account's favourites. The listing is read as the aggregate it is, so its status is
 * the one the domain decides on; a listing that is not there is a refusal of its own. Saving one already saved changes nothing.
 */
export class FavouriteListingCommandHandler extends CommandHandler<FavouriteListingCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly favourites: IFavouritesRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: FavouriteListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const traveller = requireSignedIn(context, 'Listings');
    if (traveller.isFailure()) return traveller;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const list =
      (await this.favourites.findByTraveller(traveller.data.value)) ?? Favourites.forTraveller(traveller.data);
    const changed = list.favourite({ listingId: payload.listingId, status: listing.status, at: this.clock() });
    if (changed.isFailure()) return changed;
    if (!changed.data) return Result.ok();

    const saved = await this.favourites.save(list);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(list, context);
    return Result.ok();
  }
}
