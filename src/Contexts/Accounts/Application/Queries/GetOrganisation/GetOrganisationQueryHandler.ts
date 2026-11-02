import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IOrganisationQueries } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationQueries';
import { OrganisationView } from '@Contexts/Accounts/Domain/Organisation/OrganisationReadModels';
import { IOrganisationListings } from '@Contexts/Accounts/Application/Ports/IOrganisationListings';

/**
 * An organisation as its owner reads it, with the listings it holds. To anyone else an organisation that is not theirs does
 * not exist, so the answer is the same as for an id that is not there.
 */
export class GetOrganisationQueryHandler extends QueryHandler<
  IOrganisationQueries,
  { organisationId: string },
  IResult<OrganisationView>
> {
  constructor(
    queries: IOrganisationQueries,
    private readonly listings: IOrganisationListings,
  ) {
    super(queries);
  }

  async execute(
    { organisationId }: { organisationId: string },
    context: ExecutionContext,
  ): Promise<IResult<OrganisationView>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const organisation = await this.queries.findRecord(organisationId);
    if (!organisation || organisation.ownerId !== by.data.value) {
      return Result.fail(new NotFoundException('Accounts', 'Organisation not found'));
    }

    return Result.ok({ ...organisation, listingIds: await this.listings.listingIdsOf(organisation.id) });
  }
}
