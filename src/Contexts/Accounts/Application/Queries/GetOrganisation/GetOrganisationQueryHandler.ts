import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IOrganisationQueries } from '@Contexts/Accounts/Application/Ports/IOrganisationQueries';
import { OrganisationReadModel } from '@Contexts/Accounts/Application/ReadModel/OrganisationReadModel';

/** One organisation, for its owner alone: anyone else, and an unknown id, is not found. */
export class GetOrganisationQueryHandler extends QueryHandler<
  IOrganisationQueries,
  string,
  IResult<OrganisationReadModel>
> {
  async execute(organisationId: string, context: ExecutionContext): Promise<IResult<OrganisationReadModel>> {
    const caller = requireSignedIn(context, 'Accounts');
    if (caller.isFailure()) return caller;

    const organisation = await this.queries.findById(organisationId);
    if (!organisation || organisation.ownerId !== caller.data.value) {
      return Result.fail(new NotFoundException('Accounts', 'Organisation not found'));
    }

    return Result.ok(organisation);
  }
}
