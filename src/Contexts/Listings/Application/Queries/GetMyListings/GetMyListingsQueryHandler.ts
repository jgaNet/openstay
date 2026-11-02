import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { ListingView } from '@Contexts/Listings/Domain/Listing/ListingReadModels';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';

/**
 * The signed-in account's own listings, in every state, and the listings of the organisations it is a member of, as a
 * manager or a viewer (ADR 27). Nobody else's are ever read here.
 */
export class GetMyListingsQueryHandler extends QueryHandler<IListingQueries, void, IResult<ListingView[]>> {
  constructor(
    queries: IListingQueries,
    private readonly collaborators: ICollaborators,
  ) {
    super(queries);
  }

  async execute(_: void, context: ExecutionContext): Promise<IResult<ListingView[]>> {
    const hostId = requireSignedIn(context, 'Listings');
    if (hostId.isFailure()) return hostId;

    const organisationIds = await this.collaborators.organisationIdsWhereMember(hostId.data.value);
    return Result.ok(await this.queries.findByHostOrOrganisations(hostId.data.value, organisationIds));
  }
}
