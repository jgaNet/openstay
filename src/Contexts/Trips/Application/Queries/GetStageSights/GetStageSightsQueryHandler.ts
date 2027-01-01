import { NotFoundException, IResult, Result } from '@Architecture/Domain';
import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { EVENTS_SOURCE } from '@Contexts/Trips/Application/Queries/GetStageEvents/GetStageEventsQueryHandler';
import { ITripPictures } from '@Contexts/Trips/Application/Ports/ITripPictures';
import { withPictures } from '@Contexts/Trips/Application/WithPictures';
import { ITripSights, TripSight } from '@Contexts/Trips/Application/Ports/ITripSights';
import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';
import { ITripQueries } from '@Contexts/Trips/Domain/Trip/Ports/ITripQueries';
import { StageSightsView, StageSightView } from '@Contexts/Trips/Domain/Trip/ReadModels';
import { NotATripMember, StageNotLocated } from '@Contexts/Trips/Domain/Trip/TripExceptions';
import {
  daysBetween,
  FOOD_AROUND_KM,
  FOOD_PROPOSED,
  SIGHTS_AROUND_KM,
  SIGHTS_PROPOSED,
  WIDER_SEARCH,
} from '@Contexts/Trips/Domain/Trip/LocalEvents';
import { checksOf, forecastOver, nearestDryFirst, proposeSights } from '@Contexts/Trips/Application/Proposals';
import { ITripWeather } from '@Contexts/Trips/Application/Ports/ITripWeather';

export type GetStageSightsQuery = {
  id: string;
  stageId: string;
  lang?: string;
  /** What the caller passed on this stage, proposed again when they ask for it back (the owner, 1 January 2027). */
  again?: boolean;
  /** Every circle three times as wide, when they ask to look farther. */
  wider?: boolean;
};

/**
 * The places to visit to propose for a stage (ADR 189), as a member asks what there is to see there: the sites within 10 km of its
 * place and the places to eat within 3 km, nearest first (at most 20 and 10), each with the days of the stay, from today on, it is
 * open and its hours those days, and the weather of the day it is proposed on (ADR 188). A place closed every one of those days is
 * left out — today too, once its closing hour has passed at the place's own time (the storm fresh-proposals); one whose hours are not
 * known is proposed every day. A place the trip already keeps as a visit (the same page, or the same title) or the caller passed on
 * this stage is not proposed again; one out of doors under rain comes after the others. A member keeps a place by adding it as a
 * visit on the day they choose, and passes one with PassProposal. A forecast missing or failing refuses nothing.
 */
export class GetStageSightsQueryHandler extends QueryHandler<
  ITripQueries,
  GetStageSightsQuery,
  IResult<StageSightsView>
> {
  constructor(
    queries: ITripQueries,
    private readonly sights: ITripSights,
    private readonly pictures: ITripPictures,
    private readonly weather: ITripWeather,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute(query: GetStageSightsQuery, context: ExecutionContext): Promise<IResult<StageSightsView>> {
    const { id, stageId, lang } = query;
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return Result.fail(caller.error);

    const trip = await this.queries.findRecord(id);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());
    if (!trip.members.some(m => m.accountId === caller.data.value)) return Result.fail(new NotATripMember());
    const stage = trip.stages.find(s => s.id === stageId);
    if (!stage) return Result.fail(new NotFoundException('Trips', 'Stage not found'));
    if (stage.place.lat === null || stage.place.lng === null) return Result.fail(new StageNotLocated(stageId));
    const at = { lat: stage.place.lat, lng: stage.place.lng };

    const now = this.clock();
    const forecast = await forecastOver(this.weather, at, now, stage.checkIn, stage.checkOut);
    const checks = checksOf(
      query.again
        ? []
        : (trip.passed ?? [])
            .filter(p => p.accountId === caller.data.value && p.stageId === stage.id)
            .map(p => p.proposalId),
      now,
      forecast,
    );
    const today = checks.now.day;
    const from = stage.checkIn > today ? stage.checkIn : today;
    const to = stage.checkOut;
    const days = from > to ? [] : daysBetween(from, to);
    const answer = {
      stage: { id: stage.id, place: stage.place.name, checkIn: stage.checkIn, checkOut: stage.checkOut },
      from,
      to,
      days,
      source: EVENTS_SOURCE,
    };
    if (!days.length) return Result.ok({ ...answer, sights: [] });

    const language = lang === 'en' ? 'en' : 'fr';
    const [sites, food] = await Promise.all([
      this.sights.sightsAround(at, SIGHTS_AROUND_KM * (query.wider ? WIDER_SEARCH : 1), 'sites', language),
      this.sights.sightsAround(at, FOOD_AROUND_KM * (query.wider ? WIDER_SEARCH : 1), 'food', language),
    ]);
    if (sites.isFailure()) return Result.fail(sites.error);
    if (food.isFailure()) return Result.fail(food.error);

    const seen = new Set<string>();
    const proposed = (found: TripSight[], most: number): StageSightView[] =>
      proposeSights(found, at, days, trip.visits, most, seen, checks);
    const sights = [...proposed(sites.data, SIGHTS_PROPOSED), ...proposed(food.data, FOOD_PROPOSED)].sort(
      nearestDryFirst,
    );
    return Result.ok({ ...answer, sights: await withPictures(this.pictures, sights, language) });
  }
}
