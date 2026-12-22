import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { journeyNotFound } from '@Contexts/Journeys/Domain/Journey/JourneyExceptions';
import { IJourneyRepository } from '@Contexts/Journeys/Domain/Journey/Ports/IJourneyRepository';

import { AbandonJourneyCommandEvent } from './AbandonJourneyCommandEvent';

/**
 * The owner of a journey gives it up (ADR 195): it cancels nothing. Another account's journey is not found; one abandoned already is
 * refused JourneyNotOpen. The result is `{ id }`.
 */
export class AbandonJourneyCommandHandler extends CommandHandler<AbandonJourneyCommandEvent> {
  constructor(
    private readonly journeys: IJourneyRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: AbandonJourneyCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Journeys');
    if (caller.isFailure()) return caller;

    const journey = await this.journeys.findById(payload.journeyId);
    if (!journey) return Result.fail(journeyNotFound());

    const abandoned = journey.abandon({ by: caller.data.value, at: this.clock() });
    if (abandoned.isFailure()) return abandoned;

    const saved = await this.journeys.save(journey);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(journey, context);
    return Result.ok({ id: journey.id });
  }
}
