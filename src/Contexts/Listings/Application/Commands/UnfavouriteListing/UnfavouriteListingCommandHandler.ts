import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IFavouritesRepository } from '@Contexts/Listings/Domain/Favourites/Ports/IFavouritesRepository';
import { UnfavouriteListingCommandEvent } from '@Contexts/Listings/Application/Commands/UnfavouriteListing/UnfavouriteListingCommandEvent';

/**
 * A signed-in account removes a listing from its own favourites. Removing one not saved changes nothing. The listing
 * is not read: a listing that was saved and is no longer published can always be removed.
 */
export class UnfavouriteListingCommandHandler extends CommandHandler<UnfavouriteListingCommandEvent> {
  constructor(private readonly favourites: IFavouritesRepository) {
    super();
  }

  async execute(event: UnfavouriteListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const travellerId = caller.data.value;
    const favourites = await this.favourites.findByTraveller(travellerId);
    if (!favourites || !favourites.removeListing(event.payload.id)) return Result.ok();

    const saved = await this.favourites.save(favourites);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(favourites, context);
    return Result.ok();
  }
}
