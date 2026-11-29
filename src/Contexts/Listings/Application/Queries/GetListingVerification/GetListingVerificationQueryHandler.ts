import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { ListingVerificationView } from '@Contexts/Listings/Domain/Listing/ListingReadModels';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';

export type GetListingVerificationQuery = { listingId: string };

/**
 * Where a listing's verification stands, as its host side reads it (feature 106): the host, and the members of the organisation the
 * listing is in, read from Collaborators when the query runs (ADR 27). To anyone else, and for an id that is not there, the listing's
 * verification does not exist: the answer is the same as for an id that is not there.
 */
export class GetListingVerificationQueryHandler extends QueryHandler<
  IListingQueries,
  GetListingVerificationQuery,
  IResult<ListingVerificationView>
> {
  constructor(
    queries: IListingQueries,
    private readonly collaborators: ICollaborators,
  ) {
    super(queries);
  }

  async execute(
    { listingId }: GetListingVerificationQuery,
    context: ExecutionContext,
  ): Promise<IResult<ListingVerificationView>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return Result.fail(by.error);

    const listing = await this.queries.findView(listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const hostSide =
      listing.hostId === by.data.value ||
      (listing.organisationId !== null &&
        (await this.collaborators.permissionIn(by.data.value, listing.organisationId)) !== null);
    if (!hostSide) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const verification = await this.queries.findVerification(listingId);
    if (!verification) return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    return Result.ok(verification);
  }
}
