import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IOrganisationQueries } from '@Contexts/Accounts/Application/Ports/IOrganisationQueries';
import { OrganisationReadModel } from '@Contexts/Accounts/Application/ReadModel/OrganisationReadModel';

/** The organisations the signed-in host owns, the most recently created first. */
export class GetMyOrganisationsQueryHandler extends QueryHandler<
  IOrganisationQueries,
  undefined,
  IResult<OrganisationReadModel[]>
> {
  async execute(_: undefined, context: ExecutionContext): Promise<IResult<OrganisationReadModel[]>> {
    const caller = requireSignedIn(context, 'Accounts');
    if (caller.isFailure()) return caller;

    return Result.ok(await this.queries.findOwnedBy(caller.data.value));
  }
}
