import { QueryHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { ListingView } from '@Contexts/Listings/Domain/Listing/ListingReadModels';
import { canBeSeenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';

/**
 * A listing as anyone may read it when it is published, and as its host alone may read it in any other
 * state. To anyone else a listing that is not published does not exist, so the answer is the same as for an
 * id that is not there.
 */
export class GetListingQueryHandler extends QueryHandler<IListingQueries, { listingId: string }, IResult<ListingView>> {
  async execute({ listingId }: { listingId: string }, context: ExecutionContext): Promise<IResult<ListingView>> {
    const listing = await this.queries.findView(listingId);
    if (!listing || !canBeSeenBy(listing, context.auth.subjectId)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }
    return Result.ok(listing);
  }
}
