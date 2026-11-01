import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IOrganisationQueries } from '@Contexts/Accounts/Application/Ports/IOrganisationQueries';
import { OrganisationReadModel } from '@Contexts/Accounts/Application/ReadModel/OrganisationReadModel';

/** One organisation, for its owner and its members: anyone else, and an unknown id, is not found (ADR 28). */
export class GetOrganisationQueryHandler extends QueryHandler<
  IOrganisationQueries,
  string,
  IResult<OrganisationReadModel>
> {
  async execute(organisationId: string, context: ExecutionContext): Promise<IResult<OrganisationReadModel>> {
    const caller = requireSignedIn(context, 'Accounts');
    if (caller.isFailure()) return caller;
    const who = caller.data.value;

    const organisation = await this.queries.findById(organisationId);
    const reads =
      organisation !== null &&
      (organisation.ownerId === who || organisation.members.some(member => member.accountId === who));
    if (!organisation || !reads) {
      return Result.fail(new NotFoundException('Accounts', 'Organisation not found'));
    }

    return Result.ok(organisation);
  }
}
