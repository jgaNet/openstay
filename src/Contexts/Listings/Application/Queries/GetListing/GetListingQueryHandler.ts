import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { seenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';
import { IListingQueries } from '@Contexts/Listings/Application/Ports/IListingQueries';
import { ListingView } from '@Contexts/Listings/Application/ReadModel/ListingView';

/**
 * Anyone reads a listing that is published; its host reads it in any state. For anyone else it does not
 * exist, so the answer is the same as for an id that was never used.
 */
export class GetListingQueryHandler extends QueryHandler<IListingQueries, { id: string }, IResult<ListingView>> {
  async execute({ id }: { id: string }, context: ExecutionContext): Promise<IResult<ListingView>> {
    const view = await this.queries.findView(id);
    if (!view || !seenBy(view, context.auth.subjectId)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found', { id }));
    }
    return Result.ok(view);
  }
}
