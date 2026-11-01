import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IFavouriteQueries } from '@Contexts/Listings/Application/Ports/IFavouriteQueries';
import { FavouriteReadModel } from '@Contexts/Listings/Application/ReadModel/FavouriteReadModel';

/** The signed-in traveller's own favourites, the most recently saved first. Another account's list is never read. */
export class GetMyFavouritesQueryHandler extends QueryHandler<
  IFavouriteQueries,
  undefined,
  IResult<FavouriteReadModel[]>
> {
  async execute(_: undefined, context: ExecutionContext): Promise<IResult<FavouriteReadModel[]>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    return Result.ok(await this.queries.findByTraveller(caller.data.value));
  }
}
