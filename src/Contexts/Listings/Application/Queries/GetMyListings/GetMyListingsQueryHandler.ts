import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { ListingView } from '@Contexts/Listings/Domain/Listing/ListingReadModels';

/** The signed-in host's own listings, in every state. Nobody else's are ever read here. */
export class GetMyListingsQueryHandler extends QueryHandler<IListingQueries, void, IResult<ListingView[]>> {
  async execute(_: void, context: ExecutionContext): Promise<IResult<ListingView[]>> {
    const hostId = requireSignedIn(context, 'Listings');
    if (hostId.isFailure()) return hostId;

    return Result.ok(await this.queries.findByHost(hostId.data.value));
  }
}
