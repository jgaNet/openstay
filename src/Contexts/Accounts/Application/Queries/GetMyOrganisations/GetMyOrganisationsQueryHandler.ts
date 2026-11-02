import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IOrganisationQueries } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationQueries';
import { OrganisationView } from '@Contexts/Accounts/Domain/Organisation/OrganisationReadModels';
import { IOrganisationListings } from '@Contexts/Accounts/Application/Ports/IOrganisationListings';

/** The organisations a signed-in account owns, the most recently created first, each with its listings and its members. */
export class GetMyOrganisationsQueryHandler extends QueryHandler<
  IOrganisationQueries,
  void,
  IResult<OrganisationView[]>
> {
  constructor(
    queries: IOrganisationQueries,
    private readonly listings: IOrganisationListings,
  ) {
    super(queries);
  }

  async execute(_: void, context: ExecutionContext): Promise<IResult<OrganisationView[]>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const organisations = await this.queries.findRecordsOwnedBy(by.data.value);
    const views = await Promise.all(
      organisations.map(async organisation => ({
        ...organisation,
        listingIds: await this.listings.listingIdsOf(organisation.id),
        members: await this.queries.findMembers(organisation.id),
      })),
    );
    return Result.ok(views);
  }
}
