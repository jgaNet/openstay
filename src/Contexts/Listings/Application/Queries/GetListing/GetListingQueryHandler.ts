import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { ExecutionContext, QueryHandler } from '@Architecture/Application';

import { IListingQueries, ListingView } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';

/**
 * Anyone, signed in or not, reads a published listing. A draft, a suspended or an archived one is
 * read by its host only: to anyone else it does not exist.
 */
export class GetListingQueryHandler extends QueryHandler<IListingQueries, { id: string }, IResult<ListingView>> {
  async execute({ id }: { id: string }, context: ExecutionContext): Promise<IResult<ListingView>> {
    const listing = await this.queries.findListing(id);
    const visible = listing && (listing.status === 'published' || listing.hostId === context.auth.subjectId);
    if (!visible) return Result.fail(new NotFoundException('Listings', 'Listing not found', { id }));
    return Result.ok(listing);
  }
}
