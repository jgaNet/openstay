import { IResult, Result } from '@Architecture/Domain';

import { ITripEvents, TripEvent } from '@Contexts/Trips/Application/Ports/ITripEvents';
import { EventsUnavailable } from '@Contexts/Trips/Domain/Trip/TripExceptions';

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

type Json = unknown;

/** The values of a field that may be one value or a list. */
const all = (value: Json): Json[] =>
  Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];

/** A text in the language asked, from a plain string or a text per language (`fr`, `@fr`), the French or any other otherwise. */
function textOf(value: Json, lang: string): string | null {
  for (const each of all(value)) {
    if (typeof each === 'string' && each.trim()) return each.trim();
    if (each && typeof each === 'object') {
      const texts = each as Record<string, Json>;
      for (const key of [lang, `@${lang}`, 'fr', '@fr', 'en', '@en', ...Object.keys(texts)]) {
        const text = textOf(texts[key], lang);
        if (text) return text;
      }
    }
  }
  return null;
}

const field = (value: Json, key: string): Json =>
  all(value).flatMap(each => (each && typeof each === 'object' ? all((each as Record<string, Json>)[key]) : []));

const dayOf = (value: Json): string | null => {
  const text = all(value).find((each): each is string => typeof each === 'string');
  return text && /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : null;
};

const hourOf = (value: Json): string | null => {
  const text = all(value).find((each): each is string => typeof each === 'string');
  const hour = text ? /(?:^|T)(\d{2}):(\d{2})/.exec(text) : null;
  return hour ? `${hour[1]}:${hour[2]}` : null;
};

const numberOf = (value: Json): number | null => {
  const first = all(value)[0];
  const number = typeof first === 'string' ? Number(first) : first;
  return typeof number === 'number' && Number.isFinite(number) ? number : null;
};

/** A page or an image an event links to: an http or https address, and nothing else. */
const linkOf = (value: Json): string | null => {
  for (const each of all(value)) {
    if (typeof each !== 'string') continue;
    try {
      const url = new URL(each.trim());
      if (url.protocol === 'https:' || url.protocol === 'http:') return url.toString();
    } catch {
      continue;
    }
  }
  return null;
};

/** The class name of a DATAtourisme type, with or without its namespace (`schema:Event`, `…/core#Concert`). */
const className = (value: string) => value.replace(/^.*[#/:]/, '');

/**
 * Events from DATAtourisme's API (ADR 189), France's open tourism data under the Licence Ouverte 2.0, at the address configured
 * (`DATATOURISME_URL`, `https://api.datatourisme.fr/v1` by default) with the key `DATATOURISME_API_KEY`, sent in its header: the
 * « fêtes et manifestations » within the distance of the point, whose period meets the days asked. Each event is read for the first of
 * its periods that meets them; one without a title, a day or a point is left out. An answer that is not read as one is
 * EventsUnavailable.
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
    let answer: { objects?: Json };
    try {
      const response = await this.fetcher(`${this.url.replace(/\/$/, '')}/entertainmentAndEvent?${query}`, {
        headers: { 'X-API-Key': this.apiKey, accept: 'application/json' },
        signal: AbortSignal.timeout(EVENTS_TIMEOUT_MS),
      });
      if (!response.ok) return Result.fail(new EventsUnavailable(`DATAtourisme answered ${response.status}`));
      answer = (await response.json()) as { objects?: Json };
    } catch (error) {
      return Result.fail(new EventsUnavailable(error instanceof Error ? error.message : 'no answer'));
    }
    if (!answer || !Array.isArray(answer.objects)) {
      return Result.fail(new EventsUnavailable('the answer is not read as a list of events'));
    }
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
  const geo = field(poi.isLocatedAt, 'geo');
  const lat = numberOf(field(geo, 'latitude'));
  const lng = numberOf(field(geo, 'longitude'));
  if (!id || !title || !period || lat === null || lng === null) return null;
  const city = textOf(field(field(poi.isLocatedAt, 'address'), 'addressLocality'), lang);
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
    place: { name: city ?? title, lat, lng },
    imageUrl: linkOf(field(field(poi.hasMainRepresentation, 'hasRelatedResource'), 'locator')),
    url: linkOf(field(poi.hasContact, 'homepage')),
    publisher: textOf(field(poi.hasBeenCreatedBy, 'legalName'), lang),
  };
}
