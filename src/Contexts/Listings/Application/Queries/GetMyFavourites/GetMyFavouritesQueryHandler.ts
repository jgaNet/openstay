import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { FavouriteView } from '@Contexts/Listings/Domain/Favourites/FavouriteReadModels';
import { IFavouriteQueries } from '@Contexts/Listings/Domain/Favourites/Ports/IFavouriteQueries';

/** The signed-in account's own favourites, the most recently saved first. Nobody else's are ever read here. */
export class GetMyFavouritesQueryHandler extends QueryHandler<IFavouriteQueries, void, IResult<FavouriteView[]>> {
  async execute(_: void, context: ExecutionContext): Promise<IResult<FavouriteView[]>> {
    const traveller = requireSignedIn(context, 'Listings');
    if (traveller.isFailure()) return traveller;

    return Result.ok(await this.queries.findByTraveller(traveller.data.value));
  }
}
