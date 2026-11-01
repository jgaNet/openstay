import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IOrganisationQueries } from '@Contexts/Accounts/Application/Ports/IOrganisationQueries';
import { OrganisationView } from '@Contexts/Accounts/Application/ReadModel/OrganisationView';

/**
 * The owner of an organisation and each of its members reads it, with its members. Anyone else is told it does not
 * exist: an organisation no one but its owner and its members may see is not found for the others, as a listing a caller
 * does not see is.
 */
export class GetOrganisationQueryHandler extends QueryHandler<
  IOrganisationQueries,
  { id: string },
  IResult<OrganisationView>
> {
  async execute({ id }: { id: string }, context: ExecutionContext): Promise<IResult<OrganisationView>> {
    const reader = requireSignedIn(context, 'Accounts');
    if (reader.isFailure()) return reader;

    const view = await this.queries.findView(id);
    const who = reader.data.value;
    const seen = view !== undefined && (view.ownerId === who || view.members.some(member => member.accountId === who));
    if (!view || !seen) {
      return Result.fail(new NotFoundException('Accounts', 'Organisation not found', { id }));
    }
    return Result.ok(view);
  }
}
