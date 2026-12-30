import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';
import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';
import { NotATripMember } from '@Contexts/Trips/Domain/Trip/TripExceptions';
import { IVisitGuideRepository } from '@Contexts/Trips/Domain/VisitGuide/Ports/IVisitGuideRepository';

import { ShareVisitGuideCommandEvent } from './ShareVisitGuideCommandEvent';

/**
 * The member who wrote a visit's guide shares it with the travellers who keep the same card (ADR 242). Answers the guide's id. Refused
 * NotATripMember, a guide not found, NotGuideAuthor, GuideWithoutCard.
 */
export class ShareVisitGuideCommandHandler extends CommandHandler<ShareVisitGuideCommandEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly guides: IVisitGuideRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ShareVisitGuideCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;
    const by = caller.data.value;
    const trip = await this.trips.findById(payload.tripId);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());
    if (!trip.isMember(by)) return Result.fail(new NotATripMember());
    const guide = await this.guides.findByVisit(payload.visitId);
    if (!guide || guide.tripId !== trip.id) return Result.fail(new NotFoundException('Trips', 'Guide not found'));
    const done = guide.share({ by, at: this.clock() });
    if (done.isFailure()) return done;
    const saved = await this.guides.save(guide);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(guide, context);
    return Result.ok({ id: guide.id });
  }
}
