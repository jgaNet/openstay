import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IFavouritesRepository } from '@Contexts/Listings/Domain/Favourites/Ports/IFavouritesRepository';

import { UnfavouriteListingCommandEvent } from './UnfavouriteListingCommandEvent';

/** Removes a listing from the signed-in account's favourites. A listing not saved, or a list never opened, changes nothing. */
export class UnfavouriteListingCommandHandler extends CommandHandler<UnfavouriteListingCommandEvent> {
  constructor(private readonly favourites: IFavouritesRepository) {
    super();
  }

  async execute({ payload }: UnfavouriteListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const traveller = requireSignedIn(context, 'Listings');
    if (traveller.isFailure()) return traveller;

    const list = await this.favourites.findByTraveller(traveller.data.value);
    if (!list || !list.unfavourite(payload.listingId)) return Result.ok();

    const saved = await this.favourites.save(list);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(list, context);
    return Result.ok();
  }
}
