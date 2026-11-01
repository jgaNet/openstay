import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IOrganisationQueries } from '@Contexts/Accounts/Application/Ports/IOrganisationQueries';
import { OrganisationView } from '@Contexts/Accounts/Application/ReadModel/OrganisationView';

/** A signed-in account lists the organisations it owns, and nobody else's: the caller's id is the only one looked up. */
export class GetMyOrganisationsQueryHandler extends QueryHandler<
  IOrganisationQueries,
  void,
  IResult<OrganisationView[]>
> {
  async execute(_: void, context: ExecutionContext): Promise<IResult<OrganisationView[]>> {
    const reader = requireSignedIn(context, 'Accounts');
    if (reader.isFailure()) return reader;

    return Result.ok(await this.queries.ownedBy(reader.data.value));
  }
}
