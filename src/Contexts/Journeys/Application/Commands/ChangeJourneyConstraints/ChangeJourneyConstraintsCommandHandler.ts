import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { journeyNotFound } from '@Contexts/Journeys/Domain/Journey/JourneyExceptions';
import { IJourneyRepository } from '@Contexts/Journeys/Domain/Journey/Ports/IJourneyRepository';

import { ChangeJourneyConstraintsCommandEvent } from './ChangeJourneyConstraintsCommandEvent';

/**
 * The owner of a journey changes its constraints (ADR 195): its revision rises when something changed. Another account's journey is
 * not found; an abandoned one is refused JourneyNotOpen. The result is `{ id, revision }`.
 */
export class ChangeJourneyConstraintsCommandHandler extends CommandHandler<ChangeJourneyConstraintsCommandEvent> {
  constructor(
    private readonly journeys: IJourneyRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(
    { payload }: ChangeJourneyConstraintsCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Journeys');
    if (caller.isFailure()) return caller;

    const journey = await this.journeys.findById(payload.journeyId);
    if (!journey) return Result.fail(journeyNotFound());

    const changed = journey.changeConstraints({ by: caller.data.value, changes: payload.changes, at: this.clock() });
    if (changed.isFailure()) return changed;

    const saved = await this.journeys.save(journey);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(journey, context);
    return Result.ok({ id: journey.id, revision: journey.revision });
  }
}
