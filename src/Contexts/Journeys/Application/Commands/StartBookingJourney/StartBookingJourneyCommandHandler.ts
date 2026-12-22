import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { Journey } from '@Contexts/Journeys/Domain/Journey/Journey';
import { IJourneyRepository } from '@Contexts/Journeys/Domain/Journey/Ports/IJourneyRepository';

import { StartBookingJourneyCommandEvent } from './StartBookingJourneyCommandEvent';

/** A signed-in account starts a journey to book a place, of which it is the owner (ADR 195). The result is `{ id }`. */
export class StartBookingJourneyCommandHandler extends CommandHandler<StartBookingJourneyCommandEvent> {
  constructor(
    private readonly journeys: IJourneyRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: StartBookingJourneyCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Journeys');
    if (caller.isFailure()) return caller;

    const started = Journey.startBooking({
      ownerId: caller.data.value,
      constraints: {
        place: payload.place,
        dates: payload.dates,
        party: payload.party,
        budget: payload.budget,
      },
      at: this.clock(),
    });
    if (started.isFailure()) return started;

    const saved = await this.journeys.save(started.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(started.data, context);
    return Result.ok({ id: started.data.id });
  }
}
