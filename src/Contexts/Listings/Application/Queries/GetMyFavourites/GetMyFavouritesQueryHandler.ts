import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IFavouriteQueries } from '@Contexts/Listings/Application/Ports/IFavouriteQueries';
import { FavouriteView } from '@Contexts/Listings/Application/ReadModel/FavouriteView';

/** A signed-in account reads its own favourites, the most recently saved first. Another account's are never read. */
export class GetMyFavouritesQueryHandler extends QueryHandler<IFavouriteQueries, void, IResult<FavouriteView[]>> {
  async execute(_: void, context: ExecutionContext): Promise<IResult<FavouriteView[]>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    return Result.ok(await this.queries.listFor(caller.data.value));
  }
}
