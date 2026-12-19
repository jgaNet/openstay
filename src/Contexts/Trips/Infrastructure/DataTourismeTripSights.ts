import { IResult, Result } from '@Architecture/Domain';

import { ITripSights, SightsWanted, TripSight } from '@Contexts/Trips/Application/Ports/ITripSights';
import { OpeningHours, SIGHT_CLASSES } from '@Contexts/Trips/Domain/Trip/LocalEvents';
import { TourismUnavailable } from '@Contexts/Trips/Domain/Trip/TripExceptions';

import { all, className, dayOf, field, hourOf, Json, linkOf, locatedAt, objectsOf, textOf } from './DataTourismeJson';

/** How long DATAtourisme has to answer, in milliseconds. */
export const SIGHTS_TIMEOUT_MS = 8_000;

/** The fields read of a place, and nothing else. */
const FIELDS = [
  'uuid',
  'label',
  'type',
  'hasDescription.shortDescription',
  'isLocatedAt.geo',
  'isLocatedAt.address.addressLocality',
  'isLocatedAt.openingHoursSpecification',
  'hasMainRepresentation.hasRelatedResource.locator',
  'hasContact.homepage',
  'hasBeenCreatedBy.legalName',
].join(',');

/** The days of the week by their names, in English and in French, as DATAtourisme may write them (`Monday`, `schema:Monday`, `Lundi`). */
const WEEKDAYS: Record<string, number> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
  dimanche: 0, lundi: 1, mardi: 2, mercredi: 3, jeudi: 4, vendredi: 5, samedi: 6,
}; // prettier-ignore

const weekdayOf = (value: Json): number | null => {
  const text =
    typeof value === 'string'
      ? value
      : value && typeof value === 'object'
        ? textOf((value as Record<string, Json>).label, 'en')
        : null;
  if (!text) return null;
  const name = className(text).trim().toLowerCase();
  return name in WEEKDAYS ? WEEKDAYS[name] : null;
};

/** A place's opening hours, from `openingHoursSpecification`: each period with its days and hours; none when they are not given. */
export function hoursOf(value: Json): OpeningHours[] {
  return all(field(value, 'openingHoursSpecification')).map(each => ({
    from: dayOf(field(each, 'validFrom')),
    through: dayOf(field(each, 'validThrough')),
    weekdays: all(field(each, 'dayOfWeek'))
      .map(weekdayOf)
      .filter((day): day is number => day !== null),
    opens: hourOf(field(each, 'opens')),
    closes: hourOf(field(each, 'closes')),
  }));
}

/**
 * Places to visit from DATAtourisme's API (ADR 189), at the address configured (`DATATOURISME_URL`) with the key
 * `DATATOURISME_API_KEY`: the « lieux d'intérêt » within the distance of the point that are of the classes asked — the sites to see,
 * or the places to eat — with their opening hours. One without a title or a point is left out. An answer that is not read as one is
 * TourismUnavailable.
 */
export class DataTourismeTripSights implements ITripSights {
  constructor(
    private readonly apiKey: string,
    private readonly url: string = 'https://api.datatourisme.fr/v1',
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  async sightsAround(
    point: { lat: number; lng: number },
    km: number,
    wanted: SightsWanted,
    lang: string,
  ): Promise<IResult<TripSight[]>> {
    const query = new URLSearchParams({
      geo_distance: `${point.lat.toFixed(5)},${point.lng.toFixed(5)},${km}km`,
      filters: SIGHT_CLASSES[wanted].map(name => `type=${name}`).join(' OR '),
      fields: FIELDS,
      lang,
      page_size: '100',
    });
    const answer = await objectsOf(
      this.fetcher,
      `${this.url.replace(/\/$/, '')}/placeOfInterest?${query}`,
      this.apiKey,
      SIGHTS_TIMEOUT_MS,
    );
    if ('failure' in answer) return Result.fail(new TourismUnavailable(answer.failure));
    const sights: TripSight[] = [];
    for (const object of answer.objects) {
      const sight = sightOf(object, lang);
      if (sight) sights.push(sight);
    }
    return Result.ok(sights);
  }
}

function sightOf(object: Json, lang: string): TripSight | null {
  if (!object || typeof object !== 'object') return null;
  const poi = object as Record<string, Json>;
  const id = typeof poi.uuid === 'string' ? poi.uuid : null;
  const title = textOf(poi.label, lang);
  const at = locatedAt(poi.isLocatedAt, lang);
  if (!id || !title || !at) return null;
  return {
    id,
    title,
    summary: textOf(field(poi.hasDescription, 'shortDescription'), lang),
    classes: all(poi.type)
      .filter((each): each is string => typeof each === 'string')
      .map(className),
    place: { name: at.city ?? title, lat: at.lat, lng: at.lng },
    hours: hoursOf(poi.isLocatedAt),
    imageUrl: linkOf(field(field(poi.hasMainRepresentation, 'hasRelatedResource'), 'locator')),
    url: linkOf(field(poi.hasContact, 'homepage')),
    publisher: textOf(field(poi.hasBeenCreatedBy, 'legalName'), lang),
  };
}
