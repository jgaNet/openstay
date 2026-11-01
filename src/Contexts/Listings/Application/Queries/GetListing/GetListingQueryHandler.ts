import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { IListingQueries } from '@Contexts/Listings/Application/Ports/IListingQueries';
import { ListingReadModel } from '@Contexts/Listings/Application/ReadModel/ListingReadModel';
import { isSeenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';

/** One listing, for anyone who may see it: a published one for all, any other for its host, and not found for the rest. */
export class GetListingQueryHandler extends QueryHandler<IListingQueries, string, IResult<ListingReadModel>> {
  async execute(listingId: string, context: ExecutionContext): Promise<IResult<ListingReadModel>> {
    const listing = await this.queries.findById(listingId);
    if (!listing || !isSeenBy(listing, context.auth.subjectId)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }

    return Result.ok(listing);
  }
}
