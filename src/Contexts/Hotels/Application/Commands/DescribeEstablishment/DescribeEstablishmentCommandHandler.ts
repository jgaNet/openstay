import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { actorIn } from '@Contexts/Hotels/Application/Actors';
import { establishmentOf } from '@Contexts/Hotels/Application/Loading';
import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { checkDetails } from '@Contexts/Hotels/Domain/Establishment/EstablishmentRules';
import { IEstablishmentRepository } from '@Contexts/Hotels/Domain/Establishment/Ports/IEstablishmentRepository';

import { DescribeEstablishmentCommandEvent } from './DescribeEstablishmentCommandEvent';

/** Says again what an establishment says of itself, as the owner or a manager of its organisation. Its answer is the establishment's id. */
export class DescribeEstablishmentCommandHandler extends CommandHandler<DescribeEstablishmentCommandEvent> {
  constructor(
    private readonly establishments: IEstablishmentRepository,
    private readonly actors: IEstablishmentActors,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: DescribeEstablishmentCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Hotels');
    if (by.isFailure()) return by;

    const establishment = await establishmentOf(this.establishments, payload.establishmentId);
    if (establishment.isFailure()) return establishment;

    const details = checkDetails({ ...payload, receptionHours: payload.receptionHours ?? null });
    if (details.isFailure()) return details;

    const described = establishment.data.describe(
      await actorIn(establishment.data.organisationId, by.data, this.actors),
      details.data,
      this.clock(),
    );
    if (described.isFailure()) return described;

    const saved = await this.establishments.save(establishment.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(establishment.data, context);
    return Result.ok({ id: described.data });
  }
}
