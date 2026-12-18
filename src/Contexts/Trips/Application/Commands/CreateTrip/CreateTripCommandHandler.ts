import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripSecrets } from '@Contexts/Trips/Application/Ports/ITripSecrets';
import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';
import { Trip } from '@Contexts/Trips/Domain/Trip/Trip';

import { CreateTripCommandEvent } from './CreateTripCommandEvent';

/** A signed-in account plans a trip, of which they are the owner and first member (ADR 177). The result is `{ id }`. */
export class CreateTripCommandHandler extends CommandHandler<CreateTripCommandEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly secrets: ITripSecrets,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: CreateTripCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;

    const planned = Trip.plan({
      ownerId: caller.data.value,
      name: payload.name,
      from: payload.from ?? null,
      to: payload.to ?? null,
      stages: payload.stages ?? [],
      invitation: this.secrets.generate(),
      calendarSecret: this.secrets.generate(),
      at: this.clock(),
    });
    if (planned.isFailure()) return planned;

    const saved = await this.trips.save(planned.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(planned.data, context);
    return Result.ok({ id: planned.data.id });
  }
}
