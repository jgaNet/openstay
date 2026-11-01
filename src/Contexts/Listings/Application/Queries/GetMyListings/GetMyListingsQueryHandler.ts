import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingQueries } from '@Contexts/Listings/Application/Ports/IListingQueries';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { ListingView } from '@Contexts/Listings/Application/ReadModel/ListingView';

/**
 * A signed-in account lists its own listings, whatever their state, and the listings of each organisation it is a member
 * of, the most recently created first. Its memberships are read now, so a removed member lists nothing of it.
 */
export class GetMyListingsQueryHandler extends QueryHandler<IListingQueries, void, IResult<ListingView[]>> {
  constructor(
    queries: IListingQueries,
    private readonly collaborators: ICollaborators,
  ) {
    super(queries);
  }

  async execute(_: void, context: ExecutionContext): Promise<IResult<ListingView[]>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const organisations = await this.collaborators.organisationsOf(caller.data.value);
    return Result.ok(await this.queries.listMine(caller.data.value, organisations));
  }
}
