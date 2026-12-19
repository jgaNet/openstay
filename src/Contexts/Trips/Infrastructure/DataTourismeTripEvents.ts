import { IResult, Result } from '@Architecture/Domain';

import { ITripEvents, TripEvent } from '@Contexts/Trips/Application/Ports/ITripEvents';
import { TourismUnavailable } from '@Contexts/Trips/Domain/Trip/TripExceptions';

import { all, className, dayOf, field, hourOf, Json, linkOf, locatedAt, objectsOf, textOf } from './DataTourismeJson';

/** How long DATAtourisme has to answer, in milliseconds. */
export const EVENTS_TIMEOUT_MS = 8_000;

/** The most events read for one stage: one page of DATAtourisme's largest. */
const PAGE_SIZE = 100;

/** The fields read of an event, and nothing else. */
const FIELDS = [
  'uuid',
  'label',
  'type',
  'hasDescription.shortDescription',
  'takesPlaceAt',
  'isLocatedAt.geo',
  'isLocatedAt.address.addressLocality',
  'hasMainRepresentation.hasRelatedResource.locator',
  'hasContact.homepage',
  'hasBeenCreatedBy.legalName',
].join(',');

/**
 * Events from DATAtourisme's API (ADR 189), France's open tourism data under the Licence Ouverte 2.0, at the address configured
 * (`DATATOURISME_URL`, `https://api.datatourisme.fr/v1` by default) with the key `DATATOURISME_API_KEY`, sent in its header: the
 * « fêtes et manifestations » within the distance of the point, whose period meets the days asked. Each event is read for the first of
 * its periods that meets them; one without a title, a day or a point is left out. An answer that is not read as one is
 * TourismUnavailable.
 */
export class DataTourismeTripEvents implements ITripEvents {
  constructor(
    private readonly apiKey: string,
    private readonly url: string = 'https://api.datatourisme.fr/v1',
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  async eventsAround(
    point: { lat: number; lng: number },
    km: number,
    days: { from: string; to: string },
    lang: string,
  ): Promise<IResult<TripEvent[]>> {
    const query = new URLSearchParams({
      geo_distance: `${point.lat.toFixed(5)},${point.lng.toFixed(5)},${km}km`,
      filters: `takesPlaceAt.endDate[gte]=${days.from} AND takesPlaceAt.startDate[lte]=${days.to}`,
      fields: FIELDS,
      lang,
      page_size: String(PAGE_SIZE),
    });
    const answer = await objectsOf(
      this.fetcher,
      `${this.url.replace(/\/$/, '')}/entertainmentAndEvent?${query}`,
      this.apiKey,
      EVENTS_TIMEOUT_MS,
    );
    if ('failure' in answer) return Result.fail(new TourismUnavailable(answer.failure));
    const events: TripEvent[] = [];
    for (const object of answer.objects) {
      const event = eventOf(object, days, lang);
      if (event) events.push(event);
    }
    return Result.ok(events);
  }
}

function eventOf(object: Json, days: { from: string; to: string }, lang: string): TripEvent | null {
  if (!object || typeof object !== 'object') return null;
  const poi = object as Record<string, Json>;
  const id = typeof poi.uuid === 'string' ? poi.uuid : null;
  const title = textOf(poi.label, lang);
  const period = all(poi.takesPlaceAt)
    .map(each => ({
      firstDay: dayOf(field(each, 'startDate')),
      lastDay: dayOf(field(each, 'endDate')) ?? dayOf(field(each, 'startDate')),
      startTime: hourOf(field(each, 'startTime')),
      endTime: hourOf(field(each, 'endTime')),
    }))
    .find(each => each.firstDay && each.lastDay && each.lastDay >= days.from && each.firstDay <= days.to);
  const at = locatedAt(poi.isLocatedAt, lang);
  if (!id || !title || !period || !at) return null;
  return {
    id,
    title,
    summary: textOf(field(poi.hasDescription, 'shortDescription'), lang),
    classes: all(poi.type)
      .filter((each): each is string => typeof each === 'string')
      .map(className),
    firstDay: period.firstDay as string,
    lastDay: period.lastDay as string,
    startTime: period.startTime,
    endTime: period.endTime,
    place: { name: at.city ?? title, lat: at.lat, lng: at.lng },
    imageUrl: linkOf(field(field(poi.hasMainRepresentation, 'hasRelatedResource'), 'locator')),
    url: linkOf(field(poi.hasContact, 'homepage')),
    publisher: textOf(field(poi.hasBeenCreatedBy, 'legalName'), lang),
  };
}
