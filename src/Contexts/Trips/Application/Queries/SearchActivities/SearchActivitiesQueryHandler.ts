import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripEvents } from '@Contexts/Trips/Application/Ports/ITripEvents';
import { ITripPictures } from '@Contexts/Trips/Application/Ports/ITripPictures';
import { ITripSights } from '@Contexts/Trips/Application/Ports/ITripSights';
import { AlreadyKept, proposeEvents, proposeSights } from '@Contexts/Trips/Application/Proposals';
import { EVENTS_SOURCE } from '@Contexts/Trips/Application/Queries/GetStageEvents/GetStageEventsQueryHandler';
import { withPictures } from '@Contexts/Trips/Application/WithPictures';
import { InvalidActivitySearch } from '@Contexts/Trips/Domain/Agenda/AgendaExceptions';
import { IAgendaQueries } from '@Contexts/Trips/Domain/Agenda/Ports/IAgendaQueries';
import { ActivitySearchView } from '@Contexts/Trips/Domain/Agenda/ReadModels';
import {
  daysBetween,
  EVENTS_AROUND_KM,
  FOOD_AROUND_KM,
  FOOD_PROPOSED,
  SIGHTS_AROUND_KM,
  SIGHTS_PROPOSED,
} from '@Contexts/Trips/Domain/Trip/LocalEvents';
import { addDays, isDay } from '@Contexts/Trips/Domain/Trip/TripRules';

export type SearchActivitiesQuery = {
  lat: number;
  lng: number;
  place?: string;
  from?: string;
  to?: string;
  lang?: string;
};

/** How many days a search covers at most. */
export const ACTIVITY_SEARCH_DAYS = 31;

/**
 * Things to do around a point, without a trip (ADR 192): the events within 15 km on the days asked and the places to visit open on
 * them (sites within 10 km, places to eat within 3 km), from the same sources as a stage's (ADR 189), each with a picture where its
 * source gave none (ADR 190). The days run from `from` (today, from Akoste's one clock, when none is given or one past) to `to` (the
 * same day when none is given), 31 at most. What the caller's calendar already keeps (their entries, their trips' visits) is not
 * proposed again. Nothing is kept. Refused InvalidActivitySearch, TourismNotConfigured or TourismUnavailable.
 */
export class SearchActivitiesQueryHandler extends QueryHandler<
  IAgendaQueries,
  SearchActivitiesQuery,
  IResult<ActivitySearchView>
> {
  constructor(
    queries: IAgendaQueries,
    private readonly events: ITripEvents,
    private readonly sights: ITripSights,
    private readonly pictures: ITripPictures,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute(query: SearchActivitiesQuery, context: ExecutionContext): Promise<IResult<ActivitySearchView>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return Result.fail(caller.error);

    const { lat, lng } = query;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return Result.fail(new InvalidActivitySearch('the point is a latitude and a longitude'));
    }
    const today = this.clock().toISOString().slice(0, 10);
    if ((query.from !== undefined && !isDay(query.from)) || (query.to !== undefined && !isDay(query.to))) {
      return Result.fail(new InvalidActivitySearch('the days are YYYY-MM-DD'));
    }
    const from = query.from && query.from > today ? query.from : today;
    const to = query.to ?? from;
    if (to < from) return Result.fail(new InvalidActivitySearch('the last day is on or after the first, from today'));
    if (to > addDays(from, ACTIVITY_SEARCH_DAYS - 1)) {
      return Result.fail(new InvalidActivitySearch(`at most ${ACTIVITY_SEARCH_DAYS} days`));
    }
    const days = daysBetween(from, to);
    const at = { lat, lng };
    const language = query.lang === 'en' ? 'en' : 'fr';

    const [found, sites, food, agenda, trips] = await Promise.all([
      this.events.eventsAround(at, EVENTS_AROUND_KM, { from, to }, language),
      this.sights.sightsAround(at, SIGHTS_AROUND_KM, 'sites', language),
      this.sights.sightsAround(at, FOOD_AROUND_KM, 'food', language),
      this.queries.findByOwner(caller.data.value),
      this.queries.tripsOfMember(caller.data.value),
    ]);
    if (found.isFailure()) return Result.fail(found.error);
    if (sites.isFailure()) return Result.fail(sites.error);
    if (food.isFailure()) return Result.fail(food.error);

    const kept: AlreadyKept[] = [...(agenda?.entries ?? []), ...trips.flatMap(t => t.visits)];
    const seen = new Set<string>();
    const sights = [
      ...proposeSights(sites.data, at, days, kept, SIGHTS_PROPOSED, seen),
      ...proposeSights(food.data, at, days, kept, FOOD_PROPOSED, seen),
    ].sort((a, b) => a.distanceKm - b.distanceKm);
    const events = proposeEvents(found.data, at, from, to, kept);
    const [pictured, picturedSights] = await Promise.all([
      withPictures(this.pictures, events, language),
      withPictures(this.pictures, sights, language),
    ]);
    const name = query.place?.trim() ? query.place.trim().slice(0, 120) : null;
    return Result.ok({
      place: { name, lat, lng },
      from,
      to,
      days,
      events: pictured,
      sights: picturedSights,
      source: EVENTS_SOURCE,
    });
  }
}
