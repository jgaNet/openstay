import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { actorIn } from '@Contexts/Distribution/Application/Actors';
import { IEstablishmentActors } from '@Contexts/Distribution/Application/Ports/IEstablishmentActors';
import { mayRead } from '@Contexts/Distribution/Domain/Actor';
import { IConnectionQueries } from '@Contexts/Distribution/Domain/Connection/Ports/IConnectionQueries';
import { ConnectionView } from '@Contexts/Distribution/Domain/Connection/ReadModels';

export type GetChannelConnectionQuery = { establishmentId: string };

/**
 * An establishment's connection to its channel manager: its property, its status and its mapping (ADR 151). Read by the owner, the
 * managers and the viewers of the establishment's organisation, as Accounts says it now; anyone else signed in is refused, and nobody
 * signed in too. An establishment never connected has none.
 */
export class GetChannelConnectionQueryHandler extends QueryHandler<
  IConnectionQueries,
  GetChannelConnectionQuery,
  IResult<ConnectionView>
> {
  constructor(
    queries: IConnectionQueries,
    private readonly actors: IEstablishmentActors,
  ) {
    super(queries);
  }

  async execute(
    { establishmentId }: GetChannelConnectionQuery,
    context: ExecutionContext,
  ): Promise<IResult<ConnectionView>> {
    const by = requireSignedIn(context, 'Distribution');
    if (by.isFailure()) return Result.fail(by.error);

    const view = await this.queries.findByEstablishment(establishmentId);
    if (!view) return Result.fail(new NotFoundException('Distribution', 'The establishment is not connected'));
    if (!mayRead(await actorIn(view.organisationId, by.data, this.actors))) {
      return Result.fail(
        new NotAllowedException('Distribution', 'Only a member of the organisation reads its connection'),
      );
    }
    return Result.ok(view);
  }
}
