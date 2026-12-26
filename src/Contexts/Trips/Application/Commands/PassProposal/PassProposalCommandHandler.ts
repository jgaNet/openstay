import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';
import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';

import { PassProposalCommandEvent } from './PassProposalCommandEvent';

/**
 * A member passes a proposal of a stage (the storm fresh-proposals), an event or a place to visit named by its source's id: the
 * stage's cards no longer propose it to them, for the rest of the trip. Refused NotATripMember, a stage not found or InvalidProposal.
 * The result is `{ id }`, the proposal's.
 */
export class PassProposalCommandHandler extends CommandHandler<PassProposalCommandEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: PassProposalCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;
    const at = this.clock();

    const trip = await this.trips.findById(payload.tripId);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());

    const done = trip.passProposal({
      by: caller.data.value,
      stageId: payload.stageId,
      proposalId: payload.proposalId,
      at,
    });
    if (done.isFailure()) return done;

    const saved = await this.trips.save(trip);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(trip, context);
    return Result.ok({ id: done.data });
  }
}
