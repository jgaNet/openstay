import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingQueries } from '@Contexts/Listings/Application/Ports/IListingQueries';
import { ListingReadModel } from '@Contexts/Listings/Application/ReadModel/ListingReadModel';

/** The signed-in host's own listings, whatever their state, the most recently created first. */
export class GetMyListingsQueryHandler extends QueryHandler<IListingQueries, undefined, IResult<ListingReadModel[]>> {
  async execute(_: undefined, context: ExecutionContext): Promise<IResult<ListingReadModel[]>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    return Result.ok(await this.queries.findByHost(caller.data.value));
  }
}
