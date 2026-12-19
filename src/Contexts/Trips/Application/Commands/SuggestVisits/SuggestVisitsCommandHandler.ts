import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';
import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';

import { SuggestVisitsCommandEvent } from './SuggestVisitsCommandEvent';

/**
 * A member, or the assistant for a member, proposes visits to the trip's members (ADR 189): they wait in the trip, first in its
 * stage's deck, until a member keeps or passes them. An assistant is named on them by the name it gave. A trip the caller is not a
 * member of is refused NotATripMember.
 */
export class SuggestVisitsCommandHandler extends CommandHandler<SuggestVisitsCommandEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: SuggestVisitsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;
    const by = caller.data.value;
    const at = this.clock();
    const assistant = context.auth.clientId ? (context.auth.clientName ?? 'assistant') : null;

    const trip = await this.trips.findById(payload.tripId);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());

    const done = trip.suggestVisits({ by, assistant, suggestions: payload.suggestions, at });
    if (done.isFailure()) return done;

    const saved = await this.trips.save(trip);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(trip, context);
    return Result.ok({ ids: done.data });
  }
}
