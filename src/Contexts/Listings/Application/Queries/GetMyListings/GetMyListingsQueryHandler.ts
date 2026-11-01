import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { IListingQueries } from '@Contexts/Listings/Application/Ports/IListingQueries';
import { ListingReadModel } from '@Contexts/Listings/Application/ReadModel/ListingReadModel';

/**
 * The signed-in account's listings, whatever their state, the most recently created first: those it hosts, and those of the
 * organisations it is a member of, whatever its permission (ADR 28).
 */
export class GetMyListingsQueryHandler extends QueryHandler<IListingQueries, undefined, IResult<ListingReadModel[]>> {
  constructor(
    queries: IListingQueries,
    private collaborators: ICollaborators,
  ) {
    super(queries);
  }

  async execute(_: undefined, context: ExecutionContext): Promise<IResult<ListingReadModel[]>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const organisationIds = await this.collaborators.organisationsOfMember(caller.data.value);
    return Result.ok(await this.queries.findByHostOrInOrganisations(caller.data.value, organisationIds));
  }
}
