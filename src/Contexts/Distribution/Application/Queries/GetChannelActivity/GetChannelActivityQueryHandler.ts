import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { actorIn } from '@Contexts/Distribution/Application/Actors';
import { IEstablishmentActors } from '@Contexts/Distribution/Application/Ports/IEstablishmentActors';
import { ITellingFailures } from '@Contexts/Distribution/Application/Ports/ITellingFailures';
import { mayRead } from '@Contexts/Distribution/Domain/Actor';
import { IConnectionQueries } from '@Contexts/Distribution/Domain/Connection/Ports/IConnectionQueries';
import { ActivityView } from '@Contexts/Distribution/Domain/Connection/ReadModels';

export type GetChannelActivityQuery = { connectionId: string };

/**
 * What a connection received and told, the newest first, and what is not told yet: the bookings noted as not told, then the tellings that
 * failed and are tried again from the outbox (TellingFailures), the newest first (ADR 151). Read by the members of the establishment's
 * organisation, as GetChannelConnection is.
 */
export class GetChannelActivityQueryHandler extends QueryHandler<
  IConnectionQueries,
  GetChannelActivityQuery,
  IResult<ActivityView>
> {
  constructor(
    queries: IConnectionQueries,
    private readonly actors: IEstablishmentActors,
    private readonly failures: ITellingFailures,
  ) {
    super(queries);
  }

  async execute({ connectionId }: GetChannelActivityQuery, context: ExecutionContext): Promise<IResult<ActivityView>> {
    const by = requireSignedIn(context, 'Distribution');
    if (by.isFailure()) return Result.fail(by.error);

    const view = await this.queries.findById(connectionId);
    if (!view) return Result.fail(new NotFoundException('Distribution', 'Connection not found'));
    if (!mayRead(await actorIn(view.organisationId, by.data, this.actors))) {
      return Result.fail(
        new NotAllowedException('Distribution', 'Only a member of the organisation reads its connection'),
      );
    }
    return Result.ok({
      connectionId: view.id,
      establishmentId: view.establishmentId,
      organisationId: view.organisationId,
      entries: await this.queries.activityOf(connectionId),
      notTold: [...(await this.queries.notToldOf(connectionId)), ...(await this.failures.of(connectionId))],
    });
  }
}
