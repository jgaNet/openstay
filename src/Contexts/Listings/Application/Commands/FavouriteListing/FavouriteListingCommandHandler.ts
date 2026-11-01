import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { Favourites } from '@Contexts/Listings/Domain/Favourites/Favourites';
import { requireSavable } from '@Contexts/Listings/Domain/Favourites/SavableListing';
import { IFavouritesRepository } from '@Contexts/Listings/Domain/Favourites/Ports/IFavouritesRepository';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { FavouriteListingCommandEvent } from '@Contexts/Listings/Application/Commands/FavouriteListing/FavouriteListingCommandEvent';

/**
 * A signed-in account saves a published listing to its own favourites. Saving one already saved changes nothing, and
 * nothing is stored for it; a listing that cannot be saved is refused by the domain's rule, before the list is read.
 */
export class FavouriteListingCommandHandler extends CommandHandler<FavouriteListingCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly favourites: IFavouritesRepository,
  ) {
    super();
  }

  async execute(event: FavouriteListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const travellerId = caller.data.value;
    const listingId = event.payload.id;

    const listing = await this.listings.findById(new Id(listingId));
    const savable = requireSavable(listingId, listing, travellerId);
    if (savable.isFailure()) return savable;

    const favourites = (await this.favourites.findByTraveller(travellerId)) ?? Favourites.create({ travellerId });
    if (!favourites.saveListing(listingId)) return Result.ok();

    const saved = await this.favourites.save(favourites);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(favourites, context);
    return Result.ok();
  }
}
