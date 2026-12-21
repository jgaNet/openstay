import { NotFoundException, IResult, Result } from '@Architecture/Domain';
import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripPictures } from '@Contexts/Trips/Application/Ports/ITripPictures';
import { withPictures } from '@Contexts/Trips/Application/WithPictures';
import { ITripEvents } from '@Contexts/Trips/Application/Ports/ITripEvents';
import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';
import { ITripQueries } from '@Contexts/Trips/Domain/Trip/Ports/ITripQueries';
import { StageEventsView } from '@Contexts/Trips/Domain/Trip/ReadModels';
import { NotATripMember, StageNotLocated } from '@Contexts/Trips/Domain/Trip/TripExceptions';
import { EVENTS_AROUND_KM } from '@Contexts/Trips/Domain/Trip/LocalEvents';
import { proposeEvents } from '@Contexts/Trips/Application/Proposals';

export type GetStageEventsQuery = { id: string; stageId: string; lang?: string };

/** The source the events are read from, credited wherever they are shown (Licence Ouverte 2.0). */
export const EVENTS_SOURCE = {
  name: 'DATAtourisme',
  licence: 'Licence Ouverte 2.0',
  url: 'https://www.datatourisme.fr',
};

/**
 * The events to propose for a stage (ADR 189), as a member asks what there is to do there: those within 15 km of its place, on a day of
 * the stay from today on, soonest first, each with the kind of visit and the day it would be kept on; an event the trip already keeps
 * as a visit (the same page, or the same title on one of its days) is not proposed again. Nothing is kept: a member keeps an event by
 * adding it as a visit, and passes one by keeping nothing. A stage with no coordinates is StageNotLocated; a stage over has none.
 */
export class GetStageEventsQueryHandler extends QueryHandler<
  ITripQueries,
  GetStageEventsQuery,
  IResult<StageEventsView>
> {
  constructor(
    queries: ITripQueries,
    private readonly events: ITripEvents,
    private readonly pictures: ITripPictures,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute(
    { id, stageId, lang }: GetStageEventsQuery,
    context: ExecutionContext,
  ): Promise<IResult<StageEventsView>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return Result.fail(caller.error);

    const trip = await this.queries.findRecord(id);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());
    if (!trip.members.some(m => m.accountId === caller.data.value)) return Result.fail(new NotATripMember());
    const stage = trip.stages.find(s => s.id === stageId);
    if (!stage) return Result.fail(new NotFoundException('Trips', 'Stage not found'));
    if (stage.place.lat === null || stage.place.lng === null) return Result.fail(new StageNotLocated(stageId));
    const at = { lat: stage.place.lat, lng: stage.place.lng };

    const today = this.clock().toISOString().slice(0, 10);
    const from = stage.checkIn > today ? stage.checkIn : today;
    const to = stage.checkOut;
    const answer = {
      stage: { id: stage.id, place: stage.place.name, checkIn: stage.checkIn, checkOut: stage.checkOut },
      from,
      to,
      source: EVENTS_SOURCE,
    };
    if (from > to) return Result.ok({ ...answer, events: [] });

    const found = await this.events.eventsAround(at, EVENTS_AROUND_KM, { from, to }, lang === 'en' ? 'en' : 'fr');
    if (found.isFailure()) return Result.fail(found.error);

    const events = proposeEvents(found.data, at, from, to, trip.visits);
    return Result.ok({ ...answer, events: await withPictures(this.pictures, events, lang === 'en' ? 'en' : 'fr') });
  }
}
