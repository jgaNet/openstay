import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripEvents } from '@Contexts/Trips/Application/Ports/ITripEvents';
import { ITripPictures } from '@Contexts/Trips/Application/Ports/ITripPictures';
import { ITripSights } from '@Contexts/Trips/Application/Ports/ITripSights';
import {
  AlreadyKept,
  checksOf,
  forecastOver,
  nearestDryFirst,
  proposeEvents,
  proposeSights,
} from '@Contexts/Trips/Application/Proposals';
import { ITripWeather } from '@Contexts/Trips/Application/Ports/ITripWeather';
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
  /** What the caller passed proposed again, outings and places alike, when they ask to see it back (the owner, 1 January 2027). */
  again?: boolean;
  /** Farther around the point: each circle three times as wide (45 km of events, 30 of places, 9 to eat), when asked. */
  wider?: boolean;
};

/** How many times wider each circle is when the caller asks to look farther (the owner, 1 January 2027). */
export const WIDER_SEARCH = 3;

/** How many days a search covers at most. */
export const ACTIVITY_SEARCH_DAYS = 31;

/**
 * Things to do around a point, without a trip (ADR 193): the events within 15 km on the days asked and the places to visit open on
 * them (sites within 10 km, places to eat within 3 km), from the same sources as a stage's (ADR 189), each with a picture where its
 * source gave none (ADR 190). The days run from `from` (today, from Akoste's one clock, when none is given or one past) to `to` (the
 * same day when none is given), 31 at most; today is the point's own day when a forecast gives its time zone. What the caller's
 * calendar already keeps (their entries, their trips' visits, whatever their day) and what they passed (PassActivity) are not
 * proposed again — what they passed is, when they ask for it back (`again`) — nor what is over at the point's own time (the storm fresh-proposals); each carries the weather of its day there
 * (ADR 188), an outing out of doors under rain after the others. A forecast missing or failing refuses nothing. Refused
 * InvalidActivitySearch, TourismNotConfigured or TourismUnavailable.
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
    private readonly weather: ITripWeather,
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
    const now = this.clock();
    const utcDay = now.toISOString().slice(0, 10);
    if ((query.from !== undefined && !isDay(query.from)) || (query.to !== undefined && !isDay(query.to))) {
      return Result.fail(new InvalidActivitySearch('the days are YYYY-MM-DD'));
    }
    const forecast = await forecastOver(
      this.weather,
      { lat, lng },
      now,
      query.from ?? utcDay,
      query.to ?? query.from ?? utcDay,
    );
    const today = checksOf([], now, forecast).now.day;
    const from = query.from && query.from > today ? query.from : today;
    const to = query.to ?? from;
    if (to < from) return Result.fail(new InvalidActivitySearch('the last day is on or after the first, from today'));
    if (to > addDays(from, ACTIVITY_SEARCH_DAYS - 1)) {
      return Result.fail(new InvalidActivitySearch(`at most ${ACTIVITY_SEARCH_DAYS} days`));
    }
    const days = daysBetween(from, to);
    const at = { lat, lng };
    const language = query.lang === 'en' ? 'en' : 'fr';
    const reach = query.wider ? WIDER_SEARCH : 1;

    const [found, sites, food, agenda, trips] = await Promise.all([
      this.events.eventsAround(at, EVENTS_AROUND_KM * reach, { from, to }, language),
      this.sights.sightsAround(at, SIGHTS_AROUND_KM * reach, 'sites', language),
      this.sights.sightsAround(at, FOOD_AROUND_KM * reach, 'food', language),
      this.queries.findByOwner(caller.data.value),
      this.queries.tripsOfMember(caller.data.value),
    ]);
    if (found.isFailure()) return Result.fail(found.error);
    if (sites.isFailure()) return Result.fail(sites.error);
    if (food.isFailure()) return Result.fail(food.error);

    const kept: AlreadyKept[] = [...(agenda?.entries ?? []), ...trips.flatMap(t => t.visits)];
    const checks = checksOf(query.again ? [] : (agenda?.passed ?? []).map(p => p.activityId), now, forecast);
    const seen = new Set<string>();
    const sights = [
      ...proposeSights(sites.data, at, days, kept, SIGHTS_PROPOSED, seen, checks),
      ...proposeSights(food.data, at, days, kept, FOOD_PROPOSED, seen, checks),
    ].sort(nearestDryFirst);
    const events = proposeEvents(found.data, at, from, to, kept, checks);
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
