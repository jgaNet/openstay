import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { IEstablishmentQueries } from '@Contexts/Hotels/Domain/Establishment/Ports/IEstablishmentQueries';
import { EstablishmentView } from '@Contexts/Hotels/Domain/Establishment/ReadModels';

/**
 * The establishments of every organisation the signed-in account owns or is a member of, as Accounts says it now, each with its room
 * types and how many units each has, the most recently opened first.
 */
export class GetMyEstablishmentsQueryHandler extends QueryHandler<
  IEstablishmentQueries,
  Record<string, never>,
  IResult<EstablishmentView[]>
> {
  constructor(
    queries: IEstablishmentQueries,
    private readonly actors: IEstablishmentActors,
  ) {
    super(queries);
  }

  async execute(_: Record<string, never>, context: ExecutionContext): Promise<IResult<EstablishmentView[]>> {
    const by = requireSignedIn(context, 'Hotels');
    if (by.isFailure()) return Result.fail(by.error);

    const organisationIds = await this.actors.organisationIdsOf(by.data.value);
    return Result.ok(await this.queries.findByOrganisations(organisationIds));
  }
}
