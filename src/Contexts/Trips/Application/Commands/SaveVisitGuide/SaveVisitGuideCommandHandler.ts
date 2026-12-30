import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';
import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';
import { NotATripMember } from '@Contexts/Trips/Domain/Trip/TripExceptions';
import { IVisitGuideRepository } from '@Contexts/Trips/Domain/VisitGuide/Ports/IVisitGuideRepository';
import { VisitGuide } from '@Contexts/Trips/Domain/VisitGuide/VisitGuide';

import { SaveVisitGuideCommandEvent } from './SaveVisitGuideCommandEvent';

/**
 * A member writes the guide of a visit of their trip (ADR 238): the first writes it, the next revise it, all of it at once; the same
 * guide sent again saves nothing and answers the same version. Answers the guide's id and its version. Refused NotATripMember, a
 * visit not found, InvalidGuide, GuideChanged.
 */
export class SaveVisitGuideCommandHandler extends CommandHandler<SaveVisitGuideCommandEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly guides: IVisitGuideRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: SaveVisitGuideCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;
    const by = caller.data.value;
    const at = this.clock();

    const trip = await this.trips.findById(payload.tripId);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());
    if (!trip.isMember(by)) return Result.fail(new NotATripMember());
    if (!trip.toSnapshot().visits.some(v => v.id === payload.visitId))
      return Result.fail(new NotFoundException('Trips', 'Visit not found'));

    const found = await this.guides.findByVisit(payload.visitId);
    let guide: VisitGuide;
    let version: number;
    if (found) {
      const revised = found.revise({ by, guide: payload.guide, expectedVersion: payload.expectedVersion, at });
      if (revised.isFailure()) return revised;
      if (!revised.data.changed) return Result.ok({ id: found.id, version: revised.data.version });
      [guide, version] = [found, revised.data.version];
    } else {
      const written = VisitGuide.write({ ...payload, by, at });
      if (written.isFailure()) return written;
      [guide, version] = [written.data, 1];
    }

    const saved = await this.guides.save(guide);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(guide, context);
    return Result.ok({ id: guide.id, version });
  }
}
