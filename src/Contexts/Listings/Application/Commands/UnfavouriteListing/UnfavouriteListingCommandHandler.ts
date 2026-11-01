import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { UnfavouriteListingCommandEvent } from '@Contexts/Listings/Application/Commands/UnfavouriteListing/UnfavouriteListingCommandEvent';
import { IFavourites } from '@Contexts/Listings/Application/Ports/IFavourites';

/**
 * A traveller removes a listing from their favourites. The listing itself is not read: a listing suspended or archived since
 * it was saved can still be removed, and a listing that is not saved changes nothing.
 */
export class UnfavouriteListingCommandHandler extends CommandHandler<UnfavouriteListingCommandEvent> {
  constructor(private favourites: IFavourites) {
    super();
  }

  async execute({ payload }: UnfavouriteListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;
    const traveller = caller.data.value;

    const favourites = await this.favourites.load(traveller);
    if (!favourites || !favourites.holds(payload.listingId)) return Result.ok();

    const removed = favourites.unfavourite({ listingId: payload.listingId });
    if (removed.isFailure()) return removed;

    const stored = await this.favourites.save(favourites);
    if (stored.isFailure()) return stored;
    this.publishDomainEvents(favourites, context);

    return Result.ok();
  }
}
