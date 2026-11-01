import { IResult, Result } from '@Architecture/Domain';
import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingQueries, ListingView } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';

/** A signed-in host reads their own listings, whatever their state, the most recently created first. */
export class GetMyListingsQueryHandler extends QueryHandler<IListingQueries, void, IResult<ListingView[]>> {
  async execute(_: void, context: ExecutionContext): Promise<IResult<ListingView[]>> {
    const host = requireSignedIn(context, 'Listings');
    if (host.isFailure()) return host;
    return Result.ok(await this.queries.findByHost(host.data.value));
  }
}
