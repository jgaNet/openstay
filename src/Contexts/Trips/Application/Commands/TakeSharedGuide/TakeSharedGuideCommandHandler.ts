import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';
import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';
import { NotATripMember } from '@Contexts/Trips/Domain/Trip/TripExceptions';
import { ITakenGuideRepository } from '@Contexts/Trips/Domain/TakenGuide/Ports/ITakenGuideRepository';
import { TakenGuide } from '@Contexts/Trips/Domain/TakenGuide/TakenGuide';
import { VisitHasGuide } from '@Contexts/Trips/Domain/TakenGuide/TakenGuideExceptions';
import { IVisitGuideRepository } from '@Contexts/Trips/Domain/VisitGuide/Ports/IVisitGuideRepository';

import { TakeSharedGuideCommandEvent } from './TakeSharedGuideCommandEvent';

/**
 * A member takes a shared guide for a visit of their trip (ADR 242): the visit follows it from then on. The same guide taken again
 * answers the same; another, while the visit has one, is refused VisitHasGuide. Answers the taken guide's id and the guide's. Refused
 * NotATripMember, a visit or a guide not found, VisitWithoutCard, VisitHasGuide, GuideNotShared, GuideOfAnotherCard.
 */
export class TakeSharedGuideCommandHandler extends CommandHandler<TakeSharedGuideCommandEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly guides: IVisitGuideRepository,
    private readonly taken: ITakenGuideRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: TakeSharedGuideCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;
    const by = caller.data.value;
    const trip = await this.trips.findById(payload.tripId);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());
    if (!trip.isMember(by)) return Result.fail(new NotATripMember());
    const visit = trip.toSnapshot().visits.find(v => v.id === payload.visitId);
    if (!visit) return Result.fail(new NotFoundException('Trips', 'Visit not found'));

    const already = await this.taken.findByVisit(payload.visitId);
    if (already) {
      if (already.guideId === payload.guideId) return Result.ok({ id: already.id, guideId: already.guideId });
      return Result.fail(new VisitHasGuide());
    }
    const offered = await this.guides.findById(payload.guideId);
    if (!offered) return Result.fail(new NotFoundException('Trips', 'Guide not found'));
    const own = await this.guides.findByVisit(payload.visitId);
    const taken = TakenGuide.take({
      tripId: trip.id,
      visitId: visit.id,
      visitSourceId: visit.sourceId ?? null,
      ownGuide: own !== null,
      guide: {
        id: offered.id,
        tripId: offered.tripId,
        sourceId: offered.sourceId,
        shared: offered.shared && !offered.retired,
      },
      by,
      at: this.clock(),
    });
    if (taken.isFailure()) return taken;
    const saved = await this.taken.save(taken.data);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(taken.data, context);
    return Result.ok({ id: taken.data.id, guideId: offered.id });
  }
}
