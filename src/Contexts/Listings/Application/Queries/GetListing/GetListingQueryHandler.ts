import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { seenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';
import { IListingQueries } from '@Contexts/Listings/Application/Ports/IListingQueries';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { ListingView } from '@Contexts/Listings/Application/ReadModel/ListingView';
import { viewerOf } from '@Contexts/Listings/Application/viewerOf';

/**
 * Anyone reads a listing that is published; its host reads it in any state, and so does each member of its organisation.
 * For anyone else it does not exist, so the answer is the same as for an id that was never used.
 */
export class GetListingQueryHandler extends QueryHandler<IListingQueries, { id: string }, IResult<ListingView>> {
  constructor(
    queries: IListingQueries,
    private readonly collaborators: ICollaborators,
  ) {
    super(queries);
  }

  async execute({ id }: { id: string }, context: ExecutionContext): Promise<IResult<ListingView>> {
    const view = await this.queries.findView(id);
    const viewer = await viewerOf(this.collaborators, context.auth.subjectId || undefined);
    if (!view || !seenBy(view, viewer)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found', { id }));
    }
    return Result.ok(view);
  }
}
