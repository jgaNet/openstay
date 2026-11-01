import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { permissionOver } from '@Contexts/Listings/Application/Permissions/permissionOver';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { IListingQueries } from '@Contexts/Listings/Application/Ports/IListingQueries';
import { ListingReadModel } from '@Contexts/Listings/Application/ReadModel/ListingReadModel';
import { isSeenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';

/**
 * One listing, for anyone who may see it: a published one for all, any other for its host and for a member of its organisation,
 * and not found for the rest (ADR 28).
 */
export class GetListingQueryHandler extends QueryHandler<IListingQueries, string, IResult<ListingReadModel>> {
  constructor(
    queries: IListingQueries,
    private collaborators: ICollaborators,
  ) {
    super(queries);
  }

  async execute(listingId: string, context: ExecutionContext): Promise<IResult<ListingReadModel>> {
    const listing = await this.queries.findById(listingId);
    const permission = listing ? await permissionOver(listing, context.auth.subjectId, this.collaborators) : null;
    if (!listing || !isSeenBy(listing, context.auth.subjectId, permission !== null)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }

    return Result.ok(listing);
  }
}
