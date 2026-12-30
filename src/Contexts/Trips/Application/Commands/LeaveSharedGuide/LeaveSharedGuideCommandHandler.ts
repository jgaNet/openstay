import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';
import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';
import { NotATripMember } from '@Contexts/Trips/Domain/Trip/TripExceptions';
import { ITakenGuideRepository } from '@Contexts/Trips/Domain/TakenGuide/Ports/ITakenGuideRepository';
import { NoSharedGuide } from '@Contexts/Trips/Domain/TakenGuide/TakenGuideExceptions';

import { LeaveSharedGuideCommandEvent } from './LeaveSharedGuideCommandEvent';

/**
 * A member has a visit of their trip leave the shared guide it follows (ADR 242): it has no guide, until it takes another or is written
 * one. Answers the guide's id. Refused NotATripMember, NoSharedGuide.
 */
export class LeaveSharedGuideCommandHandler extends CommandHandler<LeaveSharedGuideCommandEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly taken: ITakenGuideRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: LeaveSharedGuideCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;
    const by = caller.data.value;
    const trip = await this.trips.findById(payload.tripId);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());
    if (!trip.isMember(by)) return Result.fail(new NotATripMember());
    const taken = await this.taken.findByVisit(payload.visitId);
    if (!taken || taken.tripId !== trip.id) return Result.fail(new NoSharedGuide());
    taken.stopFollowing({ by, at: this.clock() });
    const saved = await this.taken.save(taken);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(taken, context);
    return Result.ok({ id: taken.guideId });
  }
}
