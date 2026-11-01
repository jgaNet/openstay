import { dayOf } from '../dates';
import { Refusal } from '../errors';
import { AMENITIES, Amenity } from './amenities';

/**
 * What a traveller searches for. `checkIn` and `checkOut` are both given or both absent; the stay is
 * the nights from `checkIn` up to, not including, `checkOut`. Dates are `YYYY-MM-DD`.
 * The filters only remove listings: `maxPrice` is the highest nightly price in cents, `amenities` are
 * the amenities every listing found must have, and `pets` keeps only the listings that allow pets.
 */
export interface Search {
  city: string;
  guests: number;
  checkIn?: string;
  checkOut?: string;
  maxPrice?: number;
  amenities: Amenity[];
  pets: boolean;
}

/** The query string of a search, as it arrives: every field is text, and may be missing. */
export interface SearchQuery {
  city?: unknown;
  checkIn?: unknown;
  checkOut?: unknown;
  guests?: unknown;
  maxPrice?: unknown;
  amenities?: unknown;
  pets?: unknown;
}

const WHOLE = /^\d+$/;

/** The amenities a search names, separated by commas: each is one of `AMENITIES`, and the set is in the order of `AMENITIES`. */
function amenitiesOf(text: string): Amenity[] {
  const named = text.split(',').map(amenity => amenity.trim());
  const wanted = new Set<string>();
  for (const amenity of named) {
    if (amenity.length === 0) {
      throw new Refusal(400, 'an amenity is named between the commas');
    }
    if (!AMENITIES.some(known => known === amenity)) {
      throw new Refusal(400, `the amenities are from ${AMENITIES.join(', ')}, not ${amenity}`);
    }
    wanted.add(amenity);
  }
  return AMENITIES.filter(amenity => wanted.has(amenity));
}

/** A query field given once as text, or `undefined` when it is not given. */
function given(value: unknown, name: string): string | undefined {
  if (value === undefined || typeof value === 'string') {
    return value;
  }
  throw new Refusal(400, `${name} is given once`);
}

/** Checks a search. A search that makes no sense is refused with a 400. */
export function parseSearch(query: SearchQuery): Search {
  const city = (given(query.city, 'the city') ?? '').trim();
  if (city.length === 0) {
    throw new Refusal(400, 'the city is needed');
  }

  const checkIn = given(query.checkIn, 'the check-in');
  const checkOut = given(query.checkOut, 'the check-out');
  if ((checkIn === undefined) !== (checkOut === undefined)) {
    throw new Refusal(400, 'a stay needs both a check-in and a check-out');
  }

  const guestsText = given(query.guests, 'the guests');
  const guests = guestsText === undefined ? 1 : WHOLE.test(guestsText) ? Number(guestsText) : NaN;
  if (!Number.isSafeInteger(guests) || guests < 1) {
    throw new Refusal(400, 'the guests are at least 1');
  }

  // The filters: a highest price in cents, 0 or more; the amenities named; and whether pets must be allowed.
  const priceText = given(query.maxPrice, 'the highest price');
  const maxPrice = priceText === undefined ? undefined : WHOLE.test(priceText) ? Number(priceText) : NaN;
  if (maxPrice !== undefined && !Number.isSafeInteger(maxPrice)) {
    throw new Refusal(400, 'the highest price is in whole cents, 0 or more');
  }
  const amenitiesText = given(query.amenities, 'the amenities');
  const amenities = amenitiesText === undefined ? [] : amenitiesOf(amenitiesText);
  const petsText = given(query.pets, 'the pets');
  if (petsText !== undefined && petsText !== 'true' && petsText !== 'false') {
    throw new Refusal(400, 'pets is true or false');
  }
  const filters = { maxPrice, amenities, pets: petsText === 'true' };

  if (checkIn === undefined || checkOut === undefined) {
    return { city, guests, ...filters };
  }
  const arrival = dayOf(checkIn);
  const departure = dayOf(checkOut);
  if (arrival === undefined || departure === undefined) {
    throw new Refusal(400, 'the dates are YYYY-MM-DD, real days');
  }
  if (departure <= arrival) {
    throw new Refusal(400, 'the check-out is after the check-in, so the stay has at least one night');
  }
  return { city, guests, checkIn, checkOut, ...filters };
}
