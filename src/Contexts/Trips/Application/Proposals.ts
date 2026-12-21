import { TripEvent } from '@Contexts/Trips/Application/Ports/ITripEvents';
import { TripSight } from '@Contexts/Trips/Application/Ports/ITripSights';
import { StageEventView, StageSightView } from '@Contexts/Trips/Domain/Trip/ReadModels';
import {
  EVENTS_PROPOSED,
  kilometresApart,
  openingOn,
  proposedDay,
  sightKindOf,
  tidyTitle,
  visitKindOf,
} from '@Contexts/Trips/Domain/Trip/LocalEvents';

/** Something already kept, by its page, its title and its day, that is not proposed again. */
export interface AlreadyKept {
  url: string | null;
  title: string;
  day: string;
}

type Point = { lat: number; lng: number };

/**
 * The events to propose around a point from a day to another (ADR 189, ADR 192): those on one of the days, not already kept (the same
 * page, or the same title on one of the days), soonest first, each with the kind of visit and the day it would be kept on.
 */
export function proposeEvents(
  found: TripEvent[],
  around: Point,
  from: string,
  to: string,
  kept: AlreadyKept[],
): StageEventView[] {
  const within = kept.filter(each => each.day >= from && each.day <= to);
  const keptPages = new Set(within.map(each => each.url).filter((url): url is string => url !== null));
  const keptTitles = new Set(within.map(each => each.title.trim().toLowerCase()));
  const seen = new Set<string>();
  return found
    .filter(event => event.lastDay >= from && event.firstDay <= to)
    .filter(event => !(event.url && keptPages.has(event.url)) && !keptTitles.has(event.title.trim().toLowerCase()))
    .filter(event => !seen.has(event.id) && seen.add(event.id))
    .map(event => ({
      id: event.id,
      title: tidyTitle(event.title),
      summary: event.summary,
      kind: visitKindOf(event.classes),
      firstDay: event.firstDay,
      lastDay: event.lastDay,
      day: proposedDay(event.firstDay, from),
      time: event.startTime,
      endTime: event.endTime,
      place: event.place,
      distanceKm: kilometresApart(around, event.place),
      imageUrl: event.imageUrl,
      imageCredit: null,
      url: event.url,
      publisher: event.publisher,
    }))
    .sort(
      (a, b) =>
        a.day.localeCompare(b.day) || (a.time ?? '99').localeCompare(b.time ?? '99') || a.distanceKm - b.distanceKm,
    )
    .slice(0, EVENTS_PROPOSED);
}

/**
 * The places to visit to propose around a point on some days (ADR 189, ADR 192): those not already kept (the same page, or the same
 * title), open on one of the days at least, nearest first, `most` at most, each proposed on the first open day with nothing planned
 * yet, else the first. `seen` is shared between calls, so that a place found twice is proposed once.
 */
export function proposeSights(
  found: TripSight[],
  around: Point,
  days: string[],
  kept: AlreadyKept[],
  most: number,
  seen: Set<string>,
): StageSightView[] {
  const keptPages = new Set(kept.map(each => each.url).filter((url): url is string => url !== null));
  const keptTitles = new Set(kept.map(each => each.title.trim().toLowerCase()));
  const planned = new Set(kept.map(each => each.day));
  return found
    .filter(sight => !(sight.url && keptPages.has(sight.url)) && !keptTitles.has(sight.title.trim().toLowerCase()))
    .filter(sight => !seen.has(sight.id) && seen.add(sight.id))
    .map(sight => {
      const openings = days.map(day => ({ day, opening: openingOn(sight.hours, day) }));
      const hoursKnown = openings.some(each => each.opening !== null);
      const openDays = openings
        .filter(each => !each.opening || each.opening.open)
        .map(each => ({ day: each.day, opens: each.opening?.opens ?? null, closes: each.opening?.closes ?? null }));
      const free = openDays.find(each => !planned.has(each.day)) ?? openDays[0];
      return {
        id: sight.id,
        title: tidyTitle(sight.title),
        summary: sight.summary,
        kind: sightKindOf(sight.classes),
        place: sight.place,
        distanceKm: kilometresApart(around, sight.place),
        hoursKnown,
        openDays,
        day: free?.day ?? '',
        imageUrl: sight.imageUrl,
        imageCredit: null,
        url: sight.url,
        publisher: sight.publisher,
      };
    })
    .filter(sight => sight.openDays.length > 0)
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, most);
}
