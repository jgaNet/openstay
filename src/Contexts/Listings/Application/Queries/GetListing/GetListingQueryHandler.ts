import { QueryHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { ListingView } from '@Contexts/Listings/Domain/Listing/ListingReadModels';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { canBeSeenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';

/**
 * A listing as anyone may read it when it is published, and as its host and the members of its organisation may read it in
 * any other state. To anyone else a listing that is not published does not exist, so the answer is the same as for an id
 * that is not there. Membership is read from Collaborators when the query runs (ADR 27).
 */
export class GetListingQueryHandler extends QueryHandler<IListingQueries, { listingId: string }, IResult<ListingView>> {
  constructor(
    queries: IListingQueries,
    private readonly collaborators: ICollaborators,
  ) {
    super(queries);
  }

  async execute({ listingId }: { listingId: string }, context: ExecutionContext): Promise<IResult<ListingView>> {
    const listing = await this.queries.findView(listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const callerId = context.auth.subjectId;
    const memberOfItsOrganisation =
      listing.status !== ListingStatus.PUBLISHED &&
      callerId !== undefined &&
      listing.organisationId !== null &&
      (await this.collaborators.permissionIn(callerId, listing.organisationId)) !== null;

    if (!canBeSeenBy(listing, callerId, memberOfItsOrganisation)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }
    return Result.ok(listing);
  }
}
