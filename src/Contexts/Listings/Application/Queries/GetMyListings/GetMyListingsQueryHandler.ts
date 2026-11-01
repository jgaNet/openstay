import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingQueries } from '@Contexts/Listings/Application/Ports/IListingQueries';
import { ListingView } from '@Contexts/Listings/Application/ReadModel/ListingView';

/** A signed-in host lists its own listings, whatever their state, the most recently created first. */
export class GetMyListingsQueryHandler extends QueryHandler<IListingQueries, void, IResult<ListingView[]>> {
  async execute(_: void, context: ExecutionContext): Promise<IResult<ListingView[]>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    return Result.ok(await this.queries.listByHost(caller.data.value));
  }
}
