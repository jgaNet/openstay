import { TripEvent } from '@Contexts/Trips/Application/Ports/ITripEvents';
import { TripSight } from '@Contexts/Trips/Application/Ports/ITripSights';
import { ForecastDay, ITripWeather, TripForecast, WeatherWord } from '@Contexts/Trips/Application/Ports/ITripWeather';
import { VisitKind } from '@Contexts/Trips/Domain/Trip/DTOs';
import { ProposalWeather, StageEventView, StageSightView } from '@Contexts/Trips/Domain/Trip/ReadModels';
import { addDays, daysBetween } from '@Contexts/Trips/Domain/Trip/TripRules';
import {
  EVENTS_PROPOSED,
  kilometresApart,
  openingOn,
  proposedDay,
  sightKindOf,
  tidyTitle,
  visitKindOf,
} from '@Contexts/Trips/Domain/Trip/LocalEvents';

/** Something already kept, by its page, its title and its day, that is not proposed again, whatever its day. */
export interface AlreadyKept {
  url: string | null;
  title: string;
  day: string;
}

type Point = { lat: number; lng: number };

/**
 * What proposals are checked against (the storm fresh-proposals): the ids the caller passed, the place's own day and time now, and
 * the forecast of its days, none when there is no forecast.
 */
export interface ProposalChecks {
  passed: ReadonlySet<string>;
  now: { day: string; time: string };
  forecast: ForecastDay[];
}

/** The skies an outing out of doors is marked for. */
const WET: ReadonlySet<WeatherWord> = new Set(['rain', 'showers', 'freezingRain', 'thunderstorm']);
/** The kinds of visit that take place out of doors. */
const OUTDOORS: ReadonlySet<VisitKind> = new Set(['walk', 'nature']);

/** The day forecast where a proposal is, and whether it is out of doors under rain, showers, freezing rain or storm. */
function skyOn(
  day: string,
  kind: VisitKind,
  forecast: ForecastDay[],
): { weather: ProposalWeather | null; wet: boolean } {
  const known = forecast.find(each => each.day === day);
  if (!known) return { weather: null, wet: false };
  return {
    weather: { sky: known.sky, minC: known.minC, maxC: known.maxC, rainChance: known.rainChance },
    wet: OUTDOORS.has(kind) && WET.has(known.sky),
  };
}

/**
 * The place's own day and time now (the storm fresh-proposals): Akoste's now moved by the offset the forecast gives the place, or
 * Akoste's own day and time without a forecast.
 */
export function placeNow(now: Date, forecast: TripForecast | null): { day: string; time: string } {
  const local = new Date(now.getTime() + (forecast ? forecast.utcOffsetSeconds * 1000 : 0)).toISOString();
  return { day: local.slice(0, 10), time: local.slice(11, 16) };
}

/** Whether an event is over at a time of its day: its end passed, or, with no end, its start; one ending past midnight is not. */
function overAt(event: Pick<TripEvent, 'startTime' | 'endTime'>, time: string): boolean {
  if (event.endTime) return event.endTime <= time && !(event.startTime && event.endTime < event.startTime);
  return !!event.startTime && event.startTime <= time;
}

/**
 * The events to propose around a point from a day to another (ADR 189, ADR 193, the storm fresh-proposals): those on one of the days,
 * not already kept (the same page, or the same title, whatever its day) nor passed by the caller, and not over — on today, at the
 * place's own time, one whose end has passed (or, with no end, whose start has) is proposed on its next day, if it has one among the
 * days, else not at all. Each has the kind of visit, the day it would be kept on and the days it can still be done on, whether it is
 * under way, and the forecast of that day; soonest first, an outing out of doors under rain after the others of its day.
 */
export function proposeEvents(
  found: TripEvent[],
  around: Point,
  from: string,
  to: string,
  kept: AlreadyKept[],
  checks: ProposalChecks,
): StageEventView[] {
  const keptPages = new Set(kept.map(each => each.url).filter((url): url is string => url !== null));
  const keptTitles = new Set(kept.map(each => each.title.trim().toLowerCase()));
  const { now } = checks;
  const seen = new Set<string>();
  return found
    .filter(event => event.lastDay >= from && event.firstDay <= to)
    .filter(event => !(event.url && keptPages.has(event.url)) && !keptTitles.has(event.title.trim().toLowerCase()))
    .filter(event => !checks.passed.has(event.id))
    .filter(event => !seen.has(event.id) && seen.add(event.id))
    .flatMap(event => {
      let day = proposedDay(event.firstDay, from);
      const over = day === now.day && overAt(event, now.time);
      if (over) {
        const next = addDays(now.day, 1);
        if (next > event.lastDay || next > to) return [];
        day = next;
      }
      const underway = day === now.day && !!event.startTime && event.startTime <= now.time;
      const last = event.lastDay < to ? event.lastDay : to;
      const days: string[] = [];
      for (let each = day; each <= last && days.length < 62; each = addDays(each, 1)) days.push(each);
      const kind = visitKindOf(event.classes);
      return [
        {
          id: event.id,
          title: tidyTitle(event.title),
          summary: event.summary,
          kind,
          firstDay: event.firstDay,
          lastDay: event.lastDay,
          day,
          days,
          time: event.startTime,
          endTime: event.endTime,
          place: event.place,
          distanceKm: kilometresApart(around, event.place),
          imageUrl: event.imageUrl,
          imageCredit: null,
          url: event.url,
          publisher: event.publisher,
          underway,
          ...skyOn(day, kind, checks.forecast),
        },
      ];
    })
    .sort(
      (a, b) =>
        a.day.localeCompare(b.day) ||
        Number(a.wet) - Number(b.wet) ||
        (a.time ?? '99').localeCompare(b.time ?? '99') ||
        a.distanceKm - b.distanceKm,
    )
    .slice(0, EVENTS_PROPOSED);
}

/**
 * The places to visit to propose around a point on some days (ADR 189, ADR 193, the storm fresh-proposals): those not already kept
 * (the same page, or the same title) nor passed by the caller, open on one of the days at least — today not, at the place's own time,
 * once its closing hour has passed — nearest first, `most` at most, each proposed on the first open day with nothing planned yet,
 * else the first, with the forecast of that day. A place out of doors under rain comes after the others. `seen` is shared between
 * calls, so that a place found twice is proposed once.
 */
export function proposeSights(
  found: TripSight[],
  around: Point,
  days: string[],
  kept: AlreadyKept[],
  most: number,
  seen: Set<string>,
  checks: ProposalChecks,
): StageSightView[] {
  const { now } = checks;
  const keptPages = new Set(kept.map(each => each.url).filter((url): url is string => url !== null));
  const keptTitles = new Set(kept.map(each => each.title.trim().toLowerCase()));
  const planned = new Set(kept.map(each => each.day));
  return found
    .filter(sight => !(sight.url && keptPages.has(sight.url)) && !keptTitles.has(sight.title.trim().toLowerCase()))
    .filter(sight => !checks.passed.has(sight.id))
    .filter(sight => !seen.has(sight.id) && seen.add(sight.id))
    .map(sight => {
      const openings = days.map(day => ({ day, opening: openingOn(sight.hours, day) }));
      const hoursKnown = openings.some(each => each.opening !== null);
      const openDays = openings
        .filter(each => !each.opening || each.opening.open)
        .filter(each => !(each.day === now.day && each.opening?.closes && each.opening.closes <= now.time))
        .map(each => ({ day: each.day, opens: each.opening?.opens ?? null, closes: each.opening?.closes ?? null }));
      const free = openDays.find(each => !planned.has(each.day)) ?? openDays[0];
      const kind = sightKindOf(sight.classes);
      return {
        id: sight.id,
        title: tidyTitle(sight.title),
        summary: sight.summary,
        kind,
        place: sight.place,
        distanceKm: kilometresApart(around, sight.place),
        hoursKnown,
        openDays,
        day: free?.day ?? '',
        imageUrl: sight.imageUrl,
        imageCredit: null,
        url: sight.url,
        publisher: sight.publisher,
        ...skyOn(free?.day ?? '', kind, checks.forecast),
      };
    })
    .filter(sight => sight.openDays.length > 0)
    .sort(nearestDryFirst)
    .slice(0, most);
}

/** Places to visit in the order they are proposed: those out of doors under rain after the others, then the nearest first. */
export function nearestDryFirst(a: StageSightView, b: StageSightView): number {
  return Number(a.wet) - Number(b.wet) || a.distanceKm - b.distanceKm;
}

/** The days ahead a forecast covers, from today. */
export const PROPOSAL_FORECAST_DAYS = 7;

/**
 * The forecast at a point for proposals from a day to another (the storm fresh-proposals), when one of those days is among the
 * days a forecast covers; none otherwise, nor when the forecast is not configured or fails: the proposals are then answered
 * without the weather, never refused for it.
 */
export async function forecastOver(
  weather: ITripWeather,
  at: Point,
  now: Date,
  from: string,
  to: string,
): Promise<TripForecast | null> {
  const today = now.toISOString().slice(0, 10);
  if (to < today || from > addDays(today, PROPOSAL_FORECAST_DAYS - 1)) return null;
  const forecast = await weather.forecastAt(at, Math.min(PROPOSAL_FORECAST_DAYS, daysBetween(today, to) + 1));
  return forecast.isFailure() ? null : forecast.data;
}

/** The checks of proposals at a point now: the ids passed, the place's own now, the forecast's days. */
export function checksOf(passed: Iterable<string>, now: Date, forecast: TripForecast | null): ProposalChecks {
  return { passed: new Set(passed), now: placeNow(now, forecast), forecast: forecast?.days ?? [] };
}
