import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { actorIn } from '@Contexts/Hotels/Application/Actors';
import { establishmentOf } from '@Contexts/Hotels/Application/Loading';
import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { IEstablishmentRepository } from '@Contexts/Hotels/Domain/Establishment/Ports/IEstablishmentRepository';

import { PublishEstablishmentCommandEvent } from './PublishEstablishmentCommandEvent';

/** Publishes an establishment, as the owner or a manager of its organisation. Its answer is the establishment's id. */
export class PublishEstablishmentCommandHandler extends CommandHandler<PublishEstablishmentCommandEvent> {
  constructor(
    private readonly establishments: IEstablishmentRepository,
    private readonly actors: IEstablishmentActors,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: PublishEstablishmentCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Hotels');
    if (by.isFailure()) return by;

    const establishment = await establishmentOf(this.establishments, payload.establishmentId);
    if (establishment.isFailure()) return establishment;

    const published = establishment.data.publish(
      await actorIn(establishment.data.organisationId, by.data, this.actors),
      this.clock(),
    );
    if (published.isFailure()) return published;

    const saved = await this.establishments.save(establishment.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(establishment.data, context);
    return Result.ok({ id: published.data });
  }
}
